/**
 * @module web/board-model
 * @description Lavagna infinita, parte pura: nodi (note, chat, file, immagini), collegamenti, zoom e testo per l'AI.
 * Tutto resta in questo browser: qui i riferimenti alle chat e i testi, in IndexedDB le immagini.
 */

// #region Modello

export type BoardKind = 'note' | 'chat' | 'file' | 'image';
/** `ref`: id della chat o dell'immagine. `own`: immagine caricata qui, da cancellare insieme al nodo. */
export interface BoardNode { id: string; kind: BoardKind; x: number; y: number; title?: string; text?: string; ref?: string; own?: boolean }
export interface BoardLink { from: string; to: string }
export interface BoardView { x: number; y: number; zoom: number }
export interface BoardState { nodes: BoardNode[]; links: BoardLink[]; view: BoardView }

export const BOARD_KEY = 'nxs.board.v1';
export const BOARD_LIMITS = { nodes: 150, links: 400, note: 4_000, file: 20_000, title: 120, context: 60_000 };
/** Dimensioni fisse: la geometria dei collegamenti non deve misurare la pagina. */
export const NODE_SIZE: Record<BoardKind, { w: number; h: number }> = {
  note: { w: 260, h: 172 }, chat: { w: 280, h: 148 }, file: { w: 280, h: 148 }, image: { w: 260, h: 260 }
};
export const ZOOM = { min: 0.25, max: 2 };
export const EMPTY_BOARD: BoardState = { nodes: [], links: [], view: { x: 0, y: 0, zoom: 1 } };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const coordinate = (value: unknown) => clamp(Math.round(Number(value) || 0), -100_000, 100_000);

/** Archivio locale: accetta solo ciò che riconosce, così un file rotto non blocca mai la pagina. */
export function sanitizeBoard(value: unknown): BoardState {
  const raw = value as Partial<BoardState> | null;
  if (!raw || !Array.isArray(raw.nodes)) return EMPTY_BOARD;
  const seen = new Set<string>();
  const nodes = raw.nodes.flatMap((item): BoardNode[] => {
    if (!item || typeof item.id !== 'string' || seen.has(item.id) || !(item.kind in NODE_SIZE)) return [];
    if ((item.kind === 'chat' || item.kind === 'image') && typeof item.ref !== 'string') return [];
    seen.add(item.id);
    return [{ id: item.id, kind: item.kind, x: coordinate(item.x), y: coordinate(item.y),
      ...(typeof item.title === 'string' ? { title: item.title.slice(0, BOARD_LIMITS.title) } : {}),
      ...(typeof item.text === 'string' ? { text: item.text.slice(0, item.kind === 'file' ? BOARD_LIMITS.file : BOARD_LIMITS.note) } : {}),
      ...(typeof item.ref === 'string' ? { ref: item.ref } : {}), ...(item.own === true ? { own: true } : {}) }];
  }).slice(0, BOARD_LIMITS.nodes);
  const known = new Set(nodes.map((node) => node.id));
  const links = (Array.isArray(raw.links) ? raw.links : []).reduce<BoardLink[]>((list, link) =>
    link && known.has(link.from) && known.has(link.to) ? connect(list, link.from, link.to) : list, []);
  const view = raw.view ?? EMPTY_BOARD.view;
  return { nodes, links, view: { x: Number(view.x) || 0, y: Number(view.y) || 0, zoom: clamp(Number(view.zoom) || 1, ZOOM.min, ZOOM.max) } };
}

/** Aggiunge un collegamento senza doppioni (in nessun verso) né anelli su se stessi. */
export function connect(links: BoardLink[], from: string, to: string): BoardLink[] {
  if (from === to || links.length >= BOARD_LIMITS.links) return links;
  if (links.some((link) => (link.from === from && link.to === to) || (link.from === to && link.to === from))) return links;
  return [...links, { from, to }];
}

export function removeNode(state: BoardState, id: string): BoardState {
  return { ...state, nodes: state.nodes.filter((node) => node.id !== id), links: state.links.filter((link) => link.from !== id && link.to !== id) };
}

// #endregion
// #region Geometria

/** Zoom attorno a un punto dello schermo: ciò che sta sotto il dito resta sotto il dito. */
export function zoomAt(view: BoardView, factor: number, px: number, py: number): BoardView {
  const zoom = clamp(view.zoom * factor, ZOOM.min, ZOOM.max);
  const ratio = zoom / view.zoom;
  return { zoom, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
}

/** Vista che contiene tutti i nodi, con un margine; mai oltre la dimensione reale. */
export function fitView(nodes: BoardNode[], width: number, height: number, margin = 56): BoardView {
  if (!nodes.length || !width || !height) return { x: width / 2, y: height / 2, zoom: 1 };
  const left = Math.min(...nodes.map((node) => node.x)), top = Math.min(...nodes.map((node) => node.y));
  const right = Math.max(...nodes.map((node) => node.x + NODE_SIZE[node.kind].w)), bottom = Math.max(...nodes.map((node) => node.y + NODE_SIZE[node.kind].h));
  const zoom = clamp(Math.min((width - margin * 2) / (right - left), (height - margin * 2) / (bottom - top)), ZOOM.min, 1);
  return { zoom, x: (width - (right - left) * zoom) / 2 - left * zoom, y: (height - (bottom - top) * zoom) / 2 - top * zoom };
}

/** Posto libero vicino al punto voluto: un nodo nuovo non copre mai quelli già posati. */
export function freeSpot(nodes: BoardNode[], kind: BoardKind, x: number, y: number): { x: number; y: number } {
  const size = NODE_SIZE[kind];
  const free = (cx: number, cy: number) => nodes.every((node) => cx + size.w + 20 <= node.x || node.x + NODE_SIZE[node.kind].w + 20 <= cx || cy + size.h + 20 <= node.y || node.y + NODE_SIZE[node.kind].h + 20 <= cy);
  for (let ring = 0; ring < 14; ring += 1) {
    for (const [dx, dy] of [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const cx = Math.round(x + dx * ring * 150), cy = Math.round(y + dy * ring * 110);
      if (free(cx, cy)) return { x: cx, y: cy };
    }
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/** Curva tra due nodi, dai lati che si guardano, con il punto di mezzo per il pulsante «scollega». */
export function linkPath(a: BoardNode, b: BoardNode) {
  const sa = NODE_SIZE[a.kind], sb = NODE_SIZE[b.kind];
  const ca = { x: a.x + sa.w / 2, y: a.y + sa.h / 2 }, cb = { x: b.x + sb.w / 2, y: b.y + sb.h / 2 };
  const horizontal = Math.abs(cb.x - ca.x) / (sa.w + sb.w) >= Math.abs(cb.y - ca.y) / (sa.h + sb.h);
  const sign = (horizontal ? cb.x - ca.x : cb.y - ca.y) >= 0 ? 1 : -1;
  const start = horizontal ? { x: ca.x + sign * sa.w / 2, y: ca.y } : { x: ca.x, y: ca.y + sign * sa.h / 2 };
  const end = horizontal ? { x: cb.x - sign * sb.w / 2, y: cb.y } : { x: cb.x, y: cb.y - sign * sb.h / 2 };
  const pull = Math.max(28, Math.abs(horizontal ? end.x - start.x : end.y - start.y) / 2) * sign;
  const c1 = horizontal ? `${start.x + pull} ${start.y}` : `${start.x} ${start.y + pull}`;
  const c2 = horizontal ? `${end.x - pull} ${end.y}` : `${end.x} ${end.y - pull}`;
  return { d: `M${start.x} ${start.y}C${c1} ${c2} ${end.x} ${end.y}`, mid: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 } };
}

// #endregion
// #region Testo per l'AI

/** Il nodo scelto e tutto ciò che gli è collegato, anche indirettamente; senza scelta, l'intera lavagna. */
export function linkedNodes(state: BoardState, from: string | null): BoardNode[] {
  if (!from) return state.nodes;
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const id = queue.shift()!;
    for (const link of state.links) {
      const other = link.from === id ? link.to : link.to === id ? link.from : null;
      if (other && !seen.has(other)) { seen.add(other); queue.push(other); }
    }
  }
  return state.nodes.filter((node) => seen.has(node.id));
}

export interface ChatText { title: string; messages: Array<{ role: 'user' | 'assistant'; content: string }> }

/** Documento unico con il contenuto dei nodi e i loro collegamenti, entro il limite; dalle chat restano gli ultimi messaggi. */
export function boardDocument(nodes: BoardNode[], links: BoardLink[], chatOf: (id: string) => ChatText | null): string {
  const share = Math.max(600, Math.floor(BOARD_LIMITS.context / Math.max(1, nodes.length)));
  const names = new Map<string, string>();
  const parts = nodes.map((node, index) => {
    const chat = node.kind === 'chat' ? chatOf(node.ref!) : null;
    const name = `${index + 1}. ${(node.kind === 'chat' ? chat?.title : node.title) || (node.kind === 'note' ? 'Nota' : node.kind === 'image' ? 'Immagine' : 'Senza titolo')}`;
    names.set(node.id, name);
    const body = chat ? chat.messages.map((message) => `${message.role === 'user' ? 'Domanda' : 'Risposta'}: ${message.content}`).join('\n\n').slice(-share)
      : node.kind === 'chat' ? '(chat non più presente su questo dispositivo)' : node.kind === 'image' ? '(immagine: qui c’è solo la descrizione nel titolo)' : (node.text || '').slice(0, share);
    return `## ${name}\n\n${body.trim() || '(vuota)'}`;
  });
  const edges = links.filter((link) => names.has(link.from) && names.has(link.to)).map((link) => `- ${names.get(link.from)} ↔ ${names.get(link.to)}`);
  return `# Lavagna\n\n${parts.join('\n\n')}${edges.length ? `\n\n## Collegamenti\n\n${edges.join('\n')}` : ''}\n`;
}

// #endregion