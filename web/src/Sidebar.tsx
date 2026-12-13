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
  const capture = useCallback(() => {
    before.current.clear();
    height.current = root.current?.getBoundingClientRect().height ?? 0;
    root.current?.querySelectorAll<HTMLElement>('[data-flip]').forEach((element) => before.current.set(element.dataset.flip!, element.getBoundingClientRect()));
  }, [root]);
  const play = useCallback(() => {
    const reduced = document.documentElement.dataset.motion === 'reduced'
      || (document.documentElement.dataset.motion !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!before.current.size || reduced) { before.current.clear(); return; }
    const dock = root.current;
    if (dock && height.current) {
      const next = dock.getBoundingClientRect().height;
      if (Math.abs(next - height.current) > 1) dock.animate([{ height: `${height.current}px` }, { height: `${next}px` }], { duration: 420, easing: SPRING_EASE });
    }
    dock?.querySelectorAll<HTMLElement>('[data-flip]').forEach((element, index) => {
      const old = before.current.get(element.dataset.flip!);
      if (!old) return;
      const now = element.getBoundingClientRect();
      const dx = old.left - now.left, dy = old.top - now.top;
      const sx = now.width ? old.width / now.width : 1, sy = now.height ? old.height / now.height : 1;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.01) return;
      element.animate([
        { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${Math.min(sx, 1.6)}, ${Math.min(sy, 1.6)})` },
        { transformOrigin: 'top left', transform: 'none' }
      ], { duration: 520, delay: index * 24, easing: SPRING_EASE, fill: 'backwards' });
      // Le icone non si deformano: la scala si annulla sul loro contenuto.
      element.querySelectorAll<SVGElement>('.icon').forEach((icon) => icon.animate([
        { transform: `scale(${1 / Math.min(sx, 1.6)}, ${1 / Math.min(sy, 1.6)})` }, { transform: 'none' }
      ], { duration: 520, delay: index * 24, easing: SPRING_EASE, fill: 'backwards' }));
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
  const leaving = useRef(false);
  const apply = useCallback((next: boolean) => {
    setCompactState((current) => {
      if (current === next) return current;
      flip.capture();
      pending.current = true;
      try { window.localStorage.setItem(DOCK_KEY, next ? 'compact' : 'full'); } catch { /* preferenza solo per la sessione */ }
      return next;
    });
  }, [flip]);
  // Come in Claude: riducendo, prima le scritte svaniscono piano (dissolvenza e sfocatura, una dopo l'altra),
  // poi le icone scivolano nella riga. Rialzando, le icone tornano in colonna e le scritte entrano sfumando.
  const setCompact = useCallback((next: boolean) => {
    const dock = root.current;
    const reduced = document.documentElement.dataset.motion === 'reduced'
      || (document.documentElement.dataset.motion !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (!next && dock && dock.dataset.compact === 'true') {
      // Riapertura: le scritte entrano sfumando solo ora, mai al caricamento della pagina.
      dock.dataset.entering = 'true';
      window.setTimeout(() => { delete dock.dataset.entering; }, 900);
    }
    if (!next || !dock || reduced || dock.dataset.compact === 'true') { apply(next); return; }
    if (leaving.current) return;
    leaving.current = true;
    const fading = [...dock.querySelectorAll<HTMLElement>('.dock-label, .profile-text small, .profile-more')].map((element, index) => element.animate(
      [{ opacity: 1, filter: 'blur(0px)', transform: 'translateX(0)' }, { opacity: 0, filter: 'blur(6px)', transform: 'translateX(-10px)' }],
      { duration: 240, delay: index * 30, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }));
    // Limite di sicurezza: a finestra nascosta le animazioni non avanzano, il cambio avviene comunque.
    const settled = Promise.all(fading.map((animation) => animation.finished.catch(() => null)));
    void Promise.race([settled, new Promise((done) => window.setTimeout(done, 700))]).then(() => {
      leaving.current = false;
      apply(true);
      requestAnimationFrame(() => fading.forEach((animation) => animation.cancel()));
    });
  }, [apply]);
  useLayoutEffect(() => { if (pending.current) { pending.current = false; flip.play(); } }, [compact, flip]);

  // Trascinamento del divisore: giù raccoglie, su espande. Un clic senza trascinare alterna.
  const drag = useRef<{ y: number; moved: boolean } | null>(null);
  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, moved: false };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const state = drag.current;
    if (!state) return;
    const dy = event.clientY - state.y;
    if (dy > DRAG_THRESHOLD && !compact) { state.moved = true; setCompact(true); state.y = event.clientY; }
    else if (dy < -DRAG_THRESHOLD && compact) { state.moved = true; setCompact(false); state.y = event.clientY; }
  };
  const onPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (state && !state.moved) setCompact(!compact);
  };

  return (
    <div className="sidebar-dock" ref={root} data-compact={compact}>
      <button type="button" className="dock-divider" role="separator" aria-orientation="horizontal" aria-valuenow={compact ? 0 : 1} aria-valuemin={0} aria-valuemax={1}
        aria-label={compact ? 'Espandi il pannello (o trascina in su)' : 'Riduci il pannello a icone (o trascina in giù)'} title={compact ? 'Trascina in su per le scritte' : 'Trascina in giù per ridurre'}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setCompact(true); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setCompact(false); }
          else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setCompact(!compact); }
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
