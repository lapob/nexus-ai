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
 * Con la voce ascolta (l'anello pulsa col microfono) e parla (la bocca segue il livello reale dell'audio); quando l'agente
 * aspetta il tuo consenso guarda la revisione e lo chiede. Sbatte le palpebre a intervalli irregolari, come una creatura
 * viva. Da tastiera: Tab lo raggiunge, frecce lo spostano (Maiusc per passi lunghi), Invio lo fa girare, Home lo riporta a casa.
 * Da fermo ha una vita propria: ogni tanto si guarda intorno, si stiracchia, canticchia, segue una stella cadente, fa
 * una piroetta o un saltello; sbadiglia prima di addormentarsi (di notte prima). Saluta in base all'ora alla prima comparsa,
 * ride col solletico (tre tocchi rapidi), gli gira la testa se lo scuoti trascinandolo, sobbalza se lo svegli di colpo.
 * Quando scorri una risposta lunga legge con te: gli occhi percorrono le righe del testo.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { createPortal } from 'react-dom';
import { getAppearance, onAppearance } from './appearance';
import { easeSpeed } from './living-speed';
import { springEase } from './press';
import { createCompanionMotion, type CompanionMotion } from './companion-springs';
import { pickCompanionMood, type CompanionMood, type CompanionVoice } from './companion-mood';
export type { CompanionMood } from './companion-mood';
const LABEL: Record<CompanionMood, string> = {
  idle: 'Nexo è pronto', thinking: 'Nexo sta pensando', working: 'Nexo sta scrivendo', done: 'Nexo ha finito', error: 'Nexo ha trovato un problema',
  listening: 'Nexo ti ascolta', speaking: 'Nexo sta parlando', waiting: 'Nexo aspetta il tuo consenso'
};
/** Quanto girano anello e luna in ogni umore, rispetto al loro passo tranquillo. */
const PACE: Record<string, { ring: number; moon: number }> = {
  thinking: { ring: 6, moon: 3.4 }, working: { ring: 3.4, moon: 1 }, listening: { ring: 3, moon: 1 }, waiting: { ring: 0.5, moon: 1 }, sleep: { ring: 0.3, moon: 0.3 }
};
const BUBBLE: Partial<Record<CompanionMood, string>> = { thinking: 'Ci penso…', working: 'Sto scrivendo', done: 'Fatto!', error: 'Qualcosa non va', listening: 'Ti ascolto', waiting: 'Serve il tuo ok' };
/** Livello della voce (0–1) letto a ogni fotogramma: microfono mentre ascolta, audio mentre parla. */
export type VoiceLevel = { readonly current: number };
const POSITION_KEY = 'nxs.companion.position';
const SIZE = 64;
const SLEEP_AFTER_MS = 45_000;
/** Di notte (23–6) si addormenta prima. */
const NIGHT_SLEEP_MS = 22_000;
const isNight = () => { const hour = new Date().getHours(); return hour >= 23 || hour < 6; };
/** Gesti spontanei da fermo, con la durata in ms. Mai lo stesso due volte di fila. */
const IDLE_ACTS = { look: 2_600, stretch: 1_700, hum: 3_000, star: 1_900, twirl: 1_300, hop: 1_100, peek: 2_200, sparkle: 2_000 } as const;
type Act = keyof typeof IDLE_ACTS | 'yawn' | 'giggle' | 'dizzy' | 'startle' | 'wave' | 'read';
/** Lettura insieme a te: durata del gesto e pausa minima tra due letture. */
const READ_MS = 2_700;
const READ_GAP_MS = 9_000;
const GREETING = () => { const hour = new Date().getHours(); return hour < 5 || hour >= 23 ? 'Ancora sveglio?' : hour < 12 ? 'Buongiorno!' : hour < 18 ? 'Ciao!' : 'Buonasera!'; };
const calmMotion = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches && document.documentElement.dataset.motion !== 'reduced';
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
export function useCompanionMood(busy: boolean, thinking: boolean, failed: boolean, { waiting = false, voice = null }: { waiting?: boolean; voice?: CompanionVoice } = {}): CompanionMood {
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
  return pickCompanionMood({ busy, thinking, waiting, voice, after });
}

/** Nexo è visibile? Scelta in Impostazioni → Aspetto, valida su questo dispositivo. */
function useCompanionVisible() {
  const [visible, setVisible] = useState(() => getAppearance().companion !== 'off');
  useEffect(() => onAppearance((value) => setVisible(value.companion !== 'off')), []);
  return visible;
}

export function Companion({ mood, level }: { mood: CompanionMood; level?: VoiceLevel }) {
  const visible = useCompanionVisible();
  // Area etichettata (complementary): fuori dal <main>, Nexo resta comunque dentro un punto di riferimento.
  return visible ? createPortal(<aside className="companion-host" aria-label="Nexo, il compagno animato"><CompanionBody mood={mood} level={level} /></aside>, document.body) : null;
}

function CompanionBody({ mood, level }: { mood: CompanionMood; level?: VoiceLevel }) {
  const root = useRef<HTMLDivElement>(null);
  const eyes = useRef<SVGGElement>(null);
  const [position, setPosition] = useState<Point>(() => avoid(readPosition() ?? homePosition()));
  const [settling, setSettling] = useState(false);
  // Impulso: piroetta (tocco, Invio) o rimbalzo d'atterraggio (fine trascinamento), sul solo livello .companion-pulse.
  // Riparte togliendo e rimettendo l'attributo: nessun rimontaggio, quindi anello, nebulosa e galleggiamento
  // continuano senza ricominciare da capo.
  const pulseNode = useRef<HTMLDivElement>(null);
  const kick = (kind: 'spin' | 'land') => {
    const node = pulseNode.current;
    if (!node) return;
    node.removeAttribute('data-pulse');
    void node.offsetWidth;
    node.setAttribute('data-pulse', kind);
  };
  const [dragging, setDragging] = useState(false);
  const [asleep, setAsleep] = useState(false);
  const [loved, setLoved] = useState(false);
  const [bubble, setBubble] = useState<string | null>(null);
  const drag = useRef<{ dx: number; dy: number; startX: number; startY: number; lastX: number; moved: boolean; turns: number; way: number } | null>(null);
  const taps = useRef<number[]>([]);
  const asleepRef = useRef(false);
  asleepRef.current = asleep;
  const look = useRef<Point | null>(null);
  const gaze = useRef<(() => void) | null>(null);
  // Fisica unica (companion-springs): sguardo, inseguimento nel trascinamento e inclinazione a pendolo. Scrive solo
  // proprietà sul nodo, nessun nuovo disegno React per fotogramma.
  const motion = useRef<CompanionMotion | null>(null);
  motion.current ??= createCompanionMotion((state) => {
    eyes.current?.style.setProperty('transform', `translate(${state.eyeX.value.toFixed(2)}px, ${state.eyeY.value.toFixed(2)}px)`);
    const node = root.current;
    if (!node) return;
    node.style.setProperty('--tilt', `${state.tilt.value.toFixed(2)}deg`);
    if (state.dragging) { node.style.left = `${state.x.value.toFixed(1)}px`; node.style.top = `${state.y.value.toFixed(1)}px`; }
  }, () => !calmMotion());
  useEffect(() => () => motion.current?.stop(), []);

  // Sguardo: segue il puntatore; mentre scrivi nella casella guarda lì. Al massimo 2,6 px; gli occhi ci arrivano
  // con la molla EYE, quindi i salti di obiettivo (lettura, «look») diventano movimenti morbidi.
  useEffect(() => {
    let frame = 0; let px = 0; let py = 0;
    const update = () => {
      frame = 0;
      const box = root.current?.getBoundingClientRect();
      const state = motion.current;
      if (!box || !state) return;
      const review = root.current?.dataset.mood === 'waiting' ? document.querySelector<HTMLElement>('.review-card[data-status="pending"]')?.getBoundingClientRect() : null;
      const target = look.current ?? (review ? { x: review.left + review.width / 2, y: review.top + Math.min(review.height / 2, 80) } : { x: px, y: py });
      const dx = target.x - (box.left + box.width / 2); const dy = target.y - (box.top + box.height / 2);
      const distance = Math.hypot(dx, dy) || 1; const reach = Math.min(2.6, distance / 50);
      state.eyeX.target = (dx / distance) * reach; state.eyeY.target = (dy / distance) * reach;
      state.wake();
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    gaze.current = schedule;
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

  // Voce: a ogni fotogramma il livello reale (microfono o audio) diventa --talk (0–1). La bocca si apre con le sillabe,
  // l'anello pulsa mentre ascolta. Solo una proprietà CSS sul compositor; ferma con movimento ridotto.
  useEffect(() => {
    const node = root.current;
    if (!node || !level || (mood !== 'speaking' && mood !== 'listening')) { node?.style.setProperty('--talk', '0'); return undefined; }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { node.style.setProperty('--talk', '.35'); return undefined; }
    let frame = 0; let smooth = 0;
    const tick = () => {
      const value = Math.max(0, Math.min(1, Number(level.current) || 0));
      smooth += (Math.min(1, value * 2.2) - smooth) * (value > smooth ? .55 : .2);
      node.style.setProperty('--talk', smooth.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); node.style.setProperty('--talk', '0'); };
  }, [mood, level]);

  // Battito di ciglia irregolare (2,4–6,5 s, a volte doppio): un ritmo fisso tradisce l'animazione.
  // Solo un attributo sul nodo: nessun nuovo disegno del componente a ogni battito.
  useEffect(() => {
    const setBlink = (on: boolean) => root.current?.toggleAttribute('data-blink', on);
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        const twice = Math.random() < .18;
        setBlink(true);
        timer = window.setTimeout(() => {
          setBlink(false);
          if (twice) timer = window.setTimeout(() => { setBlink(true); timer = window.setTimeout(() => { setBlink(false); schedule(); }, 120); }, 140);
          else schedule();
        }, 120);
      }, 2_400 + Math.random() * 4_100);
    };
    schedule();
    return () => { window.clearTimeout(timer); setBlink(false); };
  }, []);

  // In attesa del consenso lo sguardo va alla revisione anche senza muovere il puntatore.
  useEffect(() => {
    if (mood !== 'waiting') return undefined;
    gaze.current?.();
    const timer = window.setInterval(() => { if (!document.hidden) gaze.current?.(); }, 900);
    return () => { window.clearInterval(timer); gaze.current?.(); };
  }, [mood]);

  // Sonno: dopo 45 s senza gesti e senza lavoro chiude gli occhi; il primo gesto lo sveglia.
  useEffect(() => {
    let timer = 0; let yawn = 0;
    const wake = () => {
      setAsleep(false); window.clearTimeout(timer); window.clearTimeout(yawn);
      const after = isNight() ? NIGHT_SLEEP_MS : SLEEP_AFTER_MS;
      // Qualche secondo prima di dormire sbadiglia, se è tranquillo.
      yawn = window.setTimeout(() => { if (calmRef.current && calmMotion()) play('yawn', 2_400); }, after - 5_000);
      timer = window.setTimeout(() => setAsleep(true), after);
    };
    wake();
    const events = ['pointermove', 'keydown', 'pointerdown', 'wheel'] as const;
    events.forEach((name) => window.addEventListener(name, wake, { passive: true }));
    return () => { window.clearTimeout(timer); window.clearTimeout(yawn); events.forEach((name) => window.removeEventListener(name, wake)); };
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

  // Vita da fermo: un gesto spontaneo ogni 8–18 s quando è tranquillo, sveglio e la scheda è visibile.
  const [act, setAct] = useState<Act | null>(null);
  const actTimer = useRef(0);
  const play = (name: Act, ms: number, say?: string) => {
    window.clearTimeout(actTimer.current);
    setAct(name);
    if (say) setBubble(say);
    actTimer.current = window.setTimeout(() => { setAct(null); actTimer.current = 0; if (say) setBubble(null); }, ms);
  };
  useEffect(() => () => window.clearTimeout(actTimer.current), []);
  const calm = mood === 'idle' && !asleep && !loved && !dragging;
  const calmRef = useRef(calm);
  calmRef.current = calm;
  useEffect(() => { if (!calm) { window.clearTimeout(actTimer.current); actTimer.current = 0; setAct((current) => (current === 'giggle' || current === 'dizzy' || current === 'startle' || current === 'wave' ? current : null)); } }, [calm]);
  useEffect(() => {
    let timer = 0; let lastAct = '';
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (calmRef.current && !document.hidden && calmMotion() && !actTimer.current) {
          const names = (Object.keys(IDLE_ACTS) as Array<keyof typeof IDLE_ACTS>).filter((name) => name !== lastAct);
          const name = names[Math.floor(Math.random() * names.length)];
          lastAct = name;
          if (name === 'look' || name === 'star') {
            // Lo sguardo percorre la scena: a sinistra, a destra, in alto (o segue la scia della stella).
            const box = root.current?.getBoundingClientRect();
            if (box) {
              const cx = box.left + box.width / 2; const cy = box.top + box.height / 2;
              const path = name === 'look' ? [[-160, 10], [160, -20], [0, -160]] : [[-140, -90], [-40, -110], [80, -100], [160, -60]];
              path.forEach(([x, y], index) => window.setTimeout(() => { look.current = { x: cx + x, y: cy + y }; gaze.current?.(); }, index * (IDLE_ACTS[name] / (path.length + 1))));
              window.setTimeout(() => { look.current = null; gaze.current?.(); }, IDLE_ACTS[name]);
            }
          }
          play(name, IDLE_ACTS[name]);
        }
        schedule();
      }, 8_000 + Math.random() * 10_000);
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);
  // Legge con te: quando scorri una risposta lunga, gli occhi percorrono tre righe del testo, da sinistra a destra,
  // come chi legge. Solo se è tranquillo, al massimo una volta ogni 9 s e mai con movimento ridotto.
  useEffect(() => {
    let last = 0; const timers: number[] = [];
    const onScroll = (event: Event) => {
      const box = event.target instanceof HTMLElement && event.target.matches('.stage > .scroll') ? event.target : null;
      const now = performance.now();
      if (!box || now - last < READ_GAP_MS || !calmRef.current || actTimer.current || !calmMotion() || box.scrollHeight < box.clientHeight * 2) return;
      last = now;
      const area = box.getBoundingClientRect();
      const left = area.left + area.width * .22; const right = area.right - area.width * .22;
      const lines = [.36, .5, .64].flatMap((row) => [{ x: left, y: area.top + area.height * row }, { x: right, y: area.top + area.height * row }]);
      lines.forEach((point, index) => timers.push(window.setTimeout(() => { look.current = point; gaze.current?.(); }, index * (READ_MS / lines.length))));
      timers.push(window.setTimeout(() => { look.current = null; gaze.current?.(); }, READ_MS));
      play('read', READ_MS);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => { document.removeEventListener('scroll', onScroll, { capture: true }); timers.forEach((timer) => window.clearTimeout(timer)); };
  }, []);

  // Saluto alla prima comparsa della sessione, in base all'ora.
  useEffect(() => {
    try { if (sessionStorage.getItem('nxs.companion.greeted')) return undefined; sessionStorage.setItem('nxs.companion.greeted', '1'); } catch { /* ok */ }
    const timer = window.setTimeout(() => play('wave', 2_200, GREETING()), 900);
    return () => window.clearTimeout(timer);
  }, []);

  // Sopra qualcosa che chiede una decisione ([data-nexo-avoid], es. la revisione di un'azione) Nexo si fa da parte:
  // quasi trasparente e attraversabile dai clic, senza saltare mentre la conversazione scorre.
  // Un solo controllo leggero (a ogni scorrimento o ridimensionamento, e ogni 700 ms a scheda visibile; mai durante
  // il trascinamento): resta nella finestra e fuori dalla casella anche quando questa si sposta (home → fondo), e si
  // fa da parte se sotto di lui compare una decisione.
  const [yielding, setYielding] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      if (drag.current || document.hidden) return;
      setPosition((current) => {
        const next = avoid(current);
        if (next.x === current.x && next.y === current.y) return current;
        setSettling(true);
        return next;
      });
      const me = root.current?.getBoundingClientRect();
      if (!me) return;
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
  useEffect(() => {
    if (!settling) return undefined;
    // Quanto dura l'assestamento, con un margine.
    const timer = window.setTimeout(() => setSettling(false), 620);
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
    const state = motion.current;
    if (state) { state.x.value = state.x.target = box.left; state.y.value = state.y.target = box.top; state.x.velocity = state.y.velocity = 0; }
    drag.current = { dx: event.clientX - box.left, dy: event.clientY - box.top, startX: event.clientX, startY: event.clientY, lastX: event.clientX, moved: false, turns: 0, way: 0 };
    // Svegliato di colpo: sobbalza.
    if (asleepRef.current && mood === 'idle') { setAsleep(false); if (calmMotion()) play('startle', 900, '!'); }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    if (!state.moved && Math.hypot(event.clientX - state.startX, event.clientY - state.startY) < 5) return;
    const physics = motion.current;
    if (!state.moved) { state.moved = true; setDragging(true); setLoved(false); setSettling(false); if (physics) physics.dragging = true; }
    // Scosso avanti e indietro: conta le inversioni di direzione (per il capogiro all'atterraggio).
    const way = Math.sign(event.clientX - state.lastX);
    if (way && Math.abs(event.clientX - state.lastX) > 5) { if (state.way && way !== state.way) state.turns += 1; state.way = way; }
    state.lastX = event.clientX;
    // Segue il dito con la molla FOLLOW; l'inclinazione nasce dalla sua velocità reale (niente tremolio evento per evento).
    const point = clampPoint({ x: event.clientX - state.dx, y: event.clientY - state.dy });
    if (physics) { physics.x.target = point.x; physics.y.target = point.y; physics.wake(); }
  };
  /** Fine trascinamento: la molla lascia andare (l'inclinazione oscilla fino a fermarsi) e la posizione diventa stato. */
  const release = (): Point => {
    const physics = motion.current;
    const point = physics ? clampPoint({ x: physics.x.target, y: physics.y.target }) : position;
    if (physics) { physics.dragging = false; physics.wake(); }
    return point;
  };
  /** Posa Nexo in `next`: l'ultimo tratto (ritardo della molla o uscita dalla casella) scivola con l'assestamento. */
  const settleAt = (next: Point) => {
    const node = root.current;
    // Prende subito il posto nuovo e ci scivola con una trasformazione: niente impaginazione a ogni fotogramma.
    if (node) {
      const from = node.getBoundingClientRect();
      node.style.left = `${next.x}px`; node.style.top = `${next.y}px`;
      const to = node.getBoundingClientRect();
      if (calmMotion()) node.animate([{ translate: `${from.left - to.left}px ${from.top - to.top}px` }, { translate: '0px 0px' }], { duration: 560, easing: springEase() });
    }
    setSettling(true);
    setPosition(next);
    try { localStorage.setItem(POSITION_KEY, JSON.stringify(next)); } catch { /* solo sessione */ }
  };
  const onPointerUp = () => {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    if (state.moved) {
      settleAt(avoid(release()));
      setDragging(false);
      kick('land');
      if (state.turns >= 6 && calmMotion()) play('dizzy', 2_200, 'Che giro…');
    } else {
      // Tre tocchi rapidi: solletico. Altrimenti una piroetta.
      const now = performance.now();
      taps.current = [...taps.current.filter((at) => now - at < 900), now];
      if (taps.current.length >= 3 && calmMotion()) { taps.current = []; play('giggle', 1_600, 'Ihih, solletico!'); }
      else kick('spin');
      setAsleep(false);
    }
  };
  // Tastiera: frecce per spostarlo (Maiusc = passo lungo), Invio/Spazio per farlo girare, Home per riportarlo a casa.
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 64 : 16;
    const delta: Record<string, Point> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } };
    if (delta[event.key]) {
      event.preventDefault();
      setSettling(true);
      setPosition((current) => {
        const next = avoid({ x: current.x + delta[event.key].x, y: current.y + delta[event.key].y });
        try { localStorage.setItem(POSITION_KEY, JSON.stringify(next)); } catch { /* solo sessione */ }
        return next;
      });
    } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); kick('spin'); setAsleep(false); }
    else if (event.key === 'Home') { event.preventDefault(); home(); }
    else if (event.key === 'Escape') (event.currentTarget as HTMLElement).blur();
  };
  const home = () => { setSettling(true); setPosition(avoid(homePosition())); try { localStorage.removeItem(POSITION_KEY); } catch { /* solo sessione */ } };
  // La rotella sopra Nexo fa scorrere la conversazione sotto di lui, come se non ci fosse.
  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => { document.querySelector<HTMLElement>('.stage > .scroll')?.scrollBy({ top: event.deltaY, left: 0 }); };

  const shownMood = asleep && mood === 'idle' ? 'sleep' : loved && mood === 'idle' ? 'love' : mood;
  useEffect(() => {
    const pace = PACE[shownMood] ?? { ring: 1, moon: 1 };
    easeSpeed(root.current, pace.ring, (_, effect) => effect.target?.classList.contains('companion-ring') === true);
    easeSpeed(root.current, pace.moon, (animation) => animation.animationName === 'companion-moon' || animation.animationName === 'nexo-mote');
  }, [shownMood]);
  return (
    <div ref={root} className="companion" data-mood={shownMood} data-dragging={dragging} data-settling={settling || undefined} data-yield={(yielding && !dragging) || undefined}
      data-side={position.x + SIZE / 2 > window.innerWidth / 2 ? 'left' : 'right'} data-bubble={position.y < 48 ? 'below' : undefined} style={{ left: position.x, top: position.y }}
      role="button" tabIndex={0} aria-roledescription="compagno animato" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Enter Home" data-act={act ?? undefined}
      aria-label={`${bubble ? `${bubble} ` : ''}${LABEL[mood]}${asleep && mood === 'idle' ? ', sta riposando' : ''}. Frecce per spostarlo, Invio per farlo girare, Home per riportarlo nell'angolo.`} onKeyDown={onKeyDown}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={() => { const moved = drag.current?.moved; drag.current = null; if (moved) settleAt(avoid(release())); setDragging(false); }}
      onPointerEnter={onEnter} onPointerLeave={onLeave} onDoubleClick={home} onWheel={onWheel}>
      <span className="companion-shadow" aria-hidden="true" />
      {bubble && <span key={bubble} className="companion-bubble" aria-hidden="true">{bubble}</span>}
      <div className="companion-tilt"><div className="companion-act"><div className="companion-float">
        <div className="companion-body">
          <div className="companion-pulse" ref={pulseNode} onAnimationEnd={(event) => { if (event.target === event.currentTarget) event.currentTarget.removeAttribute('data-pulse'); }}>
          <svg viewBox="0 0 64 64" width={SIZE} height={SIZE} aria-hidden="true">
            <defs>
              <radialGradient id="nexo-glow" cx="38%" cy="32%" r="72%">
                <stop offset="0" stopColor="var(--ice)" />
                <stop offset=".32" stopColor="var(--cyan)" />
                <stop offset="1" stopColor="color-mix(in oklab, var(--cyan) 26%, var(--ink))" />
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
            {/* Stelline che brillano dentro la sfera, ognuna col suo ritmo. */}
            <g className="companion-twinkle" clipPath="url(#nexo-clip)"><circle cx="22" cy="28" r=".7" /><circle cx="41" cy="36" r=".6" /><circle cx="35" cy="22" r=".5" /></g>
            <ellipse className="companion-shine" cx="26" cy="23" rx="5" ry="2.6" fill="var(--ice)" opacity=".55" transform="rotate(-24 26 23)" />
            <g ref={eyes} className="companion-eyes">
              <g className="companion-eye"><ellipse cx="26" cy="31" rx="2.6" ry="3.6" /><circle className="companion-glint" cx="27" cy="29.6" r=".9" /><path d="M23 31.5q3-3.5 6 0" /><path className="companion-lid" d="M23 31h6" /></g>
              <g className="companion-eye"><ellipse cx="38" cy="31" rx="2.6" ry="3.6" /><circle className="companion-glint" cx="39" cy="29.6" r=".9" /><path d="M35 31.5q3-3.5 6 0" /><path className="companion-lid" d="M35 31h6" /></g>
            </g>
            <g className="companion-cheeks"><ellipse cx="21.5" cy="36" rx="2.4" ry="1.3" /><ellipse cx="42.5" cy="36" rx="2.4" ry="1.3" /></g>
            <path className="companion-mouth" d="M28.5 38q3.5 2.6 7 0" />
            {/* Bocca che parla: si apre col livello reale della voce (--talk). */}
            <ellipse className="companion-talk" cx="32" cy="38.6" rx="3.2" ry="2.4" />
            {/* Luna in orbita lungo l'anello (offset-path ellittico): dietro la sfera si attenua. */}
            <circle className="companion-moon" r="2.2" fill="var(--ice)" />
            {/* Pulviscolo che gli gira intorno lentamente, su orbite diverse. */}
            <g className="companion-motes"><circle r=".9" /><circle r=".7" /><circle r="1.1" /></g>
            <g className="companion-sparks">{[0, 1, 2, 3, 4].map((index) => <circle key={index} cx="32" cy="32" r="1.4" style={{ '--a': `${index * 72}deg` } as CSSProperties} />)}</g>
          </svg>
          </div>
          <span className="companion-dots" aria-hidden="true"><i /><i /><i /></span>
          <span className="companion-zz" aria-hidden="true"><i>z</i><i>z</i><i>z</i></span>
          <span className="companion-hearts" aria-hidden="true"><i /><i /><i /></span>
          {act === 'hum' && <span className="companion-notes" aria-hidden="true"><i>♪</i><i>♫</i><i>♪</i></span>}
          {act === 'star' && <span className="companion-star" aria-hidden="true" />}
        </div>
      </div></div></div>
    </div>
  );
}
