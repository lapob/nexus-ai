/**
 * @module web/Sidebar
 * @description Orbita: la colonna di navigazione, sempre uguale. Icone e nomi non si nascondono e non si riducono mai;
 * si apre e si chiude solo l'elenco delle chat, accanto. La colonna è una lastra dal bordo curvo: il bordo è l'orbita,
 * le voci ne seguono la curva e una cometa la percorre fino a quella attiva. Le icone vicine al puntatore si accendono in proporzione alla distanza.
 */
import { useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

// #region Voci e movimento

export interface OrbitItem { id: string; label: string; icon: IconName; run: () => void; active?: boolean; disabled?: boolean }

const LENS_RADIUS = 96; // px entro cui un'icona sente il puntatore
const reducedMotion = () => document.documentElement.dataset.motion === 'reduced'
  || (document.documentElement.dataset.motion !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/** Accende le icone vicine al puntatore: 1 sotto il dito, 0 oltre il raggio. */
function lens(track: HTMLElement, y: number | null) {
  track.querySelectorAll<HTMLElement>('.orbit-node').forEach((node) => {
    if (y === null) { node.style.removeProperty('--near'); return; }
    const box = node.getBoundingClientRect();
    node.style.setProperty('--near', Math.max(0, 1 - Math.abs(y - (box.top + box.height / 2)) / LENS_RADIUS).toFixed(3));
  });
}

// #endregion
// #region Colonna

export function OrbitRail({ brand, listOpen, onToggleList, create, items, profile }: {
  brand: string; listOpen: boolean; onToggleList: () => void; create: OrbitItem; items: OrbitItem[]; profile: ReactNode;
}) {
  const rail = useRef<HTMLElement>(null);
  const comet = useRef<HTMLSpanElement>(null);
  const at = Math.max(0, items.findIndex((item) => item.active));
  const previous = useRef(at);
  // Posizione lungo l'orbita (0 in alto, 1 in basso) della cometa e delle voci: da qui il CSS ricava la curva.
  useLayoutEffect(() => {
    const root = rail.current;
    if (!root) return;
    const place = () => {
      const frame = root.getBoundingClientRect();
      if (!frame.height) return;
      root.style.setProperty('--h', `${frame.height}px`);
      root.querySelectorAll<HTMLElement>('.orbit-node').forEach((node) => {
        const box = node.getBoundingClientRect();
        const t = ((box.top + box.height / 2 - frame.top) / frame.height).toFixed(4);
        node.style.setProperty('--y', t);
        if (node.hasAttribute('aria-current')) root.style.setProperty('--t', t);
      });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(root);
    return () => observer.disconnect();
  }, [at]);
  // La scia compare solo durante il viaggio e punta nel verso opposto: da ferma resta il corpo luminoso.
  useLayoutEffect(() => {
    const down = at > previous.current;
    if (at === previous.current) return;
    previous.current = at;
    if (reducedMotion()) return;
    const turn = `rotate(${down ? 0 : 180}deg)`;
    comet.current?.firstElementChild?.animate([
      { opacity: 0, transform: `${turn} scaleY(.2)` }, { opacity: 1, transform: `${turn} scaleY(1)`, offset: .35 }, { opacity: 0, transform: `${turn} scaleY(.1)` }
    ], { duration: 560, easing: 'cubic-bezier(.2, 0, 0, 1)' });
  }, [at]);
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const nodes = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.orbit-node:not(:disabled)')];
    const index = nodes.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    nodes[(index + (event.key === 'ArrowDown' ? 1 : nodes.length - 1)) % nodes.length]?.focus();
  };
  const near = (event: ReactPointerEvent<HTMLDivElement>) => { if (event.pointerType === 'mouse' && !reducedMotion()) lens(event.currentTarget, event.clientY); };
  return (
    <nav className="orbit" ref={rail} aria-label="Sezioni">
      <svg className="orbit-arc" viewBox="0 0 92 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H76Q104 50 76 100H0Z" /><path d="M76 0Q104 50 76 100" /><path d="M76 0Q104 50 76 100" /></svg>
      <span className="orbit-comet" ref={comet} aria-hidden="true"><i /></span>
      <button type="button" className="icon-button orbit-brand" aria-expanded={listOpen} aria-keyshortcuts="Control+B"
        aria-label={listOpen ? 'Nascondi elenco (Ctrl+B)' : 'Mostra elenco (Ctrl+B)'} title={listOpen ? 'Nascondi elenco' : 'Mostra elenco'} onClick={onToggleList}>
        <img src={brand} alt="" width="24" height="24" /><Icon name="sidebar" />
      </button>
      <button type="button" className="orbit-node orbit-create" data-id={create.id} aria-keyshortcuts="Control+Shift+O" onClick={create.run} disabled={create.disabled}>
        <span className="orbit-icon"><Icon name={create.icon} /></span><span className="orbit-label">{create.label}</span>
      </button>
      <div className="orbit-track" onPointerMove={near} onPointerLeave={(event) => lens(event.currentTarget, null)} onKeyDown={move}>
        {items.map((item) => (
          <button key={item.id} type="button" className="orbit-node" data-id={item.id} aria-current={item.active ? 'page' : undefined} disabled={item.disabled} onClick={item.run}>
            <span className="orbit-icon"><Icon name={item.icon} /></span><span className="orbit-label">{item.label}</span>
          </button>
        ))}
      </div>
      {profile}
    </nav>
  );
}

// #endregion