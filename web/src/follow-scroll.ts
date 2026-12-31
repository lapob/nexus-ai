/**
 * @module web/follow-scroll
 * @description Decide se la conversazione resta agganciata al fondo mentre arriva la risposta. Rotella fluida e
 * inerzia del touch muovono a piccoli passi: il primo passo verso l'alto resta a pochi pixel dal fondo, e la vecchia
 * regola («vicino al fondo = agganciato») riportava giù a ogni token. Qui conta la direzione e l'intenzione.
 */

/** Finestra in cui un gesto verso l'alto (rotella, dito, tasti, barra) prevale sulla vicinanza al fondo. */
export const UP_GESTURE_WINDOW_MS = 900;
/** Distanza dal fondo entro cui si considera «in fondo». */
export const BOTTOM_EPSILON_PX = 12;

export type FollowInput = {
  stuck: boolean;
  previousTop: number;
  top: number;
  distance: number;
  sinceUpGestureMs: number;
  /** L'ultimo gesto saliva: chi rilegge resta dov'è anche se la pagina, accorciandosi, porta il fondo da lui. */
  goingUp: boolean;
};

/** Nuovo stato di aggancio dopo un evento di scorrimento. */
export function nextFollowState({ stuck, previousTop, top, distance, sinceUpGestureMs, goingUp }: FollowInput): boolean {
  const movedUp = top < previousTop - 1;
  const movedDown = top > previousTop + 1;
  const recentUp = sinceUpGestureMs < UP_GESTURE_WINDOW_MS;
  if (movedUp && recentUp) return false;
  if (distance < BOTTOM_EPSILON_PX && (stuck ? movedDown || !recentUp : !goingUp && (movedDown || !recentUp))) return true;
  return stuck;
}

/** Tempo in cui la pagina recupera circa due terzi della distanza dal fondo. */
const GLIDE_MS = 90;

/** Un passo verso il fondo: da lontano la strada si accorcia, così anche una chat lunghissima arriva subito. */
export function nextGlide(at: number, end: number, elapsedMs: number, longest: number): number {
  const from = Math.max(at, end - longest);
  const next = from + (end - from) * (1 - Math.exp(-elapsedMs / GLIDE_MS));
  return end - next < .6 ? end : next;
}

export interface Follower { readonly element: HTMLElement; follow(smooth: boolean): void; stop(): void }

/** Accompagna la pagina al fondo riga dopo riga invece di farla saltare; si ferma da sola appena arriva o se `stuck` cade. */
export function createFollower(element: HTMLElement, stuck: () => boolean): Follower {
  let frame = 0; let last = 0; let at = 0;
  const end = () => element.scrollHeight - element.clientHeight;
  const tick = (now: number) => {
    frame = 0;
    if (!stuck()) return;
    // Spostata da altri: si riparte da dove si trova davvero.
    if (Math.abs(element.scrollTop - at) > 2) at = element.scrollTop;
    at = nextGlide(at, end(), Math.min(50, Math.max(1, now - last)), element.clientHeight);
    last = now;
    element.scrollTop = at;
    if (at < end() - .5) frame = requestAnimationFrame(tick);
  };
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };
  return {
    element,
    follow(smooth) {
      if (!smooth || document.visibilityState === 'hidden') { stop(); element.scrollTop = element.scrollHeight; return; }
      if (frame) return;
      at = element.scrollTop;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    },
    stop
  };
}