/**
 * @module web/Board
 * @description Lavagna infinita: note, chat, file e immagini come nodi collegati, su un piano da spostare e ingrandire
 * con mouse, tocco o tastiera. Durante i gesti si muove solo il piano (nessun disegno di React): resta fluida anche piena.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { BOARD_KEY, BOARD_LIMITS, NODE_SIZE, boardDocument, connect, fitView, freeSpot, linkPath, linkedNodes, removeNode, sanitizeBoard, zoomAt, type BoardKind, type BoardNode, type BoardState, type BoardView } from './board-model';
import { Icon, type IconName } from './Icon';
import { AnimatePresence, m } from 'framer-motion';
import { leave } from './leave';
import { MENU } from './motion';
import { deleteImages, imageUrl, saveImage } from './imagine';
import { shownImageId, uid, useStore, type Conversation } from './store';
import './board.css';

// #region Archivio e aiuti

const KIND_ICON: Record<BoardKind, IconName> = { note: 'pen', chat: 'chat', file: 'file', image: 'image' };
const KIND_NAME: Record<BoardKind, string> = { note: 'Nota', chat: 'Chat', file: 'File', image: 'Immagine' };
const TEXT_FILE = /^(text\/|application\/(json|xml|javascript|x-sh|x-yaml))/;
const TEXT_NAME = /\.(txt|md|csv|json|xml|ya?ml|js|ts|tsx|jsx|css|html?|py|java|c|cpp|h|cs|go|rs|rb|php|sh|ps1|sql|log|ini|toml)$/i;
const MAX_IMAGE = 32 * 1024 * 1024;

function loadBoard(): BoardState {
  try { return sanitizeBoard(JSON.parse(window.localStorage.getItem(BOARD_KEY) || 'null')); } catch { return sanitizeBoard(null); }
}

/** false se lo spazio del browser è finito: lo si dice, invece di perdere il lavoro in silenzio. */
function saveBoard(state: BoardState): boolean {
  try { window.localStorage.setItem(BOARD_KEY, JSON.stringify(state)); return true; } catch { return false; }
}

// #endregion
// #region Nodo

interface NodeProps {
  node: BoardNode; chat: Conversation | null; selected: boolean; target: boolean; linking: boolean;
  onSelect: (id: string) => void; onRemove: (id: string) => void; onText: (id: string, text: string) => void; onOpen: (node: BoardNode) => void;
  onGrab: (event: ReactPointerEvent<HTMLElement>, node: BoardNode) => void; onPort: (event: ReactPointerEvent<HTMLElement>, node: BoardNode) => void;
  onLink: (id: string) => void; onKey: (event: ReactKeyboardEvent<HTMLElement>, node: BoardNode) => void;
}

const BoardImage = memo(function BoardImage({ id, alt }: { id: string; alt: string }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => { let live = true; void imageUrl(id).catch(() => null).then((value) => { if (live) setUrl(value); }); return () => { live = false; }; }, [id]);
  if (url === undefined) return <span className="board-image" aria-hidden="true" />;
  return url ? <img className="board-image" src={url} alt={alt} draggable={false} decoding="async" /> : <p className="board-empty-text">Immagine non più presente su questo dispositivo.</p>;
});

const NodeCard = memo(function NodeCard({ node, chat, selected, target, linking, onSelect, onRemove, onText, onOpen, onGrab, onPort, onLink, onKey }: NodeProps) {
  const title = (node.kind === 'chat' ? chat?.title : node.title) || KIND_NAME[node.kind];
  const last = chat?.messages.at(-1)?.content.replace(/[#*`>_]/g, '').trim();
  const size = NODE_SIZE[node.kind];
  return (
    <article className="board-node" data-node={node.id} data-kind={node.kind} data-selected={selected} data-target={target} tabIndex={0} aria-label={`${KIND_NAME[node.kind]}: ${title}`}
      style={{ width: size.w, height: size.h, transform: `translate(${node.x}px, ${node.y}px)` }}
      onFocus={() => onSelect(node.id)} onKeyDown={(event) => onKey(event, node)} onPointerDown={(event) => onGrab(event, node)} onDoubleClick={(event) => { event.stopPropagation(); onOpen(node); }}>
      <header>
        <Icon name={KIND_ICON[node.kind]} size={16} /><strong>{title}</strong>
        {node.kind === 'chat' && chat && <button type="button" className="icon-button small" aria-label={`Apri la chat ${title}`} onClick={() => onOpen(node)}><Icon name="maximize" size={16} /></button>}
        <button type="button" className="icon-button small" aria-label={`Togli ${title} dalla lavagna`} onClick={() => onRemove(node.id)}><Icon name="close" size={16} /></button>
      </header>
      {node.kind === 'note' ? <textarea value={node.text ?? ''} maxLength={BOARD_LIMITS.note} placeholder="Scrivi un’idea…" aria-label="Testo della nota" onChange={(event) => onText(node.id, event.target.value)} />
        : node.kind === 'image' ? <BoardImage id={node.ref!} alt={title} />
          : node.kind === 'chat' ? <p>{chat ? last || 'Chat senza messaggi.' : 'Chat non più presente su questo dispositivo.'}</p>
            : <pre>{node.text?.slice(0, 400)}</pre>}
      <button type="button" className="board-port" aria-label={linking ? 'Collega qui' : `Collega ${title} a un altro nodo`} aria-pressed={linking && selected}
        onPointerDown={(event) => onPort(event, node)} onClick={() => onLink(node.id)}><Icon name="plus" size={14} /></button>
    </article>
  );
});

// #endregion
// #region Lavagna

export function Board({ onClose, onOpenChat, onAsk, notify }: {
  onClose: () => void; onOpenChat: (id: string) => void; onAsk: ((document: string) => void) | null; notify: (message: string) => void;
}) {
  const conversations = useStore((state) => state.conversations);
  const [board, setBoard] = useState<BoardState>(loadBoard);
  const [selected, setSelected] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [menu, setMenu] = useState<'add' | 'chat' | 'image' | null>(null);
  const [zoom, setZoom] = useState(board.view.zoom);
  const stage = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const wire = useRef<SVGPathElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const view = useRef<BoardView>(board.view);
  const latest = useRef(board); latest.current = board;
  const history = useRef<BoardState[]>([]);
  const chats = useMemo(() => new Map(conversations.map((item) => [item.id, item])), [conversations]);
  const nodes = useMemo(() => new Map(board.nodes.map((node) => [node.id, node])), [board.nodes]);

  /** Il piano si muove da qui, fuori da React: un gesto non ridisegna i nodi. */
  const paint = useCallback(() => {
    const { x, y, zoom: scale } = view.current;
    if (world.current) world.current.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    if (stage.current) {
      // Rimpicciolendo, i pulsanti sui nodi restano toccabili (ingranditi al contrario) o passano nella barra.
      stage.current.style.setProperty('--unzoom', String(Math.min(3, Math.max(1, 1 / scale))));
      stage.current.dataset.far = String(scale < 0.95);
      const cell = 28 * (scale < 0.5 ? scale * 2 : scale);
      stage.current.style.backgroundSize = `${cell}px ${cell}px`;
      stage.current.style.backgroundPosition = `${x}px ${y}px`;
    }
  }, []);
  const moveView = useCallback((next: BoardView) => { view.current = next; paint(); setZoom(next.zoom); scheduleSave(); }, [paint]);
  const timer = useRef(0);
  const warned = useRef(false);
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    if (saveBoard({ ...latest.current, view: view.current })) { warned.current = false; return; }
    if (!warned.current) notify('Spazio del browser pieno: togli qualche file dalla lavagna.');
    warned.current = true;
  }, [notify]);
  const flushRef = useRef(flush); flushRef.current = flush;
  function scheduleSave() { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => flushRef.current(), 350); }

  const change = useCallback((update: (state: BoardState) => BoardState, { undo = true } = {}) => {
    const before = latest.current;
    const next = update(before);
    if (next === before) return;
    if (undo) history.current = [...history.current.slice(-29), before];
    latest.current = next;
    setBoard(next);
    scheduleSave();
  }, []);

  useLayoutEffect(paint, [paint]);
  useEffect(() => {
    // Prima apertura sul centro: con la vista salvata si riparte da dov'eri.
    if (stage.current && !latest.current.nodes.length) moveView({ x: stage.current.clientWidth / 2, y: stage.current.clientHeight / 2, zoom: 1 });
    const save = () => flushRef.current();
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      flushRef.current();
      // Solo qui, quando «Annulla» non serve più, le immagini caricate e poi tolte vengono cancellate davvero.
      const kept = new Set(latest.current.nodes.map((node) => node.ref));
      const gone = history.current.flatMap((state) => state.nodes).filter((node) => node.own && node.ref && !kept.has(node.ref)).map((node) => node.ref!);
      if (gone.length) void deleteImages([...new Set(gone)]).catch(() => null);
    };
  }, [moveView]);

  const toWorld = (clientX: number, clientY: number) => {
    const box = stage.current!.getBoundingClientRect();
    return { x: (clientX - box.left - view.current.x) / view.current.zoom, y: (clientY - box.top - view.current.y) / view.current.zoom };
  };
  const center = () => { const box = stage.current!.getBoundingClientRect(); return toWorld(box.left + box.width / 2, box.top + box.height / 2); };

  const add = useCallback((kind: BoardKind, data: Partial<BoardNode>, at?: { x: number; y: number }) => {
    if (latest.current.nodes.length >= BOARD_LIMITS.nodes) { notify(`La lavagna arriva a ${BOARD_LIMITS.nodes} nodi: togline qualcuno per aggiungerne altri.`); return; }
    const point = at ?? center();
    const id = uid();
    const spot = freeSpot(latest.current.nodes, kind, point.x - NODE_SIZE[kind].w / 2, point.y - NODE_SIZE[kind].h / 2);
    change((state) => ({ ...state, nodes: [...state.nodes, { ...data, id, kind, ...spot }] }));
    setMenu(null);
    window.requestAnimationFrame(() => {
      const element = world.current?.querySelector<HTMLElement>(`[data-node="${id}"]`);
      (kind === 'note' ? element?.querySelector('textarea') : element)?.focus({ preventScroll: true });
    });
  }, [change, notify]);

  const addFiles = useCallback(async (list: File[], at?: { x: number; y: number }) => {
    let refused = 0;
    for (const file of list.slice(0, 20)) {
      const title = file.name.slice(0, BOARD_LIMITS.title);
      if (/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) && file.size <= MAX_IMAGE) {
        const ref = uid();
        try { await saveImage(ref, file); add('image', { ref, own: true, title }, at); } catch { refused += 1; }
      } else if ((TEXT_FILE.test(file.type) || TEXT_NAME.test(file.name)) && file.size <= 4 * 1024 * 1024) {
        add('file', { title, text: (await file.text()).slice(0, BOARD_LIMITS.file) }, at);
      } else refused += 1;
    }
    if (refused) notify(refused === 1 ? 'Un file non è stato aggiunto: servono testo, codice o immagini fino a 32 MB.' : `${refused} file non aggiunti: servono testo, codice o immagini fino a 32 MB.`);
  }, [add, notify]);

  const remove = useCallback((id: string) => void leave([stage.current?.querySelector(`[data-node="${CSS.escape(id)}"]`)], () => {
    change((state) => removeNode(state, id)); setSelected(null); setLinking((value) => value === id ? null : value); stage.current?.focus({ preventScroll: true });
  }, 'shrink'), [change]);
  const undo = useCallback(() => { const before = history.current.pop(); if (!before) return; latest.current = before; setBoard(before); scheduleSave(); }, []);
  const typing = useRef('');
  /** Una sola voce di «Annulla» per ogni sessione di scrittura nella stessa nota, non una per lettera. */
  const setText = useCallback((id: string, text: string) => { change((state) => ({ ...state, nodes: state.nodes.map((node) => node.id === id ? { ...node, text } : node) }), { undo: typing.current !== id }); typing.current = id; }, [change]);
  const open = useCallback((node: BoardNode) => { if (node.kind === 'chat' && node.ref) onOpenChat(node.ref); }, [onOpenChat]);
  const link = useCallback((id: string) => {
    setLinking((from) => {
      if (!from) return id;
      if (from !== id) change((state) => ({ ...state, links: connect(state.links, from, id) }));
      return null;
    });
  }, [change]);

  // #region Gesti

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const onStageDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('.board-node, .board-cut')) return;
    if (event.button > 1) return;
    setMenu(null); setSelected(null); setLinking(null); typing.current = '';
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.panning = 'true';
  };
  const onStageMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const held = pointers.current;
    const before = held.get(event.pointerId);
    if (!before) return;
    const box = event.currentTarget.getBoundingClientRect();
    const others = [...held].filter(([id]) => id !== event.pointerId).map(([, point]) => point);
    if (others.length) {
      // Due dita: zoom attorno al punto di mezzo e spostamento insieme.
      const other = others[0];
      const spread = (point: { x: number; y: number }) => Math.max(20, Math.hypot(point.x - other.x, point.y - other.y));
      const mid = { x: (event.clientX + other.x) / 2 - box.left, y: (event.clientY + other.y) / 2 - box.top };
      const next = zoomAt(view.current, spread({ x: event.clientX, y: event.clientY }) / spread(before), mid.x, mid.y);
      view.current = { ...next, x: next.x + (event.clientX - before.x) / 2, y: next.y + (event.clientY - before.y) / 2 };
    } else view.current = { ...view.current, x: view.current.x + event.clientX - before.x, y: view.current.y + event.clientY - before.y };
    held.set(event.pointerId, { x: event.clientX, y: event.clientY });
    paint();
  };
  const onStageUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    if (!pointers.current.size) delete event.currentTarget.dataset.panning;
    moveView(view.current);
  };

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    // Ascoltatore nativo: serve impedire lo zoom della pagina, e React registra la rotella come passiva.
    const onWheel = (event: WheelEvent) => {
      const area = (event.target as HTMLElement).closest('textarea');
      if (!event.ctrlKey && area && area === document.activeElement && area.scrollHeight > area.clientHeight) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      const step = event.deltaMode === 1 ? 16 : 1;
      if (event.ctrlKey || event.metaKey) moveView(zoomAt(view.current, Math.exp(-event.deltaY * step * 0.0022), event.clientX - box.left, event.clientY - box.top));
      else moveView({ ...view.current, x: view.current.x - (event.shiftKey ? event.deltaY : event.deltaX) * step, y: view.current.y - (event.shiftKey ? 0 : event.deltaY) * step });
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [moveView]);

  /** Trascinamento di un nodo: si muove il suo elemento, i collegamenti seguono, lo stato si aggiorna una volta al rilascio. */
  const grab = useCallback((event: ReactPointerEvent<HTMLElement>, node: BoardNode) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, textarea')) return;
    const element = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    const moved = { ...node };
    const wires = latest.current.links.flatMap((item) => item.from === node.id || item.to === node.id
      ? [{ element: world.current?.querySelector<SVGPathElement>(`[data-link="${item.from}-${item.to}"]`), other: latest.current.nodes.find((entry) => entry.id === (item.from === node.id ? item.to : item.from))!, out: item.from === node.id }] : []);
    let dragging = false;
    element.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const dx = next.clientX - start.x, dy = next.clientY - start.y;
      if (!dragging && Math.hypot(dx, dy) < 4) return;
      if (!dragging) { dragging = true; element.dataset.dragging = 'true'; }
      moved.x = Math.round(node.x + dx / view.current.zoom); moved.y = Math.round(node.y + dy / view.current.zoom);
      element.style.transform = `translate(${moved.x}px, ${moved.y}px)`;
      for (const item of wires) item.element?.setAttribute('d', (item.out ? linkPath(moved, item.other) : linkPath(item.other, moved)).d);
    };
    const end = () => {
      element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', end); element.removeEventListener('pointercancel', end);
      delete element.dataset.dragging;
      if (dragging) change((state) => ({ ...state, nodes: state.nodes.map((item) => item.id === node.id ? { ...item, x: moved.x, y: moved.y } : item) }));
    };
    element.addEventListener('pointermove', move); element.addEventListener('pointerup', end); element.addEventListener('pointercancel', end);
  }, [change]);

  /** Dal «+» si trascina un filo fino a un altro nodo; un tocco semplice sceglie prima questo e poi l'altro. */
  const port = useCallback((event: ReactPointerEvent<HTMLElement>, node: BoardNode) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const element = event.currentTarget;
    const start = { x: event.clientX, y: event.clientY };
    let over: string | null = null;
    let dragging = false;
    element.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      if (!dragging && Math.hypot(next.clientX - start.x, next.clientY - start.y) < 6) return;
      dragging = true;
      const point = toWorld(next.clientX, next.clientY);
      const size = NODE_SIZE[node.kind];
      wire.current?.setAttribute('d', `M${node.x + size.w} ${node.y + size.h / 2}L${point.x} ${point.y}`);
      const found = document.elementFromPoint(next.clientX, next.clientY)?.closest<HTMLElement>('.board-node')?.dataset.node ?? null;
      const candidate = found === node.id ? null : found;
      if (candidate !== over) { over = candidate; setTarget(candidate); }
    };
    const end = () => {
      element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', end); element.removeEventListener('pointercancel', end);
      wire.current?.setAttribute('d', '');
      setTarget(null);
      if (!dragging) return;
      // Il clic che segue il trascinamento non deve aprire anche il collegamento a tocchi.
      element.addEventListener('click', (click) => { click.stopImmediatePropagation(); click.preventDefault(); }, { capture: true, once: true });
      window.setTimeout(() => setLinking(null), 0);
      if (over) { const to = over; change((state) => ({ ...state, links: connect(state.links, node.id, to) })); }
    };
    element.addEventListener('pointermove', move); element.addEventListener('pointerup', end); element.addEventListener('pointercancel', end);
  }, [change]);

  const select = useCallback((id: string) => { setSelected(id); if (typing.current !== id) typing.current = ''; }, []);
  const onNodeKey = useCallback((event: ReactKeyboardEvent<HTMLElement>, node: BoardNode) => {
    if (event.target !== event.currentTarget) { if (event.key === 'Escape') { event.stopPropagation(); event.currentTarget.focus(); } return; }
    const step = event.shiftKey ? 80 : 16;
    const shift = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (shift) { event.preventDefault(); change((state) => ({ ...state, nodes: state.nodes.map((item) => item.id === node.id ? { ...item, x: item.x + shift[0], y: item.y + shift[1] } : item) })); return; }
    if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); remove(node.id); return; }
    if (event.key.toLowerCase() === 'c' && !event.ctrlKey && !event.metaKey) { event.preventDefault(); link(node.id); return; }
    if (event.key === 'Enter') { event.preventDefault(); if (node.kind === 'note') event.currentTarget.querySelector('textarea')?.focus(); else open(node); }
  }, [change, link, open, remove]);

  // #endregion

  const zoomBy = (factor: number) => { const box = stage.current!; moveView(zoomAt(view.current, factor, box.clientWidth / 2, box.clientHeight / 2)); };
  const fit = () => { const box = stage.current!; moveView(fitView(latest.current.nodes, box.clientWidth, box.clientHeight - 76)); };
  const ask = () => {
    const chosen = linkedNodes(latest.current, selected);
    if (!chosen.length || !onAsk) return;
    onAsk(boardDocument(chosen, latest.current.links, (id) => { const chat = chats.get(id); return chat ? { title: chat.title, messages: chat.messages } : null; }));
  };
  const placed = new Set(board.nodes.map((node) => node.ref));
  const freeChats = conversations.filter((item) => item.messages.length > 0 && !placed.has(item.id)).slice(0, 40);
  const pictures = useMemo(() => menu !== 'image' ? [] : conversations.flatMap((item) => item.messages.flatMap((message) => message.image?.status === 'done' ? [message.image] : [])).slice(0, 24), [conversations, menu]);
  const scope = selected ? linkedNodes(board, selected).length : board.nodes.length;

  return (
    <section className="board" aria-label="Lavagna"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !(event.target as HTMLElement).closest('textarea')) { event.preventDefault(); undo(); }
        else if (event.key === 'Escape') { event.stopPropagation(); if (menu) setMenu(null); else if (linking) setLinking(null); else if (selected) { setSelected(null); stage.current?.focus(); } else onClose(); }
      }}
      onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); } }}
      onDrop={(event) => { event.preventDefault(); event.stopPropagation(); void addFiles([...event.dataTransfer.files], toWorld(event.clientX, event.clientY)); }}>
      <div className="board-stage" ref={stage} tabIndex={-1} data-linking={Boolean(linking)} onPointerDown={onStageDown} onPointerMove={onStageMove} onPointerUp={onStageUp} onPointerCancel={onStageUp}
        onDoubleClick={(event) => { if (!(event.target as HTMLElement).closest('.board-node, .board-cut')) add('note', { text: '' }, toWorld(event.clientX, event.clientY)); }}>
        <div className="board-world" ref={world}>
          <svg className="board-links" aria-hidden="true">
            {board.links.map((item) => { const a = nodes.get(item.from), b = nodes.get(item.to); return a && b ? <path key={`${item.from}-${item.to}`} data-link={`${item.from}-${item.to}`} data-active={selected === item.from || selected === item.to} d={linkPath(a, b).d} /> : null; })}
            <path ref={wire} className="board-wire" />
          </svg>
          {board.nodes.map((node) => <NodeCard key={node.id} node={node} chat={node.kind === 'chat' ? chats.get(node.ref!) ?? null : null} selected={selected === node.id} target={target === node.id} linking={Boolean(linking)}
            onSelect={select} onRemove={remove} onText={setText} onOpen={open} onGrab={grab} onPort={port} onLink={link} onKey={onNodeKey} />)}
          {selected && board.links.filter((item) => item.from === selected || item.to === selected).map((item) => {
            const a = nodes.get(item.from), b = nodes.get(item.to);
            if (!a || !b) return null;
            const { mid } = linkPath(a, b);
            return <button key={`${item.from}-${item.to}`} type="button" className="board-cut" style={{ transform: `translate(${mid.x - 16}px, ${mid.y - 16}px) scale(var(--unzoom, 1))` }} aria-label="Togli questo collegamento"
              onClick={() => change((state) => ({ ...state, links: state.links.filter((entry) => !(entry.from === item.from && entry.to === item.to)) }))}><Icon name="close" size={14} /></button>;
          })}
        </div>
      </div>

      {board.nodes.length === 0 && (
        <div className="board-hint">
          <h2>Metti insieme le tue idee</h2>
          <p>Note, chat, file e immagini su un piano senza bordi. Collegali{onAsk ? ', poi chiedi a NexusNXS di ragionare su tutto insieme' : ' e tieni il filo'}.</p>
          <p className="muted">Doppio clic per una nota. Trascina qui i file.</p>
        </div>
      )}
      {linking && <p className="board-tip glass" role="status">Tocca il + del nodo da collegare. Esc per annullare.</p>}

      <AnimatePresence>{menu && (
        <m.div key="menu" {...MENU} className="board-menu glass" role="menu" aria-label={menu === 'add' ? 'Aggiungi alla lavagna' : menu === 'chat' ? 'Scegli una chat' : 'Scegli un’immagine'}>
          {menu === 'add' && <>
            <button type="button" role="menuitem" autoFocus onClick={() => add('note', { text: '' })}><Icon name="pen" />Nota</button>
            <button type="button" role="menuitem" onClick={() => setMenu('chat')}><Icon name="chat" />Chat</button>
            <button type="button" role="menuitem" onClick={() => setMenu('image')}><Icon name="image" />Immagine creata</button>
            <button type="button" role="menuitem" onClick={() => { files.current?.click(); setMenu(null); }}><Icon name="upload" />File o foto</button>
          </>}
          {menu === 'chat' && (freeChats.length ? freeChats.map((item, index) => <button key={item.id} type="button" role="menuitem" autoFocus={index === 0} onClick={() => add('chat', { ref: item.id })}><Icon name="chat" /><span>{item.title}</span></button>)
            : <p className="muted">Nessun’altra chat da aggiungere.</p>)}
          {menu === 'image' && (pictures.length ? <div className="board-pictures">{pictures.map((image) => <button key={image.id} type="button" role="menuitem" aria-label={image.prompt} onClick={() => add('image', { ref: shownImageId(image), title: (image.refined || image.prompt).slice(0, BOARD_LIMITS.title) })}><BoardImage id={shownImageId(image)} alt="" /></button>)}</div>
            : <p className="muted">Nessuna immagine creata su questo dispositivo.</p>)}
        </m.div>
      )}</AnimatePresence>

      <div className="board-bar glass" role="toolbar" aria-label="Strumenti della lavagna">
        <button type="button" className="board-add" aria-label="Aggiungi" aria-haspopup="menu" aria-expanded={Boolean(menu)} onClick={() => setMenu(menu ? null : 'add')}><Icon name="plus" /><span>Aggiungi</span></button>
        {selected && <button type="button" className="icon-button" aria-label="Togli il nodo scelto (Canc)" onClick={() => remove(selected)}><Icon name="trash" /></button>}
        <button type="button" className="icon-button" aria-label="Annulla l’ultima modifica (Ctrl+Z)" disabled={!history.current.length} onClick={undo}><Icon name="undo" /></button>
        <span className="board-zoom">
          <button type="button" className="icon-button" aria-label="Riduci" onClick={() => zoomBy(1 / 1.25)}><Icon name="minus" /></button>
          <button type="button" className="board-percent" aria-label={`Zoom ${Math.round(zoom * 100)}%, torna al 100%`} onClick={() => zoomBy(1 / view.current.zoom)}>{Math.round(zoom * 100)}%</button>
          <button type="button" className="icon-button" aria-label="Ingrandisci" onClick={() => zoomBy(1.25)}><Icon name="plus" /></button>
        </span>
        <button type="button" className="icon-button" aria-label="Inquadra tutto" disabled={!board.nodes.length} onClick={fit}><Icon name="focus" /></button>
        {onAsk && <button type="button" className="board-ask" aria-label={selected ? `Chiedi all’AI su ${scope === 1 ? 'questo nodo' : `questi ${scope} nodi`}` : 'Chiedi all’AI su tutto'} disabled={!scope} onClick={ask} title={selected ? 'Porta in una nuova chat questo nodo e quelli collegati' : 'Porta tutta la lavagna in una nuova chat'}><Icon name="sparkles" /><span>{selected ? `Chiedi su ${scope === 1 ? 'questo' : `questi ${scope}`}` : 'Chiedi su tutto'}</span></button>}
      </div>
      <input ref={files} type="file" multiple hidden onChange={(event) => { void addFiles([...(event.target.files ?? [])]); event.target.value = ''; }} />
    </section>
  );
}

// #endregion