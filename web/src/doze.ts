/**
 * @module web/doze
 * @description Pagina aperta ma nessuno la usa: dopo un po' il cielo rallenta e si ferma, e il processore torna libero. Al primo
 * gesto riparte da dov'era. Il tempo del nucleo è lo stesso per la pagina e per il suo motore, quindi restano allineati.
 */

/** Senza gesti per questo tempo ci si riposa; con la finestra in secondo piano molto prima. */
export const AWAKE_MS = 60_000;
export const ASIDE_MS = 12_000;
const SLOW_MS = 2_400;
const RISE_MS = 700;

/** Orologio che si può rallentare fino a fermarlo: stessi comandi, stesso tempo ovunque. Istanti in millisecondi assoluti. */
export function livingClock(startedAt: number) {
  let base = 0, from = 1, to = 1, at = startedAt, span = 1;
  const part = (now: number) => Math.min(1, Math.max(0, (now - at) / span));
  const time = (now: number) => {
    const done = part(now);
    return base + span * (from * done + (to - from) * done * done / 2) + Math.max(0, now - at - span) * to;
  };
  const pace = (now: number) => from + (to - from) * part(now);
  return {
    time, pace,
    turn(awake: boolean, now: number) {
      const goal = awake ? 1 : 0;
      if (goal === to) return;
      [base, from, at, to, span] = [time(now), pace(now), now, goal, awake ? RISE_MS : SLOW_MS];
    },
    stopped: (now: number) => to === 0 && now - at >= span
  };
}

/** Chiama `turn(false)` quando la pagina resta sola, `turn(true)` al primo gesto. `busy` la tiene sveglia. */
export function watchPresence(turn: (awake: boolean) => void, busy: () => boolean): () => void {
  let awake = true, last = performance.now(), timer = 0;
  let resting: Animation[] = [];
  const settle = () => {
    const wait = document.hasFocus() ? AWAKE_MS : ASIDE_MS, left = last + wait - performance.now();
    if (busy()) last = performance.now();
    if (left > 0 || busy()) { timer = window.setTimeout(settle, Math.max(1_000, Math.min(left > 0 ? left : wait, 15_000))); return; }
    awake = false; timer = 0;
    turn(false);
    resting = document.getAnimations().filter((animation) => animation.playState === 'running' && animation.effect?.getComputedTiming().iterations === Infinity);
    for (const animation of resting) animation.pause();
  };
  const stir = () => {
    last = performance.now();
    if (awake) return;
    awake = true;
    for (const animation of resting) if (animation.playState === 'paused') animation.play();
    resting = [];
    turn(true);
    timer = window.setTimeout(settle, 5_000);
  };
  const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'focus', 'nxs-stir'];
  for (const name of events) window.addEventListener(name, stir, { passive: true, capture: true });
  timer = window.setTimeout(settle, ASIDE_MS);
  return () => { window.clearTimeout(timer); for (const name of events) window.removeEventListener(name, stir, { capture: true }); };
}