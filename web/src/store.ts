/**
 * @module web/store
 * @description Conversazioni solo locali (nessun account): stato esterno minimo con useSyncExternalStore e persistenza limitata.
 */
import { useSyncExternalStore } from 'react';
import type { ActionReview, ChatMode, Effort, PlanStep, Preferences, Source } from './api';
import { isEffort, knowOwnMind } from './minds.ts';
import { family } from './branches.ts';
import type { TrailItem } from './steps.ts';
// Archivio immagini caricato solo quando c'è qualcosa da cancellare: non pesa sull'avvio.
const imageStore = () => import('./imagine.ts');

/** Degli allegati si conservano solo nome, tipo e dimensione: i contenuti non vengono salvati. */
export interface AttachmentMeta { name: string; mime: string; size: number }
/** `trail`: ricerche, pensiero e passaggi veri prima della risposta; `sources`: fonti citate. */
/** Ricordo salvato, aggiornato o dimenticato durante il turno (avviso con Vedi / Annulla). */
export interface MemoryNotice { action: 'remember' | 'update' | 'forget'; id?: number | null; content?: string; count: number; undone?: boolean }
/** Immagine generata: il file resta in IndexedDB su questo dispositivo, qui solo riferimento e prompt. */
export interface ImageNotice { id: string; prompt: string; refined?: string; size: string; status: 'generating' | 'done' | 'error'; startedAt: number; seconds?: number;
  /** Modifica o ingrandimento di un'immagine precedente (id della sorgente). */
  kind?: 'edit' | 'upscale'; source?: string; base?: string;
  /** Modifica: altre intensità della stessa modifica e quella mostrata (id); la scelta è la base delle modifiche successive. */
  alternatives?: ImageAlternative[]; selected?: string }
export interface ImageAlternative { id: string; strength: number; status: 'generating' | 'done' | 'error'; seconds?: number }
/** Immagine mostrata (e sorgente delle modifiche successive): l'intensità scelta, altrimenti l'originale. */
export const shownImageId = (image: ImageNotice) => image.selected && image.alternatives?.some((item) => item.id === image.selected && item.status === 'done') ? image.selected : image.id;
export interface Message { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; sources?: Source[]; trail?: TrailItem[]; files?: string[]; plan?: PlanStep[]; approvals?: ActionReview[]; memory?: MemoryNotice; error?: boolean; interrupted?: boolean; attachments?: AttachmentMeta[]; voice?: boolean; rating?: 'up' | 'down'; requestId?: string; image?: ImageNotice }
export interface Conversation { id: string; title: string; createdAt: number; updatedAt: number; messages: Message[] }
/** File di un progetto: solo testo estratto, conservato su questo dispositivo. */
export interface ProjectFile { id: string; name: string; size: number; text: string }
/** Progetto: cartella di conversazioni con istruzioni e file che diventano contesto di ogni risposta. */
export interface Project { id: string; name: string; instructions: string; files: ProjectFile[]; createdAt: number; updatedAt: number }
/** Spazio di lavoro, come in Claude: la chat per parlare, il codice per costruire. Ognuno ha la sua cronologia. */
export type Workspace = 'chat' | 'code';
export interface State {
  conversations: Conversation[];
  /** Conversazioni fissate in cima (id): restano anche quando la cronologia arriva dal disco o dal PC. */
  pinned: string[];
  projects: Project[];
  /** Conversazione → progetto. Separato dalle conversazioni: sopravvive al ricaricamento dal disco o dal PC. */
  projectOf: Record<string, string>;
  /** Progetto aperto nella barra laterale (filtra la cronologia e accoglie le nuove chat). */
  projectView: string | null;
  /** Spazio di lavoro attivo (Chat o Codice). */
  workspace: Workspace;
  /** Conversazioni di codice (id → 'code'). Separato come projectOf: sopravvive al ricaricamento dal disco o dal PC. */
  workspaceOf: Record<string, 'code'>;
  /** Conversazione → famiglia di rami (id del capostipite). Separato come projectOf: sopravvive al ricaricamento dal disco o dal PC. */
  familyOf: Record<string, string>;
  activeId: string | null;
  mode: ChatMode;
  /** Il modello in più che il server ha annunciato a questa installazione, se c'è. */
  ownMind?: string;
  effort: Effort;
  preferences: Preferences;
  generating: boolean;
  phase: string;
}

const STORAGE_KEY = 'nxs.next.state.v1';
const MAX_CONVERSATIONS = 100;
const MAX_MESSAGES = 120;

const DEFAULT_STATE: State = {
  conversations: [], pinned: [], projects: [], projectOf: {}, projectView: null, workspace: 'chat', workspaceOf: {}, familyOf: {}, activeId: null, mode: 'fast', effort: 'medium',
  preferences: { responseStyle: 'natural', tone: 'neutral', responseLanguage: 'auto' },
  generating: false, phase: ''
};

function load(): State {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    if (!parsed || !Array.isArray(parsed.conversations)) return DEFAULT_STATE;
    const projects = sanitizeProjects(parsed.projects);
    const known = new Set(projects.map((project) => project.id));
    const projectOf = Object.fromEntries(Object.entries(parsed.projectOf && typeof parsed.projectOf === 'object' ? parsed.projectOf : {})
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && known.has(entry[1])));
    // Un'immagine rimasta "in creazione" alla chiusura della pagina non arriverà più.
    const stale = (image?: ImageNotice) => image?.status === 'generating' || Boolean(image?.alternatives?.some((item) => item.status === 'generating'));
    const settle = (image: ImageNotice): ImageNotice => ({ ...image, status: image.status === 'generating' ? 'error' : image.status,
      ...(image.alternatives ? { alternatives: image.alternatives.map((item) => item.status === 'generating' ? { ...item, status: 'error' as const } : item) } : {}) });
    // Le chat vuote (aperte e mai scritte) non sopravvivono al riavvio: nessuna riga fantasma in elenco.
    const conversations = (parsed.conversations as Conversation[]).filter((item) => Array.isArray(item?.messages) && item.messages.length > 0).map((item) => item.messages?.some((message) => stale(message.image))
      ? { ...item, messages: item.messages.map((message) => stale(message.image) ? { ...message, image: settle(message.image!) } : message) } : item);
    const workspaceOf = Object.fromEntries(Object.entries(parsed.workspaceOf && typeof parsed.workspaceOf === 'object' ? parsed.workspaceOf : {})
      .filter((entry): entry is [string, 'code'] => entry[1] === 'code'));
    const familyOf = Object.fromEntries(Object.entries(parsed.familyOf && typeof parsed.familyOf === 'object' ? parsed.familyOf : {})
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    const activeId = conversations.some((item) => item.id === parsed.activeId) ? parsed.activeId : null;
    // «web» era un interruttore: ora la ricerca parte da sola quando serve.
    const { web: _web, ...kept } = parsed;
    const ownMind = typeof parsed.ownMind === 'string' ? parsed.ownMind.slice(0, 40) : '';
    knowOwnMind(ownMind);
    return { ...DEFAULT_STATE, ...kept, ownMind, mode: parsed.mode === 'peak' && ownMind ? 'peak' : ['deep', 'peak'].includes(parsed.mode) ? 'deep' : 'fast', effort: isEffort(parsed.effort) ? parsed.effort : 'medium', conversations, activeId, workspaceOf, familyOf, workspace: parsed.workspace === 'code' ? 'code' : 'chat', pinned: Array.isArray(parsed.pinned) ? parsed.pinned.filter((id: unknown) => typeof id === 'string') : [],
      projects, projectOf, projectView: known.has(parsed.projectView) ? parsed.projectView : null, generating: false, phase: '' };
  } catch { return DEFAULT_STATE; }
}

/** Limiti dei progetti: restano nell'archivio locale del browser (≈5 MB condivisi con la cronologia). */
export const PROJECT_LIMITS = { projects: 24, files: 20, fileChars: 200_000, totalChars: 600_000, instructions: 4_000, name: 60 };

function sanitizeProjects(value: unknown): Project[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, PROJECT_LIMITS.projects).flatMap((item) => {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') return [];
    const files = Array.isArray(item.files) ? item.files.filter((file: ProjectFile) => file && typeof file.id === 'string' && typeof file.name === 'string' && typeof file.text === 'string').slice(0, PROJECT_LIMITS.files) : [];
    return [{ id: item.id, name: item.name.slice(0, PROJECT_LIMITS.name), instructions: String(item.instructions || '').slice(0, PROJECT_LIMITS.instructions), files,
      createdAt: Number(item.createdAt) || Date.now(), updatedAt: Number(item.updatedAt) || Date.now() }];
  });
}

let state: State = load();
const listeners = new Set<() => void>();

function persist() {
  try {
    const { generating: _generating, phase: _phase, ...durable } = state;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(durable));
  } catch { /* storage pieno o negato: la sessione continua in memoria */ }
}

let persistTimer = 0;
export function setState(update: (current: State) => State, { durable = true } = {}) {
  state = update(state);
  for (const listener of listeners) listener();
  if (durable) { window.clearTimeout(persistTimer); persistTimer = window.setTimeout(persist, 250); }
}

export function getState() { return state; }

/** Ascolta ogni cambio di stato (sincronizzazione dei progetti); restituisce la funzione che smette. */
export function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

export function useStore<T>(select: (current: State) => T): T {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => select(state));
}

export const uid = () => crypto.randomUUID();

export function activeConversation(current = state): Conversation | null {
  return current.conversations.find((item) => item.id === current.activeId) ?? null;
}

export function newConversation(): string {
  // Idempotente: una chat vuota nello stesso contesto (progetto o nessuno, chat o codice) viene riaperta,
  // così premere più volte "+" non accumula conversazioni vuote.
  const scope = state.projectView ?? null;
  const code = state.workspace === 'code';
  const empty = state.conversations.find((item) => !item.messages.length && (state.projectOf[item.id] ?? null) === scope && (state.workspaceOf[item.id] === 'code') === code);
  if (empty) {
    if (state.activeId !== empty.id) setState((current) => ({ ...current, activeId: empty.id }));
    return empty.id;
  }
  const id = uid();
  const now = Date.now();
  // Una chat nuova aperta dentro un progetto ne eredita istruzioni e file.
  setState((current) => ({ ...current, activeId: id, conversations: [{ id, title: 'Nuova conversazione', createdAt: now, updatedAt: now, messages: [] }, ...current.conversations].slice(0, MAX_CONVERSATIONS),
    projectOf: current.projectView ? { ...current.projectOf, [id]: current.projectView } : current.projectOf,
    workspaceOf: current.workspace === 'code' ? { ...current.workspaceOf, [id]: 'code' } : current.workspaceOf }));
  return id;
}

/** Passa da Chat a Codice (o viceversa): si apre l'ultima conversazione di quello spazio, se c'è. */
export function setWorkspace(workspace: Workspace) {
  setState((current) => {
    if (current.workspace === workspace) return current;
    const active = current.activeId && (current.workspaceOf[current.activeId] === 'code') === (workspace === 'code') ? current.activeId : null;
    return { ...current, workspace, activeId: active };
  });
}

/** Una conversazione appartiene allo spazio di codice? */
export const isCodeConversation = (id: string | null | undefined, current = state) => Boolean(id && current.workspaceOf[id] === 'code');

/** L'archivio conserva soltanto il testo: immagini, fonti e traccia di ogni messaggio restano quelle già note qui. */
export function keepExtras(stored: Conversation, known?: Conversation): Conversation {
  if (!known) return stored;
  const mine = new Map(known.messages.map((message) => [`${message.role}:${message.createdAt}`, message]));
  return { ...stored, messages: stored.messages.map((message) => { const local = mine.get(`${message.role}:${message.createdAt}`); return local ? { ...local, content: message.content } : message; }) };
}

export function updateConversation(id: string, update: (conversation: Conversation) => Conversation, options?: { durable?: boolean }) {
  setState((current) => ({
    ...current,
    conversations: current.conversations.map((item) => item.id === id ? { ...update(item), updatedAt: Date.now() } : item)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }), options);
}

export function appendMessage(conversationId: string, message: Message) {
  updateConversation(conversationId, (conversation) => ({
    ...conversation,
    title: conversation.messages.length === 0 && message.role === 'user' && conversation.title === 'Nuova conversazione' ? message.content.replace(/\s+/g, ' ').slice(0, 64) : conversation.title,
    messages: [...conversation.messages, message].slice(-MAX_MESSAGES)
  }));
}

export function deleteConversation(id: string) {
  const imagesOf = (conversation?: Conversation) => conversation?.messages
    .flatMap((message) => message.image ? [message.image.id, ...(message.image.alternatives ?? []).map((item) => item.id)] : []) ?? [];
  // Un ramo mostra le stesse immagini dell'originale: si cancellano solo quelle che non servono più a nessuno.
  const kept = new Set(state.conversations.filter((item) => item.id !== id).flatMap(imagesOf));
  const images = imagesOf(state.conversations.find((item) => item.id === id)).filter((image) => !kept.has(image));
  if (images.length) void imageStore().then((module) => module.deleteImages(images)).catch(() => null);
  setState((current) => {
    const { [id]: _removed, ...projectOf } = current.projectOf;
    const { [id]: _kind, ...workspaceOf } = current.workspaceOf;
    const { [id]: _family, ...familyOf } = current.familyOf;
    return { ...current, projectOf, workspaceOf, familyOf, pinned: current.pinned.filter((item) => item !== id), conversations: current.conversations.filter((item) => item.id !== id), activeId: current.activeId === id ? null : current.activeId };
  });
}

/** Fissata se lo è uno qualsiasi dei suoi rami. */
export const isPinned = (id: string, current: Pick<State, 'pinned' | 'familyOf'> = state) => current.pinned.includes(id)
  || Boolean(current.familyOf[id] && current.pinned.some((item) => current.familyOf[item] === current.familyOf[id]));

export function togglePin(id: string) {
  setState((current) => {
    const root = current.familyOf[id];
    return { ...current, pinned: isPinned(id, current) ? current.pinned.filter((item) => item !== id && (!root || current.familyOf[item] !== root)) : [id, ...current.pinned] };
  });
}

/** Rinomina senza spostare la conversazione in cima: il titolo non è un'attività nuova. */
export function renameConversation(id: string, title: string) {
  const clean = title.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!clean) return;
  const rows = new Set(family(id, state).map((item) => item.id));
  setState((current) => ({ ...current, conversations: current.conversations.map((item) => rows.has(item.id) ? { ...item, title: clean } : item) }));
}

/** Nuovo ramo con i primi `keep` messaggi: diventa quello aperto, l'originale resta com'è nella stessa famiglia. */
export function branchConversation(id: string, keep: number): string | null {
  const source = state.conversations.find((item) => item.id === id);
  if (!source || keep < 0) return null;
  const fork = uid();
  const now = Date.now();
  const messages = source.messages.slice(0, keep).map((message) => ({ ...message, id: uid(), rating: undefined }));
  setState((current) => ({ ...current, activeId: fork,
    conversations: [{ id: fork, title: source.title, createdAt: now, updatedAt: now, messages }, ...current.conversations].slice(0, MAX_CONVERSATIONS),
    projectOf: current.projectOf[id] ? { ...current.projectOf, [fork]: current.projectOf[id] } : current.projectOf,
    workspaceOf: current.workspaceOf[id] ? { ...current.workspaceOf, [fork]: current.workspaceOf[id] } : current.workspaceOf,
    familyOf: { ...current.familyOf, [id]: current.familyOf[id] ?? id, [fork]: current.familyOf[id] ?? id } }));
  return fork;
}

// #region Progetti

export function createProject(name = 'Nuovo progetto'): string {
  const id = uid();
  const now = Date.now();
  setState((current) => ({ ...current, projectView: id,
    projects: [{ id, name: name.trim().slice(0, PROJECT_LIMITS.name) || 'Nuovo progetto', instructions: '', files: [], createdAt: now, updatedAt: now }, ...current.projects].slice(0, PROJECT_LIMITS.projects) }));
  return id;
}

export function updateProject(id: string, update: (project: Project) => Partial<Project>) {
  setState((current) => ({ ...current, projects: current.projects.map((project) => project.id === id ? { ...project, ...update(project), updatedAt: Date.now() } : project) }));
}

/** Elimina il progetto, non le sue conversazioni: tornano nella cronologia generale. */
export function deleteProject(id: string) {
  setState((current) => ({ ...current, projects: current.projects.filter((project) => project.id !== id),
    projectOf: Object.fromEntries(Object.entries(current.projectOf).filter(([, project]) => project !== id)),
    projectView: current.projectView === id ? null : current.projectView }));
}

export function assignProject(conversationId: string, projectId: string | null) {
  setState((current) => {
    const { [conversationId]: _previous, ...rest } = current.projectOf;
    return { ...current, projectOf: projectId ? { ...rest, [conversationId]: projectId } : rest };
  });
}

export function openProject(projectId: string | null) {
  setState((current) => ({ ...current, projectView: projectId, activeId: projectId && current.activeId && current.projectOf[current.activeId] !== projectId ? null : current.activeId }));
}

export function projectFor(conversationId: string | null | undefined, current = state): Project | null {
  const id = conversationId ? current.projectOf[conversationId] : undefined;
  return id ? current.projects.find((project) => project.id === id) ?? null : null;
}

/**
 * Contesto del progetto per il modello: istruzioni, poi i file, entro un budget di caratteri.
 * I file oltre il budget vengono elencati per nome, così il modello sa che esistono.
 */
export function projectContext(project: Project, budget: number): string {
  const head = `Contesto del progetto «${project.name}». Seguilo in tutta la conversazione.`;
  const instructions = project.instructions.trim() ? `\n\nIstruzioni del progetto:\n${project.instructions.trim()}` : '';
  let body = `${head}${instructions}`.slice(0, budget);
  const omitted: string[] = [];
  for (const file of project.files) {
    const block = `\n\n### File: ${file.name}\n${file.text.trim()}`;
    const room = budget - body.length - 200;
    if (room <= 400) { omitted.push(file.name); continue; }
    body += block.length <= room ? block : `${block.slice(0, room)}\n[…file troncato]`;
  }
  if (omitted.length) body += `\n\nAltri file del progetto non inclusi per spazio: ${omitted.join(', ')}.`;
  return body.slice(0, budget);
}

// #endregion

export function clearAll() {
  void imageStore().then((module) => module.clearImages()).catch(() => null);
  setState((current) => ({ ...DEFAULT_STATE, preferences: current.preferences, mode: current.mode, effort: current.effort, workspace: current.workspace }));
}

/** Gruppi della cronologia come nelle app di chat moderne: fissate, oggi, ieri, 7 e 30 giorni, prima. */
export function groupConversations(items: Conversation[], pinned: string[], now = Date.now()) {
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const today = day.getTime();
  const groups: Array<{ label: string; items: Conversation[] }> = [
    { label: 'Fissate', items: [] }, { label: 'Oggi', items: [] }, { label: 'Ieri', items: [] },
    { label: 'Ultimi 7 giorni', items: [] }, { label: 'Ultimi 30 giorni', items: [] }, { label: 'Meno recenti', items: [] }
  ];
  for (const item of items) {
    const at = item.updatedAt;
    const index = pinned.includes(item.id) ? 0 : at >= today ? 1 : at >= today - 86_400_000 ? 2 : at >= today - 6 * 86_400_000 ? 3 : at >= today - 29 * 86_400_000 ? 4 : 5;
    groups[index].items.push(item);
  }
  return groups.filter((group) => group.items.length);
}
