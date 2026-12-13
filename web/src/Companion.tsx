/**
 * @module web/Companion
 * @description «Nexo», il compagno dello spazio Codice: una piccola stella viva accanto alla sessione. Dentro la sfera
 * ruota una nebulosa, una luna gli gira attorno. Mostra cosa fa l'entità (pensa, scrive, festeggia, si rattrista) con
 * espressioni e una nuvoletta breve; guarda il puntatore e la casella quando scrivi; se lo accarezzi col puntatore
 * si emoziona; dopo un po' di quiete si addormenta e si sveglia al primo gesto. Si trascina (si inclina nella
 * direzione del movimento e rimbalza quando lo lasci), un tocco lo fa girare, doppio clic lo riporta nell'angolo.
 * Solo SVG e CSS sul compositor; con movimento ridotto resta fermo e cambia soltanto espressione.
 * Vive sopra tutta l'app (portale su <body>): si sposta ovunque, barra laterale compresa, ma non copre mai la casella
 * del messaggio (se ci finisce sopra scivola nel punto libero più vicino), lascia scorrere la chat con la rotella
 * e si può nascondere da Impostazioni → Aspetto.
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { createPortal } from 'react-dom';
import { getAppearance, onAppearance } from './appearance';

export type CompanionMood = 'idle' | 'thinking' | 'working' | 'done' | 'error';
const LABEL: Record<CompanionMood, string> = { idle: 'Nexo è pronto', thinking: 'Nexo sta pensando', working: 'Nexo sta scrivendo', done: 'Nexo ha finito', error: 'Nexo ha trovato un problema' };
const BUBBLE: Partial<Record<CompanionMood, string>> = { thinking: 'Ci penso…', working: 'Sto scrivendo', done: 'Fatto!', error: 'Qualcosa non va' };
const POSITION_KEY = 'nxs.companion.position';
const SIZE = 64;
const SLEEP_AFTER_MS = 45_000;
const MARGIN = 8;
type Point = { x: number; y: number };

/** Posto predefinito: in alto a destra sotto l'intestazione, lontano da casella e messaggi. */
const homePosition = (): Point => ({ x: window.innerWidth - SIZE - 24, y: 84 });
const clampPoint = (point: Point): Point => ({
  x: Math.min(Math.max(MARGIN, point.x), window.innerWidth - SIZE - MARGIN),
  y: Math.min(Math.max(MARGIN, point.y), window.innerHeight - SIZE - MARGIN)
});

/**
 * Zone da non coprire mai: la casella del messaggio con la sua riga di contesto. Se Nexo ci cade sopra, va nel punto
 * libero più vicino (sopra, a sinistra o a destra della casella) restando nella finestra.
 */
function avoid(point: Point): Point {
  const form = document.querySelector<HTMLElement>('.stage > .composer');
  const clamped = clampPoint(point);
  if (!form) return clamped;
  const box = form.getBoundingClientRect();
  const context = form.querySelector<HTMLElement>(':scope > .composer-context')?.getBoundingClientRect();
  const zone = { left: box.left - 10, top: box.top - 10, right: box.right + 10, bottom: Math.max(box.bottom, context?.bottom ?? 0) + 10 };
  const hits = clamped.x < zone.right && clamped.x + SIZE > zone.left && clamped.y < zone.bottom && clamped.y + SIZE > zone.top;
  if (!hits) return clamped;
  const options = [
    { x: clamped.x, y: zone.top - SIZE },
    { x: zone.left - SIZE, y: clamped.y },
    { x: zone.right, y: clamped.y },
    { x: clamped.x, y: zone.bottom }
  ].filter((option) => option.x >= MARGIN && option.y >= MARGIN && option.x <= window.innerWidth - SIZE - MARGIN && option.y <= window.innerHeight - SIZE - MARGIN);
  if (!options.length) return clampPoint({ x: clamped.x, y: zone.top - SIZE });
  return options.reduce((best, option) => Math.hypot(option.x - clamped.x, option.y - clamped.y) < Math.hypot(best.x - clamped.x, best.y - clamped.y) ? option : best);
}

function readPosition(): Point | null {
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

/** Nexo è visibile? Scelta in Impostazioni → Aspetto, valida su questo dispositivo. */
function useCompanionVisible() {
  const [visible, setVisible] = useState(() => getAppearance().companion !== 'off');
  useEffect(() => onAppearance((value) => setVisible(value.companion !== 'off')), []);
  return visible;
}

export function Companion({ mood }: { mood: CompanionMood }) {
  const visible = useCompanionVisible();
  // Area etichettata (complementary): fuori dal <main>, Nexo resta comunque dentro un punto di riferimento.
  return visible ? createPortal(<aside className="companion-host" aria-label="Nexo, il compagno animato"><CompanionBody mood={mood} /></aside>, document.body) : null;
}

function CompanionBody({ mood }: { mood: CompanionMood }) {
  const root = useRef<HTMLDivElement>(null);
  const eyes = useRef<SVGGElement>(null);
  const [position, setPosition] = useState<Point>(() => avoid(readPosition() ?? homePosition()));
  const [settling, setSettling] = useState(false);
  const [spin, setSpin] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [landed, setLanded] = useState(0);
  const [asleep, setAsleep] = useState(false);
  const [loved, setLoved] = useState(false);
  const [bubble, setBubble] = useState<string | null>(null);
  const drag = useRef<{ dx: number; dy: number; startX: number; startY: number; lastX: number; moved: boolean } | null>(null);
  const look = useRef<Point | null>(null);

  // Sguardo: segue il puntatore; mentre scrivi nella casella guarda lì. Al massimo 2,6 px, una volta per fotogramma.
  useEffect(() => {
    let frame = 0; let px = 0; let py = 0;
    const update = () => {
      frame = 0;
      const box = root.current?.getBoundingClientRect();
      if (!box || !eyes.current) return;
      const target = look.current ?? { x: px, y: py };
      const dx = target.x - (box.left + box.width / 2); const dy = target.y - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy) || 1; const reach = Math.min(2.6, distance / 50);
      eyes.current.style.transform = `translate(${(dx / distance) * reach}px, ${(dy / distance) * reach}px)`;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const move = (event: PointerEvent) => { px = event.clientX; py = event.clientY; schedule(); };
    let lookTimer = 0;
    const typing = (event: Event) => {
      const field = (event.target as HTMLElement | null)?.closest?.('.composer');
      if (!field) return;
      const box = field.getBoundingClientRect();
      look.current = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      schedule();
      window.clearTimeout(lookTimer);
      lookTimer = window.setTimeout(() => { look.current = null; schedule(); }, 1_600);
    };
    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('input', typing, true);
    return () => { window.removeEventListener('pointermove', move); document.removeEventListener('input', typing, true); window.clearTimeout(lookTimer); if (frame) cancelAnimationFrame(frame); };
  }, []);

  // Sonno: dopo 45 s senza gesti e senza lavoro chiude gli occhi; il primo gesto lo sveglia.
  useEffect(() => {
    let timer = 0;
    const wake = () => { setAsleep(false); window.clearTimeout(timer); timer = window.setTimeout(() => setAsleep(true), SLEEP_AFTER_MS); };
    wake();
    const events = ['pointermove', 'keydown', 'pointerdown', 'wheel'] as const;
    events.forEach((name) => window.addEventListener(name, wake, { passive: true }));
    return () => { window.clearTimeout(timer); events.forEach((name) => window.removeEventListener(name, wake)); };
  }, []);
  useEffect(() => { if (mood !== 'idle') setAsleep(false); }, [mood]);

  // Nuvoletta: compare al cambio di stato e sparisce da sola.
  useEffect(() => {
    const text = BUBBLE[mood];
    if (!text) { setBubble(null); return; }
    setBubble(text);
    const timer = window.setTimeout(() => setBubble(null), mood === 'working' ? 2_400 : 2_000);
    return () => window.clearTimeout(timer);
  }, [mood]);

  // Sopra qualcosa che chiede una decisione ([data-nexo-avoid], es. la revisione di un'azione) Nexo si fa da parte:
  // quasi trasparente e attraversabile dai clic, senza saltare mentre la conversazione scorre.
  const [yielding, setYielding] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const me = root.current?.getBoundingClientRect();
      if (!me || drag.current) return;
      const hit = [...document.querySelectorAll<HTMLElement>('[data-nexo-avoid]')].some((node) => {
        const box = node.getBoundingClientRect();
        return box.right > me.left && box.left < me.right && box.bottom > me.top && box.top < me.bottom;
      });
      setYielding((current) => (current === hit ? current : hit));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(check); };
    document.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    const timer = window.setInterval(schedule, 700);
    return () => { cancelAnimationFrame(frame); document.removeEventListener('scroll', schedule, { capture: true }); window.removeEventListener('resize', schedule); window.clearInterval(timer); };
  }, []);

  // Resta nella finestra e fuori dalla casella anche quando questa si sposta (home → fondo) o la finestra si stringe.
  // Controllo leggero: due rettangoli ogni 700 ms, mai durante il trascinamento.
  useEffect(() => {
    const settle = () => {
      if (drag.current) return;
      setPosition((current) => {
        const next = avoid(current);
        if (next.x === current.x && next.y === current.y) return current;
        setSettling(true);
        return next;
      });
    };
    window.addEventListener('resize', settle);
    const timer = window.setInterval(settle, 700);
    return () => { window.removeEventListener('resize', settle); window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!settling) return undefined;
    const timer = window.setTimeout(() => setSettling(false), 480);
    return () => window.clearTimeout(timer);
  }, [settling]);

  // Carezza: il puntatore fermo sopra di lui per un attimo lo emoziona.
  const petTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(petTimer.current), []);
  const onEnter = () => { window.clearTimeout(petTimer.current); petTimer.current = window.setTimeout(() => setLoved(true), 650); };
  const onLeave = () => { window.clearTimeout(petTimer.current); setLoved(false); };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { dx: event.clientX - box.left, dy: event.clientY - box.top, startX: event.clientX, startY: event.clientY, lastX: event.clientX, moved: false };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    if (!state.moved && Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 5) return;
    if (!state.moved) { state.moved = true; setDragging(true); setLoved(false); setSettling(false); }
    // Si inclina nella direzione del movimento, come trascinato dall'aria.
    const tilt = Math.max(-22, Math.min(22, (event.clientX - state.lastX) * 1.6));
    state.lastX = event.clientX;
    root.current?.style.setProperty('--tilt', `${tilt}deg`);
    setPosition(clampPoint({ x: event.clientX - state.dx, y: event.clientY - state.dy }));
  };
  const onPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    root.current?.style.setProperty('--tilt', '0deg');
    if (state.moved) {
      setDragging(false);
      setLanded((value) => value + 1);
      setPosition((current) => {
        const next = avoid(current);
        if (next.x !== current.x || next.y !== current.y) setSettling(true);
        try { localStorage.setItem(POSITION_KEY, JSON.stringify(next)); } catch { /* solo sessione */ }
        return next;
      });
    } else { setSpin((value) => value + 1); setAsleep(false); }
  };
  const home = () => { setSettling(true); setPosition(avoid(homePosition())); try { localStorage.removeItem(POSITION_KEY); } catch { /* solo sessione */ } };
  // La rotella sopra Nexo fa scorrere la conversazione sotto di lui, come se non ci fosse.
  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => { document.querySelector<HTMLElement>('.stage > .scroll')?.scrollBy({ top: event.deltaY, left: 0 }); };

  const shownMood = asleep && mood === 'idle' ? 'sleep' : loved && mood === 'idle' ? 'love' : mood;
  return (
    <div ref={root} className="companion" data-mood={shownMood} data-dragging={dragging} data-settling={settling || undefined} data-yield={(yielding && !dragging) || undefined}
      data-side={position.x + SIZE / 2 > window.innerWidth / 2 ? 'left' : 'right'} style={{ left: position.x, top: position.y }}
      role="img" aria-label={`${LABEL[mood]}${asleep && mood === 'idle' ? ', sta riposando' : ''}`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={() => { drag.current = null; setDragging(false); root.current?.style.setProperty('--tilt', '0deg'); }}
      onPointerEnter={onEnter} onPointerLeave={onLeave} onDoubleClick={home} onWheel={onWheel}>
      <span className="companion-shadow" aria-hidden="true" />
      {bubble && <span key={bubble} className="companion-bubble" aria-hidden="true">{bubble}</span>}
      <div className="companion-tilt">
        <div className="companion-body" key={`${spin}-${landed}`} data-spin={spin > 0 && landed === 0 ? true : undefined} data-landed={landed > 0 || undefined}>
          <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} aria-hidden="true">
            <defs>
              <radialGradient id="nexo-glow" cx="38%" cy="32%" r="72%">
                <stop offset="0" stopColor="var(--ice)" />
                <stop offset=".32" stopColor="var(--cyan)" />
                <stop offset="1" stopColor="color-mix(in oklch, var(--cyan) 26%, var(--ink))" />
              </radialGradient>
              <radialGradient id="nexo-nebula" cx="50%" cy="50%" r="50%">
                <stop offset="0" stopColor="var(--ice)" stopOpacity=".55" />
                <stop offset="1" stopColor="var(--ice)" stopOpacity="0" />
              </radialGradient>
              <clipPath id="nexo-clip"><circle cx="32" cy="32" r="17" /></clipPath>
            </defs>
            <g className="companion-ring"><ellipse cx="32" cy="32" rx="29" ry="10" fill="none" stroke="var(--cyan)" strokeOpacity=".5" strokeWidth="1.1" strokeDasharray="3 5" /></g>
            <circle className="companion-orb" cx="32" cy="32" r="17" fill="url(#nexo-glow)" />
            {/* Nebulosa che ruota dentro la sfera, ritagliata sul suo bordo. */}
            <g clipPath="url(#nexo-clip)"><g className="companion-nebula">
              <ellipse cx="25" cy="38" rx="11" ry="6" fill="url(#nexo-nebula)" />
              <ellipse cx="40" cy="27" rx="8" ry="4.5" fill="url(#nexo-nebula)" />
            </g></g>
            <ellipse className="companion-shine" cx="26" cy="23" rx="5" ry="2.6" fill="var(--ice)" opacity=".55" transform="rotate(-24 26 23)" />
            <g ref={eyes} className="companion-eyes">
              <g className="companion-eye"><ellipse cx="26" cy="31" rx="2.6" ry="3.6" /><circle className="companion-glint" cx="27" cy="29.6" r=".9" /><path d="M23 31.5q3-3.5 6 0" /><path className="companion-lid" d="M23 31h6" /></g>
              <g className="companion-eye"><ellipse cx="38" cy="31" rx="2.6" ry="3.6" /><circle className="companion-glint" cx="39" cy="29.6" r=".9" /><path d="M35 31.5q3-3.5 6 0" /><path className="companion-lid" d="M35 31h6" /></g>
            </g>
            <g className="companion-cheeks"><ellipse cx="21.5" cy="36" rx="2.4" ry="1.3" /><ellipse cx="42.5" cy="36" rx="2.4" ry="1.3" /></g>
            <path className="companion-mouth" d="M28.5 38q3.5 2.6 7 0" />
            {/* Luna in orbita lungo l'anello (offset-path ellittico): dietro la sfera si attenua. */}
            <circle className="companion-moon" r="2.2" fill="var(--ice)" />
            <g className="companion-sparks">{[0, 1, 2, 3, 4].map((index) => <circle key={index} cx="32" cy="32" r="1.4" style={{ '--a': `${index * 72}deg` } as CSSProperties} />)}</g>
          </svg>
          <span className="companion-dots" aria-hidden="true"><i /><i /><i /></span>
          <span className="companion-zz" aria-hidden="true"><i>z</i><i>z</i><i>z</i></span>
          <span className="companion-hearts" aria-hidden="true"><i /><i /><i /></span>
        </div>
      </div>
    </div>
  );
}
