/**
 * @module web/icon-motion
 * @description Icone vive: un solo motore racconta l'azione del controllo che si sfiora, si tocca o si raggiunge da tastiera.
 * Tre regole contro lo sfarfallio: ogni gesto parte e torna alla posa di riposo, non viene mai interrotto a metà quando
 * il puntatore esce, e non riparte finché non è finito. Caricato a parte: non pesa sull'avvio.
 */
import { DEFAULT_GESTURE, framesFor, ICON_GESTURES, STILL } from './icon-gestures';
import { greetWave } from './live-motion';

const CONTROL = 'button:not(:disabled), a[href], [role="option"]';
const playing = new WeakSet<Element>();

function play(icon: SVGElement) {
  const name = icon.dataset.icon ?? '';
  if (STILL.has(name) || playing.has(icon)) return;
  const runs: Promise<unknown>[] = [];
  if (name === 'voice') runs.push(greetWave(icon));
  else for (const [part, poses, duration = 600, delay = 0, origin] of ICON_GESTURES[name] ?? DEFAULT_GESTURE) {
    const targets = part === 'all' ? [icon] : part.map((index) => icon.children[index]);
    for (const target of targets) if (target) runs.push(target.animate(framesFor(poses, origin), { duration, delay }).finished);
  }
  playing.add(icon);
  void Promise.allSettled(runs).then(() => playing.delete(icon));
}

export function installIconMotion(root: Document = document) {
  if (typeof Element.prototype.animate !== 'function') return () => {};
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const act = (event: Event) => {
    if (reduced.matches || root.documentElement.dataset.motion === 'reduced' || !(event.target instanceof Element)) return;
    const control = event.target.closest(CONTROL);
    if (!control) return;
    // Muoversi dentro lo stesso controllo non è un nuovo gesto.
    if (event.type === 'pointerover' && (event as PointerEvent).relatedTarget instanceof Node && control.contains((event as PointerEvent).relatedTarget as Node)) return;
    if (event.type === 'focusin' && !control.matches(':focus-visible')) return;
    const icon = control.querySelector<SVGElement>('svg[data-icon]');
    if (icon) play(icon);
  };
  const kinds = ['pointerover', 'pointerdown', 'focusin'] as const;
  for (const kind of kinds) root.addEventListener(kind, act, { capture: true, passive: true });
  return () => { for (const kind of kinds) root.removeEventListener(kind, act, { capture: true }); };
}
