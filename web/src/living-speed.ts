/**
 * @module web/living-speed
 * @description Cambia il passo di un'animazione continua senza farla saltare. Cambiare `animation-duration` ricalcola il punto
 * raggiunto e l'elemento scatta altrove; qui il punto resta e la velocità scivola da una all'altra.
 */
const EASE_MS = 420;
const running = new WeakMap<Animation, number>();

/** `pick` sceglie le animazioni (anche degli pseudo-elementi) dentro `root`; `rate` 1 è il passo scritto nel foglio di stile. */
export function easeSpeed(root: Element | null | undefined, rate: number, pick: (animation: CSSAnimation, effect: KeyframeEffect) => boolean = () => true) {
  if (!root?.getAnimations) return;
  for (const animation of root.getAnimations({ subtree: true }) as CSSAnimation[]) {
    if (!animation.animationName || !(animation.effect instanceof KeyframeEffect) || !pick(animation, animation.effect)) continue;
    cancelAnimationFrame(running.get(animation) ?? 0);
    const from = animation.playbackRate, start = performance.now();
    if (Math.abs(from - rate) < 0.01) continue;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / EASE_MS));
      animation.updatePlaybackRate(from + (rate - from) * t * t * (3 - 2 * t));
      if (t < 1) running.set(animation, requestAnimationFrame(step));
    };
    running.set(animation, requestAnimationFrame(step));
  }
}