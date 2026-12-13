/**
 * @module web/Sidebar
 * @description Barra laterale minimal come in Claude: selettore Chat/Codice in alto e pannello in fondo (Progetti,
 * Cerca, Impostazioni, profilo). La linea divisoria del pannello compare solo al passaggio e si trascina: in giù
 * le voci si raccolgono in una riga di icone accanto al profilo, in su tornano icone e scritte. Il passaggio tra le
 * due forme è un FLIP (ogni icona scivola dalla vecchia alla nuova posizione), mai un salto.
 */
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { Icon, type IconName } from './Icon';
import type { Workspace } from './store';

// #region Selettore Chat / Codice

/** Pillola con due icone e un indicatore che scorre sotto quella attiva (stile Claude). */
export function WorkspaceSwitch({ value, onChange, disabled }: { value: Workspace; onChange: (next: Workspace) => void; disabled?: boolean }) {
  const options: Array<{ id: Workspace; label: string; icon: IconName }> = [
    { id: 'chat', label: 'Chat', icon: 'chat' },
    { id: 'code', label: 'Codice', icon: 'code' }
  ];
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = value === 'chat' ? 'code' : 'chat';
    onChange(next);
    (event.currentTarget.querySelector(`[data-id="${next}"]`) as HTMLButtonElement | null)?.focus();
  };
  return (
    <div className="workspace-switch" role="radiogroup" aria-label="Spazio di lavoro" data-value={value} onKeyDown={move}>
      <span className="workspace-thumb" aria-hidden="true" />
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" data-id={option.id} aria-checked={value === option.id} tabIndex={value === option.id ? 0 : -1}
          aria-label={option.label} title={option.label} disabled={disabled} onClick={() => onChange(option.id)}>
          <Icon name={option.icon} size={17} />
        </button>
      ))}
    </div>
  );
}

// #endregion
// #region Pannello in fondo

export interface DockItem { id: string; label: string; icon: IconName; run: () => void; pressed?: boolean }

const DOCK_KEY = 'nxs.sidebar.dock';
const DRAG_THRESHOLD = 18;
const DRAG_START = 5;      // px prima che un clic diventi trascinamento
const SCRUB_RANGE = 110;   // px di trascinamento per spegnere (o accendere) tutte le scritte
const FLICK_SPEED = 1.1;   // px/ms: oltre è un gesto veloce

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const reducedMotion = () => document.documentElement.dataset.motion === 'reduced'
  || (document.documentElement.dataset.motion !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const labelsOf = (dock: HTMLElement) => [...dock.querySelectorAll<HTMLElement>('.dock-label, .profile-text small, .profile-more')];

/** Scritte spente in proporzione: la prima si spegne per prima, poi le altre, una dopo l'altra. */
function scrubLabels(dock: HTMLElement, hidden: number) {
  const labels = labelsOf(dock);
  labels.forEach((element, index) => {
    const local = clamp01(hidden * labels.length - index);
    element.style.opacity = String(1 - local);
    element.style.filter = local ? `blur(${(local * 6).toFixed(2)}px)` : '';
    element.style.transform = local ? `translateX(${(-local * 10).toFixed(2)}px)` : '';
  });
}
function clearScrub(dock: HTMLElement) {
  labelsOf(dock).forEach((element) => { element.style.opacity = ''; element.style.filter = ''; element.style.transform = ''; });
}
/** Riporta tutte le scritte piene, da dove sono, con una molla breve (più breve se il gesto era veloce). */
function settleLabels(dock: HTMLElement, fast: boolean) {
  labelsOf(dock).forEach((element, index) => {
    const animation = element.animate([{ opacity: 1, filter: 'blur(0px)', transform: 'translateX(0px)' }],
      { duration: fast ? 220 : 320, delay: index * (fast ? 12 : 24), easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'forwards' });
    void animation.finished.then(() => { element.style.opacity = ''; element.style.filter = ''; element.style.transform = ''; animation.cancel(); }).catch(() => null);
  });
}

function readCompact() {
  try { return window.localStorage.getItem(DOCK_KEY) === 'compact'; } catch { return false; }
}

/** Molla morbida con un filo di rimbalzo, campionata per CSS/WAAPI `linear()` (dove manca, curva enfatizzata). */
const SPRING_EASE = typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', 'linear(0, 1)')
  ? 'linear(0, 0.006, 0.025 2.8%, 0.101 6.1%, 0.539 18.9%, 0.721 25.3%, 0.849 31.5%, 0.937 38.1%, 0.968 41.8%, 0.991 45.7%, 1.006 50.1%, 1.015 55%, 1.017 63.9%, 1.001 85.1%, 1)'
  : 'cubic-bezier(0.2, 0, 0, 1)';

/**
 * FLIP: misura voci e pannello, applica il cambio, poi anima ogni voce dalla posizione e dalla dimensione vecchie
 * alle nuove con una molla (solo transform e opacità, composte dalla GPU) e l'altezza del pannello senza scatti.
 * Con movimento ridotto (sistema o impostazioni) il cambio è immediato.
 */
function useFlip(root: RefObject<HTMLElement | null>) {
  const before = useRef(new Map<string, DOMRect>());
  const height = useRef(0);
  const running = useRef<Animation[]>([]);
  // Misura la posizione *visibile* (anche a metà di un'animazione) e poi ferma le animazioni in corso: un cambio
  // rapido riparte da dove le icone si trovano davvero, senza animazioni sovrapposte né salti.
  const capture = useCallback(() => {
    before.current.clear();
    height.current = root.current?.getBoundingClientRect().height ?? 0;
    root.current?.querySelectorAll<HTMLElement>('[data-flip]').forEach((element) => before.current.set(element.dataset.flip!, element.getBoundingClientRect()));
    running.current.forEach((animation) => animation.cancel());
    running.current = [];
  }, [root]);
  const play = useCallback(() => {
    const reduced = document.documentElement.dataset.motion === 'reduced'
      || (document.documentElement.dataset.motion !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!before.current.size || reduced) { before.current.clear(); return; }
    const dock = root.current;
    if (dock && height.current) {
      const next = dock.getBoundingClientRect().height;
      if (Math.abs(next - height.current) > 1) running.current.push(dock.animate([{ height: `${height.current}px` }, { height: `${next}px` }], { duration: 420, easing: SPRING_EASE }));
    }
    dock?.querySelectorAll<HTMLElement>('[data-flip]').forEach((element, index) => {
      const old = before.current.get(element.dataset.flip!);
      if (!old) return;
      const now = element.getBoundingClientRect();
      const dx = old.left - now.left, dy = old.top - now.top;
      const sx = now.width ? old.width / now.width : 1, sy = now.height ? old.height / now.height : 1;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01) return;
      running.current.push(element.animate([
        { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${Math.min(sx, 1.6)}, ${Math.min(sy, 1.6)})` },
        { transformOrigin: 'top left', transform: 'none' }
      ], { duration: 520, delay: index * 24, easing: SPRING_EASE, fill: 'backwards' }));
      // Le icone non si deformano: la scala si annulla sul loro contenuto.
      element.querySelectorAll<SVGElement>('.icon').forEach((icon) => running.current.push(icon.animate([
        { transform: `scale(${1 / Math.min(sx, 1.6)}, ${1 / Math.min(sy, 1.6)})` }, { transform: 'none' }
      ], { duration: 520, delay: index * 24, easing: SPRING_EASE, fill: 'backwards' })));
    });
    dock?.querySelector('.dock-divider i')?.animate([{ opacity: 1, boxShadow: '0 0 14px var(--cyan)' }, { opacity: 0, boxShadow: '0 0 0 transparent' }], { duration: 700, easing: 'ease-out' });
    before.current.clear();
  }, [root]);
  return { capture, play };
}

/** Pannello in fondo alla barra: divisore che si trascina, voci con scritte o riga di icone, profilo. */
export function SidebarDock({ items, profile }: { items: DockItem[]; profile: ReactNode }) {
  const [compact, setCompactState] = useState(readCompact);
  const root = useRef<HTMLDivElement>(null);
  const flip = useFlip(root);
  const pending = useRef(false);
  // Stato mostrato e stato voluto: durante la dissolvenza delle scritte l'utente può già cambiare idea
  // (trascinamenti rapidi giù/su), e conta sempre l'ultima intenzione.
  const shown = useRef(compact);
  const target = useRef(compact);
  const fade = useRef<{ token: number; animations: Animation[] } | null>(null);
  const apply = useCallback((next: boolean) => {
    if (shown.current === next) return;
    flip.capture();
    pending.current = true;
    shown.current = next;
    try { window.localStorage.setItem(DOCK_KEY, next ? 'compact' : 'full'); } catch { /* preferenza solo per la sessione */ }
    setCompactState(next);
  }, [flip]);
  // Come in Claude: riducendo, prima le scritte svaniscono piano (dissolvenza e sfocatura, una dopo l'altra),
  // poi le icone scivolano nella riga. Rialzando, le icone tornano in colonna e le scritte entrano sfumando.
  const setCompact = useCallback((next: boolean, fast = false) => {
    const dock = root.current;
    target.current = next;
    const reduced = document.documentElement.dataset.motion === 'reduced'
      || (document.documentElement.dataset.motion !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!next) {
      // Ripensamento durante la dissolvenza: le scritte tornano da dove sono, senza ridurre.
      if (fade.current) { fade.current.animations.forEach((animation) => animation.reverse()); fade.current = null; }
      if (dock && shown.current && !fast) {
        // Riapertura: le scritte entrano sfumando solo ora, mai al caricamento della pagina.
        dock.dataset.entering = 'true';
        window.setTimeout(() => { delete dock.dataset.entering; }, 900);
      }
      apply(false);
      return;
    }
    if (!dock || reduced || shown.current) { apply(true); return; }
    if (fade.current) return;
    // Un solo fotogramma finale: si parte da dove le scritte sono (anche a metà di un trascinamento).
    const animations = labelsOf(dock).map((element, index) => element.animate(
      [{ opacity: 0, filter: 'blur(6px)', transform: 'translateX(-10px)' }],
      { duration: fast ? 150 : 240, delay: index * (fast ? 14 : 30), easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }));
    const current = { token: performance.now(), animations };
    fade.current = current;
    // Limite di sicurezza: a finestra nascosta le animazioni non avanzano, il cambio avviene comunque.
    const settled = Promise.all(animations.map((animation) => animation.finished.catch(() => null)));
    void Promise.race([settled, new Promise((done) => window.setTimeout(done, 700))]).then(() => {
      if (fade.current !== current) { requestAnimationFrame(() => animations.forEach((animation) => { if (animation.playState !== 'running') animation.cancel(); })); return; }
      fade.current = null;
      if (target.current) apply(true);
      requestAnimationFrame(() => { animations.forEach((animation) => animation.cancel()); clearScrub(dock); });
    });
  }, [apply]);
  useLayoutEffect(() => { if (pending.current) { pending.current = false; flip.play(); } }, [compact, flip]);

  // Trascinamento del divisore, legato al gesto come in Claude. Piano: le scritte si spengono (o si accendono)
  // una per una seguendo il puntatore, e quando l'ultima è spenta le icone scivolano nella riga. Veloce: il cambio
  // parte subito e corre. Al rilascio decidono posizione e slancio; un clic senza trascinare alterna.
  const drag = useRef<{ y: number; fromCompact: boolean; moved: boolean; hidden: number; lastY: number; lastT: number; speed: number; done: boolean; edge: number; collapsed: boolean } | null>(null);
  const scrubTo = (hidden: number) => {
    const dock = root.current;
    const state = drag.current;
    if (!dock || !state) return;
    state.hidden = hidden;
    const collapsed = hidden >= 1;
    if (collapsed !== shown.current) { target.current = collapsed; apply(collapsed); }
    if (!collapsed) scrubLabels(dock, hidden);
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const now = performance.now();
    drag.current = { y: event.clientY, fromCompact: shown.current, moved: false, hidden: shown.current ? 1 : 0, lastY: event.clientY, lastT: now, speed: 0, done: false, edge: event.clientY, collapsed: shown.current };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state) return;
    if (state.done) {
      // Dopo uno scatto il gesto resta vivo: un'inversione decisa (giù e subito su) segue l'ultima intenzione.
      state.edge = state.collapsed ? Math.max(state.edge, event.clientY) : Math.min(state.edge, event.clientY);
      const back = state.collapsed ? state.edge - event.clientY : event.clientY - state.edge;
      if (back > DRAG_THRESHOLD) { state.collapsed = !state.collapsed; state.edge = event.clientY; expandOrCollapse(state.collapsed, true); }
      return;
    }
    const now = performance.now();
    const step = event.clientY - state.lastY, elapsed = Math.max(1, now - state.lastT);
    // Velocità smorzata (px/ms): un singolo scatto non basta, serve un gesto deciso.
    state.speed = state.speed * 0.6 + (step / elapsed) * 0.4;
    state.lastY = event.clientY; state.lastT = now;
    const dy = event.clientY - state.y;
    if (!state.moved && Math.abs(dy) < DRAG_START) return;
    if (!state.moved) { state.moved = true; fade.current?.animations.forEach((animation) => animation.cancel()); fade.current = null; }
    if (reducedMotion()) {
      // Movimento ridotto: nessuna dissolvenza progressiva, solo il cambio netto oltre la soglia.
      if (dy > DRAG_THRESHOLD && !shown.current) { Object.assign(state, { done: true, collapsed: true, edge: event.clientY }); setCompact(true); }
      else if (dy < -DRAG_THRESHOLD && shown.current) { Object.assign(state, { done: true, collapsed: false, edge: event.clientY }); setCompact(false); }
      return;
    }
    if (Math.abs(state.speed) > FLICK_SPEED && Math.sign(state.speed) === Math.sign(dy)) {
      // Gesto veloce: si chiude il trascinamento e il cambio corre dalla posizione attuale.
      Object.assign(state, { done: true, collapsed: state.speed > 0, edge: event.clientY });
      expandOrCollapse(state.collapsed, true);
      return;
    }
    const hidden = state.fromCompact ? 1 - clamp01(-dy / SCRUB_RANGE) : clamp01(dy / SCRUB_RANGE);
    scrubTo(hidden);
  };
  const onPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    if (!state.moved) { setCompact(!target.current); return; }
    if (state.done) return;
    const dock = root.current;
    if (!dock) return;
    // Lo slancio finale conta più della posizione: un piccolo colpo verso il basso riduce comunque.
    expandOrCollapse(Math.abs(state.speed) > 0.25 ? state.speed > 0 : state.hidden > 0.5, false);
  };
  /** Conclude il gesto: riduce con la dissolvenza dal punto raggiunto, oppure espande e riaccende le scritte. */
  const expandOrCollapse = (collapse: boolean, fast: boolean) => {
    const dock = root.current;
    if (!dock) return;
    if (collapse) {
      if (shown.current) { target.current = true; clearScrub(dock); } else setCompact(true, fast);
      return;
    }
    target.current = false;
    // Dalla riga di icone: le scritte compaiono spente e si accendono in sequenza, mai di colpo.
    if (shown.current) { scrubLabels(dock, 1); apply(false); }
    settleLabels(dock, fast);
  };

  return (
    <div className="sidebar-dock" ref={root} data-compact={compact}>
      <button type="button" className="dock-divider" role="separator" aria-orientation="horizontal" aria-valuenow={compact ? 0 : 1} aria-valuemin={0} aria-valuemax={1}
        aria-label={compact ? 'Espandi il pannello (o trascina in su)' : 'Riduci il pannello a icone (o trascina in giù)'} title={compact ? 'Trascina in su per le scritte' : 'Trascina in giù per ridurre'}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setCompact(true); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setCompact(false); }
          else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setCompact(!target.current); }
        }}>
        <i aria-hidden="true" />
      </button>
      <div className="dock-body">
        <nav className="dock-items" aria-label="Strumenti">
          {items.map((item, index) => (
            <button key={item.id} type="button" className="dock-item" data-flip={item.id} style={{ '--i': index } as CSSProperties}
              aria-label={item.label} title={compact ? item.label : undefined} aria-pressed={item.pressed} data-active={item.pressed || undefined} onClick={item.run}>
              <Icon name={item.icon} size={18} /><span className="dock-label">{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="dock-profile" data-flip="profile">{profile}</div>
      </div>
    </div>
  );
}

// #endregion
