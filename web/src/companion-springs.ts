/**
 * @module web/companion-springs
 * Molle fisiche per Nexo: ogni valore (sguardo, posizione nel trascinamento, inclinazione) insegue il suo obiettivo
 * con accelerazione e frenata naturali invece di saltare o scorrere in modo lineare. Un unico ciclo di fotogrammi,
 * attivo solo finché qualcosa si muove; con movimento ridotto i valori arrivano subito all'obiettivo.
 */

export type Spring = { value: number; velocity: number; target: number };
/** Rigidità (quanto tira verso l'obiettivo) e smorzamento (1 = arriva senza oscillare, < 1 = un piccolo rimbalzo). */
export type SpringTune = { stiffness: number; damping: number };

export const spring = (value = 0): Spring => ({ value, velocity: 0, target: value });

/** Sguardo: rapido ma morbido, con un accenno di assestamento come un occhio vero. */
export const EYE: SpringTune = { stiffness: 190, damping: .78 };
/** Trascinamento: segue il dito con un filo di ritardo, come un oggetto con un po' di peso. */
export const FOLLOW: SpringTune = { stiffness: 620, damping: .92 };
/** Inclinazione: oscilla come un pendolo leggero quando lo lasci andare. */
export const SWAY: SpringTune = { stiffness: 150, damping: .5 };

const STEP = 1 / 120;
const EPSILON = .02;

/** Avanza la molla di `dt` secondi (a passi piccoli, stabile anche dopo un fotogramma lento). Vero quando è ferma. */
export function stepSpring(state: Spring, dt: number, tune: SpringTune): boolean {
  const omega = Math.sqrt(tune.stiffness);
  for (let left = Math.min(dt, .064); left > 0; left -= STEP) {
    const h = Math.min(left, STEP);
    const force = (state.target - state.value) * tune.stiffness - state.velocity * 2 * tune.damping * omega;
    state.velocity += force * h;
    state.value += state.velocity * h;
  }
  if (Math.abs(state.target - state.value) < EPSILON && Math.abs(state.velocity) < EPSILON) {
    state.value = state.target; state.velocity = 0; return true;
  }
  return false;
}

/** Inclinazione in gradi dalla velocità orizzontale (px/s): si piega nella direzione del moto, mai oltre ±18°. */
export const leanFromVelocity = (velocity: number) => Math.max(-18, Math.min(18, velocity * .022));

export type CompanionMotion = {
  eyeX: Spring; eyeY: Spring; x: Spring; y: Spring; tilt: Spring;
  dragging: boolean;
  /** Avvia il ciclo se è fermo (chiamalo dopo aver cambiato un obiettivo). */
  wake(): void;
  stop(): void;
};

type Paint = (motion: CompanionMotion) => void;

export function createCompanionMotion(paint: Paint, reduced: () => boolean): CompanionMotion {
  let frame = 0; let last = 0;
  const motion: CompanionMotion = {
    eyeX: spring(), eyeY: spring(), x: spring(), y: spring(), tilt: spring(), dragging: false,
    wake() { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } },
    stop() { if (frame) cancelAnimationFrame(frame); frame = 0; },
  };
  const all = [motion.eyeX, motion.eyeY, motion.x, motion.y, motion.tilt];
  function tick(now: number) {
    const dt = Math.max(0, (now - last) / 1000); last = now;
    if (reduced()) {
      for (const item of all) { item.value = item.target; item.velocity = 0; }
      motion.tilt.value = motion.tilt.target = 0;
      paint(motion); frame = 0; return;
    }
    let still = stepSpring(motion.eyeX, dt, EYE);
    still = stepSpring(motion.eyeY, dt, EYE) && still;
    if (motion.dragging) {
      still = stepSpring(motion.x, dt, FOLLOW) && still;
      still = stepSpring(motion.y, dt, FOLLOW) && still;
    }
    motion.tilt.target = motion.dragging ? leanFromVelocity(motion.x.velocity) : 0;
    still = stepSpring(motion.tilt, dt, SWAY) && still;
    paint(motion);
    frame = still && !motion.dragging ? 0 : requestAnimationFrame(tick);
  }
  return motion;
}
