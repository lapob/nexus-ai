/**
 * @module web/Companion
 * @description «Nexo», il compagno dello spazio Codice: una piccola stella con occhi che vive accanto alla sessione e
 * mostra cosa sta facendo l'entità. Pensa (anello che accelera, sguardo in alto), scrive (rimbalzo e scintille),
 * festeggia a lavoro finito, si rattrista su un errore. Gli occhi seguono il puntatore; si trascina dove si vuole
 * (la posizione resta sul dispositivo), un tocco lo fa girare, doppio clic lo riporta nell'angolo. Tutto in SVG e
 * CSS sul compositor; con movimento ridotto resta fermo e cambia solo espressione. Caricato solo nello spazio Codice.
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

export type CompanionMood = 'idle' | 'thinking' | 'working' | 'done' | 'error';
const LABEL: Record<CompanionMood, string> = { idle: 'Nexo è pronto', thinking: 'Nexo sta pensando', working: 'Nexo sta scrivendo', done: 'Nexo ha finito', error: 'Nexo ha trovato un problema' };
const POSITION_KEY = 'nxs.companion.position';
const SIZE = 64;

function readPosition(): { x: number; y: number } | null {
  try {
    const value = JSON.parse(localStorage.getItem(POSITION_KEY) || 'null');
    return value && Number.isFinite(value.x) && Number.isFinite(value.y) ? { x: value.x, y: value.y } : null;
  } catch { return null; }
}

/** Umore mostrato: «done» ed «error» durano qualche secondo, poi torna tranquillo. */
export function useCompanionMood(busy: boolean, thinking: boolean, failed: boolean): CompanionMood {
  const [after, setAfter] = useState<CompanionMood | null>(null);
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy) {
      setAfter(failed ? 'error' : 'done');
      const timer = window.setTimeout(() => setAfter(null), failed ? 3_200 : 2_600);
      wasBusy.current = busy;
      return () => window.clearTimeout(timer);
    }
    wasBusy.current = busy;
    if (busy) setAfter(null);
    return undefined;
  }, [busy, failed]);
  if (busy) return thinking ? 'thinking' : 'working';
  return after ?? 'idle';
}

export function Companion({ mood }: { mood: CompanionMood }) {
  const root = useRef<HTMLDivElement>(null);
  const eyes = useRef<SVGGElement>(null);
  const [position, setPosition] = useState(readPosition);
  const [spin, setSpin] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ dx: number; dy: number; startX: number; startY: number; moved: boolean } | null>(null);

  // Gli occhi seguono il puntatore (al massimo 2,4 px), aggiornati una volta per fotogramma.
  useEffect(() => {
    let frame = 0; let px = 0; let py = 0;
    const update = () => {
      frame = 0;
      const box = root.current?.getBoundingClientRect();
      if (!box || !eyes.current) return;
      const dx = px - (box.left + box.width / 2); const dy = py - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy) || 1; const reach = Math.min(2.4, distance / 60);
      eyes.current.style.transform = `translate(${(dx / distance) * reach}px, ${(dy / distance) * reach}px)`;
    };
    const move = (event: PointerEvent) => { px = event.clientX; py = event.clientY; if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('pointermove', move, { passive: true });
    return () => { window.removeEventListener('pointermove', move); if (frame) cancelAnimationFrame(frame); };
  }, []);

  // Resta dentro la finestra anche quando questa si stringe.
  useEffect(() => {
    const clamp = () => setPosition((current) => current && { x: Math.min(Math.max(8, current.x), window.innerWidth - SIZE - 8), y: Math.min(Math.max(8, current.y), window.innerHeight - SIZE - 8) });
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { dx: event.clientX - box.left, dy: event.clientY - box.top, startX: event.clientX, startY: event.clientY, moved: false };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    if (!state.moved && Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 5) return;
    if (!state.moved) { state.moved = true; setDragging(true); }
    setPosition({ x: Math.min(Math.max(8, event.clientX - state.dx), window.innerWidth - SIZE - 8), y: Math.min(Math.max(8, event.clientY - state.dy), window.innerHeight - SIZE - 8) });
  };
  const onPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    if (state.moved) {
      setDragging(false);
      setPosition((current) => { try { if (current) localStorage.setItem(POSITION_KEY, JSON.stringify(current)); } catch { /* solo sessione */ } return current; });
    } else setSpin((value) => value + 1);
  };
  const home = () => { setPosition(null); try { localStorage.removeItem(POSITION_KEY); } catch { /* solo sessione */ } };

  return (
    <div ref={root} className="companion" data-mood={mood} data-dragging={dragging} data-placed={Boolean(position)}
      style={position ? { left: position.x, top: position.y } : undefined}
      role="img" aria-label={LABEL[mood]}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; setDragging(false); }} onDoubleClick={home}>
      <span className="companion-shadow" aria-hidden="true" />
      <div className="companion-body" key={spin} data-spin={spin > 0}>
        <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} aria-hidden="true">
          <defs>
            <radialGradient id="nexo-glow" cx="40%" cy="35%" r="70%">
              <stop offset="0" stopColor="var(--ice)" />
              <stop offset=".35" stopColor="var(--cyan)" />
              <stop offset="1" stopColor="color-mix(in oklch, var(--cyan) 30%, var(--ink))" />
            </radialGradient>
          </defs>
          <g className="companion-ring"><ellipse cx="32" cy="32" rx="29" ry="10" fill="none" stroke="var(--cyan)" strokeOpacity=".55" strokeWidth="1.2" strokeDasharray="3 5" /></g>
          <circle className="companion-orb" cx="32" cy="32" r="17" fill="url(#nexo-glow)" />
          <g ref={eyes} className="companion-eyes">
            <g className="companion-eye"><ellipse cx="26" cy="31" rx="2.6" ry="3.6" /><path d="M23 31.5q3-3.5 6 0" /></g>
            <g className="companion-eye"><ellipse cx="38" cy="31" rx="2.6" ry="3.6" /><path d="M35 31.5q3-3.5 6 0" /></g>
          </g>
          <path className="companion-mouth" d="M28.5 38q3.5 2.6 7 0" />
          <g className="companion-sparks">{[0, 1, 2, 3, 4].map((index) => <circle key={index} cx="32" cy="32" r="1.4" style={{ '--a': `${index * 72}deg` } as CSSProperties} />)}</g>
        </svg>
        <span className="companion-dots" aria-hidden="true"><i /><i /><i /></span>
      </div>
    </div>
  );
}
