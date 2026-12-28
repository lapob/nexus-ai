/**
 * @module web/nexus-core
 * @description Nucleo NexusNXS condiviso e versionato: la materia di stelle e la sua posa (sfera, galassia, polvere in
 * orbita), la matematica pura del respiro (scomposizione a onda, fioritura, collasso, zoom), le energie degli stati, l'onda d'energia (tocco, invio, scrittura) e lo stato del server, l'aggancio
 * deterministico `?nxs-qa-time`. Nessuna dipendenza, nessun DOM: lo usano la web app, il desktop e il sito, che ne
 * tiene una copia generata (`.SITE/scripts/sync-nexus-core.mjs`) verificata per versione e impronta.
 * Il tempo qui è "ambiente" (0,8× il tempo reale): `ambientTime` converte i secondi reali.
 */

// #region 01 — Versione e costanti

/** Cambia a ogni modifica visibile della forma o del movimento (semver: major = forma diversa). */
export const NEXUS_CORE_VERSION = '3.0.0';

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
// #region 03 — Materia di stelle

/**
 * Un solo corpo ovunque (web, desktop, sito, telefono, orologio): stelle su una sfera, un cuore denso e due bracci di polvere
 * che le girano attorno. Ascolta e parla increspandosi, e pensando si apre in una galassia. Unità: raggio della sfera = 1.
 * Ogni piattaforma usa le stesse formule con il numero di stelle che regge (StarBody.java, CORE_STAR_WGSL).
 */
export type CoreKind = 'body' | 'dust' | 'heart';
/** Posto sulla sfera (x, y, z) e nella galassia o nel disco (raggio, angolo, altezza); tinta 0 bianca, 1 accento, 2 blu, 3 viola. */
export type CoreStar = { kind: CoreKind; seed: number; tint: number; x: number; y: number; z: number; far: number; arm: number; high: number };
/** Quanto è galassia, forza della voce, quanto l'onda corre verso fuori (parla) invece di entrare (ascolta), giro compiuto. */
export type CorePose = { open: number; voice: number; out: number; spun: number };

const TURN = Math.PI * 2;
const frac = (value: number) => value - Math.floor(value);

export function coreStar(kind: CoreKind, index: number, count: number): CoreStar {
  // Il quadrato rompe la trama: con i soli multipli le stelle si metterebbero in fila come i denti di un pettine.
  const e0 = frac(index * 0.7548776662), e1 = frac(index * 0.569840291 + (index % 251) ** 2 * 0.0618034), e2 = frac(index * 0.381966 + (index % 241) ** 2 * 0.0437), roll = frac(index * 0.1414213 + 0.3);
  const high = 1 - 2 * (index + 0.5) / count, wide = Math.sqrt(1 - high * high), angle = 2.39996323 * index;
  const star: CoreStar = { kind, seed: e0, tint: roll < 0.24 ? 0 : roll < 0.68 ? 1 : roll < 0.92 ? 2 : 3, x: 0, y: 0, z: 0, far: 0, arm: 0, high: 0 };
  if (kind === 'dust') {
    // I due bracci del marchio, che si aprono e si assottigliano; una stella su sei resta sparsa tutt'attorno.
    const veil = index % 6 === 0;
    star.far = veil ? 1.2 + 0.4 * e1 : 1.24 + 0.42 * e0 + (e1 - 0.5) * 0.24 * (1 - 0.85 * e0);
    star.arm = veil ? TURN * e0 : (index % 2) * Math.PI + 2.5 * e0 ** 1.25 + (e2 - 0.5) * 0.34;
    star.high = (e2 - 0.5) * 0.03;
    return star;
  }
  const shell = kind === 'heart' ? 0.02 + 0.3 * e1 * e1 : index % 6 === 0 ? 0.62 + 0.3 * e1 : 0.95 + 0.07 * e1;
  star.x = Math.cos(angle) * wide * shell; star.y = high * shell; star.z = Math.sin(angle) * wide * shell;
  star.far = kind === 'heart' ? shell : 0.2 + 0.95 * e1 ** 0.9;
  // Due bracci a spirale e, tra l'uno e l'altro, un velo di stelle sparse.
  star.arm = kind === 'heart' ? angle : index % 5 === 0 ? TURN * e0 : (index % 2) * Math.PI - 2.2 * Math.log(star.far / 0.2) + (e0 + e2 - 1) * 0.8;
  star.high = (e0 - e2) * 0.1 * (1.3 - star.far);
  return star;
}

/** Porta una stella al suo posto all'istante `time` (s reali); `b` è il suo respiro. Scrive in `out`, con `wave` la luce della voce. */
export function placeStar(out: { x: number; y: number; z: number; wave: number }, star: CoreStar, time: number, b: number, pose: CorePose) {
  const { open, voice, out: outward, spun } = pose;
  let { x, y, z } = star;
  if (star.kind === 'dust') {
    // I bracci girano interi: con velocità diverse si arrotolerebbero fino a sparire. La voce solleva la polvere e ne muove la luce.
    const angle = star.arm - time * 0.28;
    out.wave = Math.sin(star.far * 10 + time * 7 * (1 - 2 * outward)) * voice;
    const far = star.far * (1 + 0.05 * out.wave), lean = 0.36 * (1 - open);
    x = Math.cos(angle) * far; z = Math.sin(angle) * far;
    y = star.high + 0.11 * voice * Math.sin(angle * 5 + time * 4.2) * Math.sin(angle * 2 - time * 1.7);
    breatheCorePoint(out, x, y, z, b * 0.6, star.seed * TURN, star.seed, ambientTime(time));
    x = out.x * Math.cos(lean) - out.y * Math.sin(lean); y = out.x * Math.sin(lean) + out.y * Math.cos(lean); z = out.z;
  } else {
    const ripple = Math.sin(y * 5.5 + time * 3.1) * Math.sin(x * 4.5 - time * 2.3) * (1 - outward) + Math.sin((Math.abs(y) + 0.4 * z) * 8 - time * 7.5) * outward;
    out.wave = ripple * voice;
    const swell = 1 + 0.018 * Math.sin(time * 1.3 + y * 3) + (0.05 + 0.11 * ripple) * voice;
    breatheCorePoint(out, x, y, z, b, star.seed * TURN, star.seed, ambientTime(time));
    const angle = star.arm - time * 0.7;
    x = out.x * swell + (Math.cos(angle) * star.far - out.x * swell) * open;
    y = out.y * swell + (star.high - out.y * swell) * open;
    z = out.z * swell + (Math.sin(angle) * star.far - out.z * swell) * open;
  }
  // Tutto il corpo gira su sé stesso e si inclina: di più quando è galassia, e sempre nei bracci, che si mostrano di faccia.
  const cos = Math.cos(spun), sin = Math.sin(spun), tilt = star.kind === 'dust' ? 0.86 + 0.24 * open : 0.38 + 0.72 * open, up = Math.cos(tilt), down = Math.sin(tilt);
  const turned = star.kind === 'dust' ? z : z * cos - x * sin;
  if (star.kind !== 'dust') x = x * cos + z * sin;
  out.x = x; out.y = y * up - turned * down;
  // I bracci restano quasi in piano: con tutta la prospettiva quello dietro finirebbe dentro la sfera.
  out.z = (y * down + turned * up) * (star.kind === 'dust' ? 0.3 : 1);
  return out;
}

const COOL_BLUE: Rgb = [0.3, 0.5, 1], COOL_VIOLET: Rgb = [0.6, 0.42, 1];
/** Colori delle quattro tinte a partire dall'accento; `cool` (0–1) è quanto il blu e il viola si staccano da esso. */
export function coreTints(tint: readonly number[], cool: number): [Rgb, Rgb, Rgb, Rgb] {
  const toward = (goal: Rgb) => tint.map((value, index) => value + (goal[index] - value) * 0.88 * cool) as Rgb;
  return [[0.92, 1, 1], [...tint] as Rgb, toward(COOL_BLUE), toward(COOL_VIOLET)];
}

// #endregion
// #region 04 — Reazione: onda d'energia e stato del server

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

/** `offline` 0..1 (interpolato dall'host): tinta, luminosità e ricchezza di colori del nucleo; `online` è la tinta dell'accento. */
export function coreMood(offline: number, online: readonly [number, number, number] = CORE_TINT_ONLINE) {
  const k = Math.max(0, Math.min(1, offline));
  const tint = online.map((value, index) => value + (CORE_TINT_OFFLINE[index] - value) * k) as Rgb;
  // Con un accento caldo il blu e il viola stonerebbero: restano vicini a lui.
  const cool = (1 - k) * (1 - Math.min(1, Math.max(0, (online[0] - online[2]) * 1.5)));
  return { tint, glow: 1 - 0.42 * k, energyCap: 1 - 0.55 * k, cool };
}

// #endregion
// #region 05 — Aggancio deterministico per la regressione visiva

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
