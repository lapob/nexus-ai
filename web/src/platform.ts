/**
 * @module web/platform
 * @description Una sola interfaccia cosmica, due trasporti: API pubbliche sul web, ponte IPC sicuro (motore locale, cronologia su disco, voce locale) nell'app desktop.
 */
import * as api from './api';
import type { ActionReview, ApprovalOutcome, HunkSelection, Capabilities, ChatMode, DiffHunk, Effort, GeneratedImage, ImageOperation, Preferences, ReviewFile, StreamEvent, Turn } from './api';
import type { Pending } from './attachments';
import type { Conversation } from './store';
import { isPairedIngress, pairedPlatform } from './paired';
import { reachedStatus, type ReachedStatus } from './service-status';

/** Progetto salvato fuori dal browser (disco del desktop o tuo server): dati del progetto più le chat che ne fanno parte. */
export interface StoredProject { id: string; name: string; instructions: string; files: Array<{ id: string; name: string; size: number; text: string }>; conversations: string[]; createdAt: number; updatedAt: number }
/** Archivio dei progetti del trasporto: null dove restano solo nel browser (ospite sul web). */
export interface ProjectTarget { list(): Promise<StoredProject[]>; save(project: StoredProject): Promise<void>; remove(id: string): Promise<void> }

/** Progetto visto dai trasporti: nome e contesto costruito entro il budget di ciascun canale. */
export interface ProjectRef { name: string; context: (budget: number) => string }

export interface SendRequest {
  text: string; history: Turn[]; mode: ChatMode; clientMessageId: string; preferences: Preferences;
  effort?: Effort;
  /** Il modello può chiedere un'immagine al posto delle parole. */
  canDraw?: boolean;
  canSave?: boolean;
  /** Conversazione locale di destinazione (usata dalla modalità associata). */
  conversationId?: string;
  /** Progetto della conversazione: istruzioni e file entrano come contesto, adattati al trasporto. */
  project?: ProjectRef | null;
  signal: AbortSignal; onEvent: (event: StreamEvent) => void; attachments: Pending[];
}

export interface Platform {
  kind: 'web' | 'desktop' | 'paired';
  capabilities(): Promise<Capabilities>;
  status(): Promise<ReachedStatus>;
  send(request: SendRequest): Promise<void>;
  cancel(clientMessageId: string): Promise<void>;
  transcribe(wav: Blob): Promise<string>;
  synthesize(text: string, options: { signal: AbortSignal; onSegment: (wav: ArrayBuffer) => Promise<void> | void }): Promise<void>;
  /** Generatore immagini del server; null dove il trasporto non lo espone. */
  generateImage: ((prompt: string, size: string, signal: AbortSignal, operation?: ImageOperation) => Promise<GeneratedImage>) | null;
  /** Preriscalda il generatore mentre si scrive una richiesta di immagine. */
  warmImages?: () => void;
  /** Desktop: selettore nativo (estrazione nel main process). Web: null → input file del browser. */
  pickAttachments: (() => Promise<Pending[]>) | null;
  /** File trascinati o incollati: solo dove il contenuto può essere letto nel renderer. */
  acceptsDroppedFiles: boolean;
  loadConversations(): Promise<Conversation[] | null>;
  saveConversation(conversation: Conversation): void;
  removeConversation(id: string): void;
  /** Un ramo nasce da `turns` turni di un'altra conversazione: serve dove la cronologia vive sul server. */
  branchConversation?(sourceId: string, id: string, turns: number): void;
  forgetRemote(): Promise<void>;
  /** false se il proprietario ha chiuso l'ingresso agli altri, null se il servizio non risponde. */
  admitted?(): Promise<boolean | null>;
  /** Voto della risposta identificata dall'id della richiesta. */
  rate(requestId: string, rating: 'up' | 'down'): Promise<void>;
  /** Progetti fuori dal browser: su disco nel desktop, sul tuo server con la web app collegata. */
  projects: ProjectTarget | null;
  /** Desktop: decisione sulla scheda di revisione di un'azione dell'agente. */
  decideApproval?: (ticketId: string, approved: boolean, selection?: HunkSelection) => Promise<ApprovalOutcome>;
}

// #region Web

/** Il contesto del progetto apre la cronologia come scambio iniziale: resta anche nelle chat lunghe. */
export function withProject(history: Turn[], project: ProjectRef | null | undefined, budget: number, keep: number): Turn[] {
  if (!project) return history.slice(-keep);
  return [{ role: 'user', content: project.context(budget) }, { role: 'assistant', content: project.name === 'Codice' ? 'Va bene: lavoro in modalità Codice.' : 'Va bene: seguo istruzioni e file del progetto.' }, ...history.slice(-(keep - 2))];
}

const webPlatform: Platform = {
  kind: 'web',
  capabilities: api.capabilities,
  status: api.serviceStatus,
  // Ospite pubblico: ogni turno della cronologia arriva al gateway fino a 4.000 caratteri.
  send: (request) => api.streamMessage({ ...request, history: withProject(request.history, request.project, 3_900, 24), conversationPreferences: request.preferences, attachments: request.attachments }),
  cancel: api.cancelMessage,
  transcribe: (wav) => api.transcribe(wav),
  synthesize: (text, options) => api.synthesize(text, options),
  generateImage: (prompt, size, signal, operation) => api.generateImage(prompt, size, signal, operation),
  warmImages: () => { void api.warmImages(); },
  pickAttachments: null,
  acceptsDroppedFiles: true,
  loadConversations: async () => null,
  saveConversation: () => {},
  removeConversation: () => {},
  forgetRemote: api.forgetServerMemory,
  admitted: api.admitted,
  rate: (requestId, rating) => api.rateMessage(requestId, rating === 'up' ? 1 : -1),
  // Ospite pubblico: i progetti restano in questo browser, nessun file sul server.
  projects: null
};

// #endregion

// #region Desktop (ponte IPC del preload)

/* eslint-disable @typescript-eslint/no-explicit-any */
type Bridge = Record<string, (...args: any[]) => any>;

/** Fonti del desktop: link solo https; senza indirizzo sicuro resta il titolo. */
function desktopSources(items: Array<{ title?: unknown; url?: unknown; heading?: unknown }>) {
  return items.slice(0, 12).flatMap((item) => {
    const title = String(item?.title || item?.heading || '').slice(0, 200);
    let url = '';
    try { const parsed = new URL(String(item?.url || '')); if (parsed.protocol === 'https:') url = parsed.href; } catch { /* nota locale */ }
    return title || url ? [{ title: title || undefined, url }] : [];
  });
}

const RISKS = ['low', 'medium', 'high', 'critical'] as const;
/** Revisione dal processo principale, ricontrollata: solo campi attesi, testi e quantità limitati. */
function desktopReview(raw: any): ActionReview | null {
  const ticketId = String(raw?.ticketId || '');
  if (!/^[a-f0-9-]{36}$/i.test(ticketId)) return null;
  const count = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));
  const lineNo = (value: unknown) => (Number.isInteger(value) && Number(value) > 0 ? Number(value) : null);
  const files: ReviewFile[] = (Array.isArray(raw.files) ? raw.files : []).slice(0, 20).map((file: any) => ({
    path: String(file?.path || '').slice(0, 300), status: file?.status === 'created' ? 'created' : 'modified',
    added: count(file?.added), removed: count(file?.removed), truncated: file?.truncated === true,
    note: file?.note ? String(file.note).slice(0, 200) : undefined,
    hunks: (Array.isArray(file?.hunks) ? file.hunks : []).slice(0, 200).map((hunk: any): DiffHunk => ({
      oldStart: count(hunk?.oldStart), newStart: count(hunk?.newStart),
      lines: (Array.isArray(hunk?.lines) ? hunk.lines : []).slice(0, 1200).map((line: any) => ({
        kind: line?.kind === '+' || line?.kind === '-' ? line.kind : ' ', text: String(line?.text ?? '').slice(0, 420), old: lineNo(line?.old), new: lineNo(line?.new)
      }))
    }))
  })).filter((file: ReviewFile) => file.path);
  return {
    ticketId, tool: String(raw.tool || '').slice(0, 60), label: String(raw.label || raw.tool || 'Azione').slice(0, 80),
    risk: RISKS.includes(raw.risk) ? raw.risk : 'high', rollback: String(raw.rollback || 'not-guaranteed').slice(0, 40),
    expiresAt: Number(raw.expiresAt) || Date.now() + 300_000, files, text: String(raw.text || '').slice(0, 4000),
    command: raw.command ? String(raw.command).slice(0, 4000) : undefined, cwd: raw.cwd ? String(raw.cwd).slice(0, 300) : undefined, status: 'pending'
  };
}

function desktopPlatform(bridge: Bridge): Platform {  const requests = new Map<string, string>();
  const saveTimers = new Map<string, number>();

  const toRecord = (conversation: Conversation) => ({
    id: conversation.id, title: conversation.title, createdAt: conversation.createdAt, updatedAt: conversation.updatedAt, incomplete: false,
    turns: conversation.messages.filter((message) => message.content && !message.error)
      .map((message) => ({ role: message.role, content: message.content, createdAt: message.createdAt }))
  });

  return {
    kind: 'desktop',
    capabilities: async () => {
      const [input, output, images] = await Promise.all([
        Promise.resolve(bridge.voiceCapabilities?.()).catch(() => null),
        Promise.resolve(bridge.neuralVoiceCapabilities?.()).catch(() => null),
        Promise.resolve(bridge.imageCapability?.()).catch(() => null)
      ]);
      return { voiceInput: input?.available === true, voiceOutput: output?.available === true, attachments: true, images: images?.available === true, imageEdit: images?.available === true && images.edit === true };
    },
    status: async () => {
      try { const health = await bridge.health(); return reachedStatus(health?.ok === true, health?.status); }
      catch { return 'offline'; }
    },
    send: (request) => new Promise<void>((resolve, reject) => {
      const requestId = request.clientMessageId;
      requests.set(request.clientMessageId, requestId);
      let content = '';
      let settled = false;
      const finish = (error?: Error) => { if (settled) return; settled = true; unsubscribe(); requests.delete(request.clientMessageId); if (error) reject(error); else resolve(); };
      // Eventi del main process: start, phase, thought, research, token, replace, sources, complete, error, cancel.
      const unsubscribe = bridge.onStreamEvent((event: any) => {
        if (event?.requestId !== requestId) return;
        if (event.type === 'token' && typeof event.token === 'string') { content += event.token; request.onEvent({ type: 'token', token: event.token, cursor: content.length }); }
        else if (event.type === 'replace' && typeof event.token === 'string') { content = event.token; request.onEvent({ type: 'replace', text: content }); }
        else if (event.type === 'phase') { const phase = api.phaseEvent({ text: event.phase?.label, step: event.phase?.step }); if (phase) request.onEvent(phase); }
        else if (event.type === 'thought' || event.type === 'research') { const work = api.workEvent(event); if (work) request.onEvent(work); }
        else if (event.type === 'sources' && Array.isArray(event.sources)) request.onEvent({ type: 'sources', sources: desktopSources(event.sources) });
        else if (event.type === 'memory' && event.memory && ['remember', 'update', 'forget'].includes(event.memory.action)) {
          const id = Number(event.memory.id);
          request.onEvent({ type: 'memory', memory: { action: event.memory.action, id: Number.isInteger(id) && id > 0 ? id : null, content: String(event.memory.content || '').slice(0, 240), count: Math.max(0, Number(event.memory.count) || 0) } });
        }
        else if (event.type === 'plan' && Array.isArray(event.plan)) {
          const statuses = ['pending', 'in_progress', 'done', 'skipped'];
          const plan = event.plan.slice(0, 8).map((step: any) => ({ title: String(step?.title || '').slice(0, 90), status: statuses.includes(step?.status) ? step.status : 'pending' })).filter((step: { title: string }) => step.title);
          if (plan.length) request.onEvent({ type: 'plan', plan });
        }
        // Revisione delle azioni dell'agente: esiste solo nell'app desktop (la build web non include questo codice).
        else if (__DESKTOP_UI__ && event.type === 'approval') { const approval = desktopReview(event.approval); if (approval) request.onEvent({ type: 'approval', approval }); }
        else if (__DESKTOP_UI__ && event.type === 'approval-settled' && typeof event.ticketId === 'string') {
          const counts = Number.isInteger(event.applied) && Number.isInteger(event.total) && event.applied >= 0 && event.applied <= event.total ? { applied: event.applied, total: event.total } : {};
          request.onEvent({ type: 'approval-settled', ticketId: event.ticketId, approved: event.approved === true, ...counts, ...(event.by === 'phone' && event.approved !== true ? { by: 'phone' as const } : {}) });
        }
        else if (__DESKTOP_UI__ && event.type === 'approval-check' && typeof event.ticketId === 'string' && ['passed', 'failed'].includes(event.check?.status)) {
          const errors = (Array.isArray(event.check.errors) ? event.check.errors : []).slice(0, 6).map((error: any) => ({
            file: String(error?.file || '').slice(0, 300), line: Math.max(0, Number(error?.line) || 0), message: String(error?.message || '').slice(0, 240)
          }));
          request.onEvent({ type: 'approval-check', ticketId: event.ticketId, check: { status: event.check.status, checked: Math.max(0, Number(event.check.checked) || 0), errors } });
        }
        else if (event.type === 'complete') { request.onEvent({ type: 'complete', message: String(event.result?.message?.content || content), sources: [] }); finish(); }
        else if (event.type === 'error') { request.onEvent({ type: 'error', error: String(event.error?.message || event.error || 'Risposta non completata.') }); finish(); }
        else if (event.type === 'cancel') finish(Object.assign(new Error('Richiesta annullata.'), { name: 'AbortError' }));
      });
      request.signal.addEventListener('abort', () => { void bridge.cancel(requestId); }, { once: true });
      Promise.resolve(bridge.streamChat({
        question: request.text, mode: request.mode, requestId,
        history: withProject(request.history, request.project, 46_000, 16),
        attachmentIds: request.attachments.map((item) => item.id), ...(request.effort && request.effort !== 'medium' ? { effort: request.effort } : {}), ...(request.canDraw ? { canDraw: true } : {}), ...(request.canSave ? { canSave: true } : {})
      })).catch((error: Error) => finish(error));
    }),
    cancel: async (clientMessageId) => { const id = requests.get(clientMessageId); if (id) await bridge.cancel(id); },
    ...(__DESKTOP_UI__ ? { decideApproval: async (ticketId: string, approved: boolean, selection?: HunkSelection): Promise<ApprovalOutcome> => {
      if (typeof bridge.decideAgentApproval !== 'function') return { accepted: false };
      try {
        const result = await bridge.decideAgentApproval(ticketId, approved === true, selection?.files.length ? selection : undefined);
        return { accepted: result?.accepted === true, ...(typeof result?.error === 'string' ? { error: result.error.slice(0, 200) } : {}) };
      } catch { return { accepted: false }; }
    } } : {}),
    transcribe: async (wav) => {
      const result = await bridge.transcribeVoiceAudio(new Uint8Array(await wav.arrayBuffer()));
      if (result?.error || !result?.text) throw new Error(result?.error || 'Nessuna frase riconosciuta.');
      return String(result.text);
    },
    // Il motore locale accetta fino a 900 caratteri: si legge frase per frase, in ordine.
    synthesize: async (text, { signal, onSegment }) => {
      const parts = text.match(/[^.!?]+[.!?]*\s*/g)?.reduce<string[]>((chunks, sentence) => {
        const last = chunks.at(-1);
        if (last && last.length + sentence.length <= 850) chunks[chunks.length - 1] = last + sentence; else chunks.push(sentence.slice(0, 850));
        return chunks;
      }, []) ?? [text.slice(0, 850)];
      const stop = () => { void bridge.stopSpeaking?.(); };
      signal.addEventListener('abort', stop, { once: true });
      const toBuffer = (audio: unknown) => {
        const bytes = audio instanceof Uint8Array ? audio : new Uint8Array((audio as ArrayLike<number>) || []);
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      };
      // Streaming: i blocchi arrivano mentre la voce viene generata (ZONOS3) e si
      // accodano in ordine; uno stream interrotto non suona più nulla.
      const streamId = typeof bridge.onVoiceChunk === 'function' && typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : null;
      let chain: Promise<void> = Promise.resolve();
      const unsubscribe = streamId ? bridge.onVoiceChunk((chunk: { streamId?: string; audio?: unknown }) => {
        if (chunk?.streamId !== streamId || signal.aborted) return;
        const wav = toBuffer(chunk.audio);
        chain = chain.then(() => (signal.aborted ? undefined : onSegment(wav))).catch(() => undefined);
      }) : null;
      try {
        for (const part of parts) {
          if (signal.aborted) return;
          const result = await bridge.synthesizeVoice({ text: part.trim(), gender: 'male', language: 'it', delivery: 'warm', ...(streamId ? { stream: true, streamId } : {}) });
          if (signal.aborted) return;
          if (result?.streamed) { await chain; continue; }
          await chain;
          await onSegment(toBuffer(result?.audio));
        }
      } finally { signal.removeEventListener('abort', stop); unsubscribe?.(); }
    },
    generateImage: async (prompt, size, signal, operation) => {
      const requestId = crypto.randomUUID();
      const stop = () => { void bridge.cancel(requestId); };
      signal.addEventListener('abort', stop, { once: true });
      try {
        const result = await bridge.createImage({ requestId, prompt: prompt.slice(0, 2_000), size, ...(operation ? { mode: operation.mode, base: operation.base.slice(0, 2_000), strength: operation.strength, image: new Uint8Array(await operation.image.arrayBuffer()) } : {}) });
        if (!result?.bytes) throw new Error(String(result?.error || 'Generazione immagine non riuscita.'));
        return { blob: new Blob([result.bytes], { type: result.mime }), prompt: String(result.prompt || prompt) };
      } finally { signal.removeEventListener('abort', stop); }
    },
    warmImages: () => { void bridge.warmImages?.().catch(() => undefined); },
    pickAttachments: async () => {
      const selected = await bridge.selectAttachments() as Array<{ id: string; name: string; kind?: string; size?: number }>;
      return selected.map((item) => ({ id: item.id, name: item.name, mime: item.kind === 'image' ? 'image/*' : 'application/octet-stream', size: Number(item.size) || 0, data: '' }));
    },
    acceptsDroppedFiles: false,
    loadConversations: async () => {
      const records = await bridge.listConversationHistory() as Array<{ id: string; title: string; createdAt: number; updatedAt: number; turns: Array<{ role: 'user' | 'assistant'; content: string; createdAt: number }> }>;
      return records.map((record) => ({ id: record.id, title: record.title, createdAt: record.createdAt, updatedAt: record.updatedAt,
        messages: record.turns.map((turn, index) => ({ id: `${record.id}-${index}`, role: turn.role, content: turn.content, createdAt: turn.createdAt })) }));
    },
    // Salvataggio differito: la cronologia su disco alimenta anche la memoria automatica.
    saveConversation: (conversation) => {
      window.clearTimeout(saveTimers.get(conversation.id));
      saveTimers.set(conversation.id, window.setTimeout(() => { saveTimers.delete(conversation.id); void bridge.saveConversationHistory(toRecord(conversation)); }, 600));
    },
    removeConversation: (id) => { void bridge.removeConversationHistory(id); },
    forgetRemote: async () => {},
    admitted: async () => (typeof bridge.serviceAccess === 'function' ? bridge.serviceAccess().catch(() => null) : true),
    rate: async (requestId, rating) => { await bridge.rateResponse({ requestId, rating, target: 'current' }); },
    projects: typeof bridge.listProjects === 'function' ? {
      list: async () => { const items = await bridge.listProjects(); return Array.isArray(items) ? items as StoredProject[] : []; },
      save: async (project) => { await bridge.saveProject(project); },
      remove: async (id) => { await bridge.removeProject(id); }
    } : null
  };
}

// #endregion

const bridge = (window as unknown as { nexus?: Bridge }).nexus;
/** Ponte IPC del desktop, null sul web: lo usano i pannelli del Centro di controllo. */
export const desktopBridge: Bridge | null = bridge && typeof bridge.streamChat === 'function' ? bridge : null;
let ownerInstall: Promise<boolean> | null = null;
/** Installazione di chi gestisce il server: solo lì compare il collegamento del telefono, mai nell'app pubblica. */
export const isOwnerInstall = (): Promise<boolean> => ownerInstall ??= desktopBridge
  ? Promise.resolve(desktopBridge.bootstrap?.()).then((value: { runtime?: { distributionMode?: string } }) => value?.runtime?.distributionMode === 'developer').catch(() => false)
  : Promise.resolve(false);
export const platform: Platform = desktopBridge ? desktopPlatform(desktopBridge) : isPairedIngress() ? pairedPlatform() : webPlatform;
