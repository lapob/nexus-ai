/**
 * @module web/nexus-core
 * @description Nucleo NexusNXS condiviso e versionato: la matematica pura del respiro (scomposizione a onda,
 * fioritura, collasso, zoom), le energie degli stati, l'onda d'energia (tocco, invio, scrittura) e lo stato del server, l'aggancio
 * deterministico `?nxs-qa-time`. Nessuna dipendenza, nessun DOM: lo usano la web app, il desktop e il sito, che ne
 * tiene una copia generata (`.SITE/scripts/sync-nexus-core.mjs`) verificata per versione e impronta.
 * Il tempo qui è "ambiente" (0,8× il tempo reale): `ambientTime` converte i secondi reali.
 */

// #region 01 — Versione e costanti

/** Cambia a ogni modifica visibile della forma o del movimento (semver: major = forma diversa). */
export const NEXUS_CORE_VERSION = '1.2.0';

/** Un respiro in tempo ambiente: 11 unità = 13,75 s reali. */
export const CORE_BREATH_PERIOD = 11;
/** Velocità del tempo ambiente rispetto al tempo reale. */
export const CORE_BREATH_RATE = 0.8;

export type CoreState = 'idle' | 'listening' | 'thinking' | 'responding' | 'speaking' | 'error';
/** Energia di ogni stato: il nucleo la raggiunge per interpolazione, mai a salti. */
export const CORE_ENERGY: Readonly<Record<CoreState, number>> = { idle: 0.15, listening: 0.4, thinking: 0.6, responding: 1, speaking: 0.85, error: 0.35 };

export const ambientTime = (seconds: number) => seconds * CORE_BREATH_RATE;

// #endregion
// #region 02 — Respiro

const smoother = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/**
 * 0 = forma composta; verso +1 fiorisce (si disperde e si avvicina), verso −1 collassa in un cuore denso.
 * I cicli alternano fioritura e collasso; `stagger` sfasa ogni grano, così la forma si scompone a onda.
 * Vale 0 con pendenza nulla a ogni confine di ciclo (C²): l'alternanza non salta mai.
 */
export function coreBreath(ambient: number, stagger: number) {
  const cycle = ambient / CORE_BREATH_PERIOD - stagger;
  const index = Math.floor(cycle);
  const phase = cycle - index;
  // Composto → si scioglie (22%) → deriva libero → si ricompone piano (30%) → composto.
  const scatter = smoother((phase - 0.34) / 0.22) * (1 - smoother((phase - 0.66) / 0.3));
  return (index & 1) === 0 ? scatter : -scatter;
}

/**
 * Sposta un punto della forma (spazio unitario) lungo il respiro `b`: in fioritura i grani si espandono su un
 * flusso coerente (fumo, non tremolio), in collasso spiraleggiano verso il cuore. Scrive in `out`.
 */
export function breatheCorePoint(out: { x: number; y: number; z: number }, x: number, y: number, z: number, b: number, phase: number, depth: number, ambient: number) {
  const s = Math.abs(b);
  if (s < 1e-4) { out.x = x; out.y = y; out.z = z; return out; }
  const flow = Math.sin(x * 4.1 + ambient * 0.21 + phase) * 1.7 + Math.cos(y * 3.3 - ambient * 0.17) * 1.7;
  const fx = Math.cos(flow), fy = Math.sin(flow);
  if (b > 0) {
    const grow = 1 + 0.44 * s * (0.6 + 0.4 * depth);
    const c = Math.cos(0.38 * s), n = Math.sin(0.38 * s);
    out.x = (x * c - y * n) * grow + fx * 0.13 * s;
    out.y = (x * n + y * c) * grow + fy * 0.13 * s;
    out.z = z * grow + Math.sin(flow * 1.3 + phase) * 0.1 * s;
  } else {
    const shrink = 1 - 0.58 * s * (0.55 + 0.45 * depth);
    const c = Math.cos(-1.05 * s), n = Math.sin(-1.05 * s);
    out.x = (x * c - y * n) * shrink + fx * 0.035 * s;
    out.y = (x * n + y * c) * shrink + fy * 0.035 * s;
    out.z = z * shrink;
  }
  return out;
}

/** Zoom dell'intero nucleo, leggermente in anticipo sui grani, con un'inspirazione morbida. */
export function coreZoom(ambient: number) {
  return 1 + 0.1 * coreBreath(ambient, -0.03) + 0.018 * Math.sin((ambient * Math.PI * 2) / (CORE_BREATH_PERIOD / 3));
}

// #endregion
// #region 03 — Reazione: onda d'energia e stato del server

/**
 * Onda d'energia: il nucleo non segue più il puntatore. Un tocco, un invio o la scrittura fanno partire
 * dal cuore un'onda sferica che attraversa i grani, li solleva appena e li accende, poi si spegne.
 * Durata (s) di un'onda dal cuore al bordo.
 */
export const PULSE_DURATION = 1.6;
/** Raggio (spazio unitario del nucleo) da cui parte e a cui arriva il fronte d'onda. */
export const PULSE_FROM = 0.1;
export const PULSE_TO = 1.25;

/**
 * Onda `age` secondi dopo l'avvio con intensità `strength` (0..1): fronte che rallenta verso il bordo e
 * ampiezza che svanisce morbida. Nessuna onda fuori da [0, PULSE_DURATION].
 */
export function corePulse(age: number, strength: number) {
  if (!(age >= 0) || age >= PULSE_DURATION || !(strength > 0)) return { front: 0, amp: 0 };
  const t = age / PULSE_DURATION;
  const front = PULSE_FROM + (PULSE_TO - PULSE_FROM) * (1 - (1 - t) * (1 - t) * (1 - t));
  return { front, amp: Math.min(1, strength) * (1 - smoother(t)) };
}

/** Quanto l'onda tocca un grano a distanza `radius` dal cuore: picco sul fronte, nulla lontano. */
export function pulseLift(radius: number, front: number, amp: number) {
  if (!(amp > 0)) return 0;
  const d = radius - front;
  return amp * Math.exp(-d * d * 36);
}

/** Colore del nucleo: ciano vivo con il server raggiungibile, ardesia più spenta quando non risponde. */
export const CORE_TINT_ONLINE: readonly [number, number, number] = [0.29, 0.9, 0.91];
export const CORE_TINT_OFFLINE: readonly [number, number, number] = [0.46, 0.55, 0.64];

type Rgb = [number, number, number];

/** Tinta del nucleo per ogni accento dell'interfaccia (stessi colori di styles.css, resi luce). */
export const CORE_ACCENT_TINT: Readonly<Record<'cyan' | 'violet' | 'aurora' | 'solar', readonly [number, number, number]>> = {
  cyan: CORE_TINT_ONLINE,
  violet: [0.66, 0.61, 1],
  aurora: [0.44, 0.94, 0.69],
  solar: [1, 0.77, 0.42]
};

/** Periodo (s) della deriva di colore dei temi stagionali: lenta, mai un lampeggio. */
export const CORE_DRIFT_PERIOD = 36;

/**
 * Tavolozza animata: `base` e, se presente, `drift` verso cui il colore scivola e torna con periodo
 * CORE_DRIFT_PERIOD, per un tratto `depth` (0..1). Fermo (movimento ridotto, istante QA) resta su `base`.
 */
export type CorePalette = { base: Rgb; drift: Rgb | null; depth: number };

/** Tavolozza del tema stagionale: d'inverno sfuma verso la nebulosa, nelle feste è un'aurora piena. */
export function seasonPalette(accent: keyof typeof CORE_ACCENT_TINT, festive: boolean): CorePalette {
  if (festive) return { base: [...CORE_ACCENT_TINT.aurora], drift: [...CORE_ACCENT_TINT.violet], depth: 1 };
  const next = { cyan: 'violet', aurora: 'cyan', solar: 'aurora', violet: 'solar' } as const;
  return { base: [...CORE_ACCENT_TINT[accent]], drift: [...CORE_ACCENT_TINT[next[accent]]], depth: 0.35 };
}

/** Colore di una tavolozza all'istante `time` (s): base ↔ drift con un'onda coseno morbida. */
export function paletteTint(palette: CorePalette, time: number, still = false): Rgb {
  if (!palette.drift || still || !(palette.depth > 0)) return [...palette.base];
  const k = palette.depth * (0.5 - 0.5 * Math.cos((time / CORE_DRIFT_PERIOD) * Math.PI * 2));
  return palette.base.map((value, index) => value + ((palette.drift as Rgb)[index] - value) * k) as Rgb;
}

/** `offline` 0..1 (interpolato dall'host): tinta e luminosità del nucleo; `online` è la tinta dell'accento. */
export function coreMood(offline: number, online: readonly [number, number, number] = CORE_TINT_ONLINE) {
  const k = Math.max(0, Math.min(1, offline));
  const tint = online.map((value, index) => value + (CORE_TINT_OFFLINE[index] - value) * k) as Rgb;
  return { tint, glow: 1 - 0.42 * k, energyCap: 1 - 0.55 * k };
}

// #endregion
// #region 04 — Aggancio deterministico per la regressione visiva

/**
 * `?nxs-qa-time=<secondi reali>` (alias `?nxs-still`): il nucleo disegna un solo istante fisso, con energia già
 * assestata e nessuna reazione al puntatore. `null` se l'aggancio non c'è o non è un numero finito ≥ 0.
 */
export function qaTime(search: string): number | null {
  const query = new URLSearchParams(search);
  const raw = query.get('nxs-qa-time') ?? query.get('nxs-still');
  if (raw === null) return null;
  const value = raw === '' ? 0 : Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

// #endregion
