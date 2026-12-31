/**
 * @module web/api
 * @description Client del contratto pubblico esistente (/api/guest/*): sessione anonima, streaming NDJSON con ripresa, annullamento e cancellazione.
 */
import type { Meaning } from './search';
import { readStatus, type ReachedStatus } from './service-status.ts';
import { pause, retryDelay, type RetryCause } from './stream-retry.ts';

/** «peak» esiste solo nell'app del proprietario: il server lo riconosce, altrove vale come «deep». */
export type ChatMode = 'fast' | 'deep' | 'peak';
/** Quanto ragionare prima di rispondere. */
export type Effort = 'low' | 'medium' | 'high' | 'extra' | 'max';
export interface Turn { role: 'user' | 'assistant'; content: string }
/** `url` vuoto: fonte senza indirizzo sicuro, mostrata senza link. */
export interface Source { title?: string; url: string; snippet?: string }
/** Passo del piano visibile dell'agente. */
export interface PlanStep { title: string; status: 'pending' | 'in_progress' | 'done' | 'skipped' }
/** Revisione di un'azione dell'agente sul desktop: diff a righe dei file o comando esatto, da autorizzare una volta. */
export interface DiffLine { kind: ' ' | '+' | '-'; text: string; old: number | null; new: number | null }
export interface DiffHunk { oldStart: number; newStart: number; lines: DiffLine[] }
export interface ReviewFile { path: string; status: 'created' | 'modified'; added: number; removed: number; truncated: boolean; hunks: DiffHunk[]; note?: string }
export interface ActionReview {
  ticketId: string; tool: string; label: string; risk: 'low' | 'medium' | 'high' | 'critical'; rollback: string; expiresAt: number;
  files: ReviewFile[]; text: string; command?: string; cwd?: string; status: 'pending' | 'approved' | 'denied' | 'expired';
  /** Applicazione parziale: blocchi scritti su quelli proposti. */
  applied?: number; total?: number;
  /** Verifica automatica dopo la scrittura (sintassi, senza eseguire codice). */
  check?: WriteCheck;
  /** Chi ha deciso, se non la scheda stessa: rifiuto arrivato da Control sul telefono. */
  decidedBy?: 'phone';
}
export interface WriteCheck { status: 'passed' | 'failed'; checked: number; errors: Array<{ file: string; line: number; message: string }> }
/** Blocchi esclusi dall'utente, per file (percorso relativo come nella revisione, indici dei blocchi). */
export interface HunkSelection { files: Array<{ path: string; rejected: number[] }> }
export interface ApprovalOutcome { accepted: boolean; error?: string }
export interface Preferences { responseStyle: 'concise' | 'natural' | 'detailed'; tone: 'neutral' | 'warm' | 'direct'; responseLanguage: 'auto' | 'it' | 'en' | 'es' | 'fr' | 'de' }

export type StreamEvent =
  | { type: 'token'; token: string; cursor: number }
  | { type: 'replace'; text: string }
  /** `step`: un passaggio vero (strumento, verifica) da tenere nella traccia; senza, si legge e passa. */
  | { type: 'phase'; label: string; step?: boolean }
  | { type: 'thought'; text: string }
  | { type: 'research'; stage: 'search' | 'sources' | 'read'; queries?: string[]; sources?: Source[]; url?: string }
  | { type: 'site-icon'; host: string; icon: string }
  | { type: 'sources'; sources: Source[] }
  | { type: 'memory'; memory: { action: 'remember' | 'update' | 'forget'; id?: number | null; content?: string; count: number } }
  | { type: 'plan'; plan: PlanStep[] }
  | { type: 'approval'; approval: ActionReview }
  | { type: 'approval-settled'; ticketId: string; approved: boolean; applied?: number; total?: number; by?: 'phone' }
  | { type: 'approval-check'; ticketId: string; check: WriteCheck }
  | { type: 'complete'; message: string; sources: Source[] }
  | { type: 'error'; error: string };

const INSTALLATION_KEY = 'nxs.next.installation';
const SESSION_KEY = 'nxs.next.session';
/** Il proprietario ha chiuso l'ingresso pubblico. */
export const ACCESS_CLOSED = 'nxs-access-closed';

function safeStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

/** Identificativo anonimo dell'installazione: generato in locale, mai derivato da dati personali. */
export function installationId(): string {
  const storage = safeStorage();
  const existing = storage?.getItem(INSTALLATION_KEY);
  if (existing && /^[a-f0-9-]{20,80}$/i.test(existing)) return existing;
  const created = crypto.randomUUID();
  storage?.setItem(INSTALLATION_KEY, created);
  return created;
}

interface Session { token: string; expiresAt: number }

let pending: Promise<Session> | null = null;

const forgetSession = () => { try { window.sessionStorage.removeItem(SESSION_KEY); } catch { /* storage non disponibile */ } };

async function bootstrap(): Promise<Session> {
  const response = await fetch('/api/guest/bootstrap', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
    body: JSON.stringify({ installationId: installationId() })
  });
  const body = await response.json().catch(() => ({}));
  if (body.code === 'OWNER_ONLY') { forgetSession(); window.dispatchEvent(new Event(ACCESS_CLOSED)); throw Object.assign(new Error('Questa AI è privata.'), { ownerOnly: true }); }
  if (!response.ok || typeof body.token !== 'string') throw new Error(body.error || 'Sessione non disponibile. Riprova tra poco.');
  const session = { token: body.token, expiresAt: Number(body.expiresAt) || Date.now() + 30 * 60_000 };
  try { window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* sessione solo in memoria */ }
  return session;
}

/** L'ingresso è aperto? null se ora non risponde. */
export async function admitted(): Promise<boolean | null> {
  try {
    // Lo dice il server, non la chiave della scheda: quella sembra buona anche dopo che l'ingresso si è chiuso.
    const response = await fetch('/api/status', { cache: 'no-store', credentials: 'omit' });
    if (response.status === 403 && (await response.json().catch(() => ({}))).code === 'OWNER_ONLY') { forgetSession(); return false; }
    if (!response.ok) return null;
    await session();
    return true;
  } catch (failure) { return (failure as { ownerOnly?: boolean })?.ownerOnly ? false : null; }
}

/** Riusa il token della scheda finché valido; un solo bootstrap concorrente. */
export async function session(force = false): Promise<Session> {
  if (!force) {
    try {
      const cached = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) || 'null') as Session | null;
      if (cached?.token && cached.expiresAt - 60_000 > Date.now()) return cached;
    } catch { /* storage non disponibile */ }
  }
  pending ??= bootstrap().finally(() => { pending = null; });
  return pending;
}

export async function authorized(path: string, init: RequestInit, retried = false): Promise<Response> {
  const { token } = await session(retried);
  const response = await fetch(path, { ...init, credentials: 'omit', headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
  if (response.status === 401 && !retried) return authorized(path, init, true);
  return response;
}

export interface Attachment { name: string; mime: string; data: string; size: number }

export interface StreamRequest {
  text: string; history: Turn[]; mode: ChatMode; clientMessageId: string;
  conversationPreferences: Preferences; signal: AbortSignal; onEvent: (event: StreamEvent) => void;
  attachments?: Attachment[];
  effort?: Effort;
  /** Qui le immagini si possono creare: il modello può chiederne una invece di rispondere a parole. */
  canDraw?: boolean;
  /** Questa pagina sa comporre file Excel, Word e CSV dalla risposta. */
  canSave?: boolean;
}

/**
 * Invia un messaggio e consuma lo stream NDJSON. Se la connessione cade prima
 * dell'evento finale, riprende dallo stesso cursore con lo stesso
 * clientMessageId (il server deduplica): nessuna risposta duplicata.
 */
export async function streamMessage(request: StreamRequest): Promise<void> {
  let cursor = 0;
  let text = '';
  let failures = 0;
  let warmingSince = 0;
  // Un calo di rete (fetch o lettura che falliscono, stream chiuso senza evento finale) non perde la risposta:
  // si attende con pause crescenti e ci si ricollega dallo stesso cursore. Con il motore in preparazione il
  // messaggio aspetta che sia pronto invece di fallire.
  const waitAndRetry = async (cause: RetryCause, label: string): Promise<boolean> => {
    const delay = retryDelay(cause, failures, warmingSince ? Date.now() - warmingSince : 0);
    if (delay === null) return false;
    if (cause === 'network') failures += 1;
    request.onEvent({ type: 'phase', label });
    try { await pause(delay, request.signal); } catch { return false; }
    return true;
  };
  while (!request.signal.aborted) {
    let response: Response;
    try {
      response = await authorized('/api/guest/messages/stream', {
        method: 'POST', signal: request.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: request.text, history: request.history.slice(-24), mode: request.mode, clientMessageId: request.clientMessageId, conversationPreferences: request.conversationPreferences, cursor, ...(request.effort && request.effort !== 'medium' ? { effort: request.effort } : {}), ...(request.canDraw ? { canDraw: true } : {}), ...(request.canSave ? { canSave: true } : {}),
          ...(request.attachments?.length ? { attachments: request.attachments.map(({ name, mime, data }) => ({ name, mime, data })) } : {}) })
      });
    } catch (error) {
      if (request.signal.aborted) return;
      if (await waitAndRetry('network', 'Connessione persa: mi ricollego…')) continue;
      throw error;
    }
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => ({}));
      // Solo prima del primo token: a risposta iniziata un riavvio del server ne ha perso il registro.
      if (response.status === 503 && body.status === 'not_ready' && cursor === 0) {
        warmingSince ||= Date.now();
        if (await waitAndRetry('warming', 'Il motore si sta preparando: invio appena è pronto…')) continue;
      }
      // L'edge risponde 503 "offline" (o 502/504) quando il server non è raggiungibile: è un calo di rete.
      if ((response.status === 503 && body.status === 'offline') || response.status === 502 || response.status === 504) {
        if (await waitAndRetry('network', 'Server non raggiungibile: riprovo…')) continue;
      }
      if (request.signal.aborted) return;
      throw new Error(body.error || (response.status === 503 ? 'Il servizio AI si sta preparando. Riprova tra poco.' : 'Richiesta non riuscita.'));
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    const cursorAtStart = cursor;
    let buffer = '';
    let terminal = false;
    let dropped = false;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          let event: Record<string, unknown>;
          try { event = JSON.parse(line); } catch { continue; }
          if (event.type === 'heartbeat') continue;
          if (event.type === 'token' && typeof event.token === 'string') {
            text += event.token; cursor = Number(event.cursor) || text.length;
            request.onEvent({ type: 'token', token: event.token, cursor });
          } else if (event.type === 'phase') {
            // Contratto del gateway: { type: 'phase', activity: { text, phase, step } }.
            const phase = phaseEvent(event.activity);
            if (phase) request.onEvent(phase);
          } else if (event.type === 'thought' || event.type === 'research') {
            const work = workEvent(event);
            if (work) request.onEvent(work);
          } else if (event.type === 'sources' && Array.isArray(event.sources)) {
            request.onEvent({ type: 'sources', sources: normalizeSources(event.sources) });
          } else if (event.type === 'complete') {
            terminal = true;
            const message = typeof event.message === 'string' && event.message ? event.message : text;
            request.onEvent({ type: 'complete', message, sources: normalizeSources(event.sources) });
          } else if (event.type === 'error') {
            terminal = true;
            request.onEvent({ type: 'error', error: typeof event.error === 'string' ? event.error : 'La risposta non è stata completata.' });
          }
        }
      }
    } catch {
      dropped = true;
    } finally { reader.releaseLock(); }
    if (terminal || request.signal.aborted) return;
    if (cursor > cursorAtStart) failures = 0;
    if (!await waitAndRetry('network', dropped ? 'Connessione persa: riprendo da dove ero…' : 'Riprendo la risposta…')) break;
  }
  if (!request.signal.aborted) request.onEvent({ type: 'error', error: 'Connessione interrotta. Riprova.' });
}

/** Fasi di circostanza (comprendo, preparo, formulo): il server le segna, qui non si raccontano. */
const SILENT_STEPS = new Set(['understand', 'plan', 'retrieve', 'respond']);

/** Una fase da mostrare, o niente se dice soltanto che sta lavorando. */
export function phaseEvent(value: unknown): StreamEvent | null {
  const activity = value as { text?: unknown; phase?: unknown; step?: unknown } | undefined;
  if (typeof activity?.text !== 'string' || !activity.text || activity.phase === 'done' || activity.phase === 'error' || SILENT_STEPS.has(String(activity.step))) return null;
  return { type: 'phase', label: activity.text.slice(0, 160), ...(activity.step === 'note' ? { step: true } : {}) };
}

/** Pensiero e ricerca dal vivo, uguali su web, dispositivo collegato e app desktop. */
export function workEvent(event: Record<string, unknown>): StreamEvent | null {
  if (event.type === 'thought') return typeof event.text === 'string' && event.text ? { type: 'thought', text: event.text.slice(0, 4_000) } : null;
  if (event.stage === 'search') return { type: 'research', stage: 'search', queries: (Array.isArray(event.queries) ? event.queries : []).filter((query): query is string => typeof query === 'string' && query !== '').slice(0, 4).map((query) => query.slice(0, 160)) };
  if (event.stage === 'sources') { const sources = normalizeSources(event.sources); return sources.length ? { type: 'research', stage: 'sources', sources } : null; }
  if (event.stage === 'icon') return typeof event.host === 'string' && typeof event.icon === 'string' && /^data:image\//.test(event.icon) && event.icon.length < 70_100 ? { type: 'site-icon', host: event.host.slice(0, 253), icon: event.icon } : null;
  return event.stage === 'read' && typeof event.url === 'string' && event.url.startsWith('https://') ? { type: 'research', stage: 'read', url: event.url } : null;
}

function normalizeSources(value: unknown): Source[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const url = typeof item?.url === 'string' ? item.url : '';
    try { if (new URL(url).protocol !== 'https:') return []; } catch { return []; }
    return [{ url, title: typeof item.title === 'string' ? item.title.slice(0, 200) : undefined, snippet: typeof item.snippet === 'string' ? item.snippet.slice(0, 300) : undefined }];
  }).slice(0, 12);
}

export async function cancelMessage(clientMessageId: string): Promise<void> {
  await authorized('/api/guest/messages/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientMessageId }) }).catch(() => undefined);
}

/** Voto anonimo della risposta: solo il segno, mai il testo (non è consenso all'addestramento). */
export async function rateMessage(clientMessageId: string, rating: 1 | -1): Promise<void> {
  const response = await authorized('/api/guest/rating', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientMessageId, rating }) });
  if (!response.ok) throw new Error('Valutazione non registrata.');
}

/**
 * Vettori per la ricerca per significato nella cronologia: il server li calcola con il modello locale e non
 * conserva i testi. Qualsiasi errore restituisce una lista vuota: resta la ricerca testuale.
 */
export async function embedForSearch(texts: string[], signal?: AbortSignal): Promise<Meaning> {
  try {
    const response = await authorized('/api/guest/search/embed', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts: texts.map((text) => text.slice(0, 2_000)) }) });
    if (!response.ok) return { vectors: [] };
    const body = await response.json() as { vectors?: unknown; near?: number };
    return Array.isArray(body.vectors) && body.vectors.every((vector) => Array.isArray(vector)) ? { vectors: body.vectors as number[][], near: body.near } : { vectors: [] };
  } catch { return { vectors: [] }; }
}

/** Cancella sul server le risposte conservate per la ripresa (le chat restano solo locali). */
export async function forgetServerMemory(): Promise<void> {
  await authorized('/api/guest/memory', { method: 'DELETE' }).catch(() => undefined);
}

export interface Capabilities { voiceInput: boolean; voiceOutput: boolean; attachments: boolean; images?: boolean; imageEdit?: boolean; /** false: qui la ricerca dal vivo non c'è. */ web?: boolean }

/** Manifest pubblico: mostra solo le funzioni davvero disponibili ora. */
export async function capabilities(): Promise<Capabilities> {
  try {
    const response = await fetch('/api/capabilities', { cache: 'no-store', credentials: 'omit' });
    // Schema nexusnxs.capabilities.v1: capabilities: [{ id, state }].
    const body = await response.json() as { capabilities?: Array<{ id?: string; state?: string; mode?: string }> };
    const find = (id: string) => body.capabilities?.find((item) => item.id === id);
    const state = (id: string) => find(id)?.state;
    // "degraded": il generatore si sta riprendendo da un errore, ma accetta richieste.
    const images = state('image-generation') === 'available' || state('image-generation') === 'degraded';
    return { voiceInput: state('voice-input') === 'available', voiceOutput: state('voice-output') === 'available', attachments: state('attachments') === 'available',
      web: state('web-research') !== 'unavailable', images, imageEdit: images && find('image-generation')?.mode === 'edit' };
  } catch { return { voiceInput: false, voiceOutput: false, attachments: true, images: false }; }
}

export interface GeneratedImage { blob: Blob; prompt: string }
/** Modifica ("rendila notturna") o ingrandimento di un'immagine esistente. */
export interface ImageOperation { mode: 'edit' | 'upscale'; image: Blob; base: string; strength?: number }

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

/** Carica il generatore mentre l'utente scrive: nessun contenuto inviato, errori ignorati. */
export async function warmImages(): Promise<void> {
  await authorized('/api/guest/images/warm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => undefined);
}

/** Immagine creata sul server: restituisce il file e il prompt effettivo (migliorato dal modello, se disponibile). */
export async function generateImage(prompt: string, size: string, signal?: AbortSignal, operation?: ImageOperation): Promise<GeneratedImage> {
  const extra = operation ? { mode: operation.mode, base: operation.base.slice(0, 2_000), image: await blobBase64(operation.image), ...(operation.strength ? { strength: operation.strength } : {}) } : {};
  const response = await authorized('/api/guest/images/generate', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: prompt.slice(0, 2_000), size, ...extra })
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || (response.status === 429 ? 'Limite immagini raggiunto. Riprova più tardi.' : 'Generazione immagine non riuscita.'));
  }
  const blob = await response.blob();
  if (!/^image\/(png|jpeg|webp)$/.test(blob.type)) throw new Error('Il server non ha restituito un’immagine valida.');
  let refined = prompt;
  try { refined = decodeURIComponent(response.headers.get('X-Nexus-Image-Prompt') || '') || prompt; } catch { /* intestazione non valida: prompt originale */ }
  return { blob, prompt: refined };
}

export async function transcribe(wav: Blob, signal?: AbortSignal): Promise<string> {
  const response = await authorized('/api/guest/voice/transcribe', { method: 'POST', signal, headers: { 'Content-Type': 'audio/wav', 'X-Nexus-Speech-Language': 'auto' }, body: wav });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || typeof body.text !== 'string') throw new Error(body.error || 'Trascrizione non riuscita.');
  return body.text;
}

/** Sintesi progressiva: ogni segmento WAV arriva appena pronto. */
export async function synthesize(text: string, { signal, onSegment, language = 'it' }: { signal: AbortSignal; onSegment: (wav: ArrayBuffer) => Promise<void> | void; language?: string }): Promise<void> {
  const response = await authorized('/api/guest/voice/synthesize', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
    body: JSON.stringify({ text, language, delivery: 'warm' })
  });
  if (!response.ok || !response.body) { const body = await response.json().catch(() => ({})); throw new Error(body.error || 'Voce non disponibile.'); }
  if (!String(response.headers.get('content-type')).includes('ndjson')) { await onSegment(await response.arrayBuffer()); return; }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as { type?: string; audio?: string };
      if (event.type === 'error') throw new Error('Sintesi vocale interrotta.');
      if (event.type === 'audio' && event.audio) await onSegment(Uint8Array.from(atob(event.audio), (char) => char.charCodeAt(0)).buffer);
    }
  }
}

export async function serviceStatus(): Promise<ReachedStatus> {
  try {
    return await readStatus(await fetch('/readyz', { cache: 'no-store', credentials: 'omit' }));
  } catch { return 'offline'; }
}
