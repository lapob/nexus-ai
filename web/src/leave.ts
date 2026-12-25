/**
 * @module web/leave
 * @description Uscita abbinata all'azione, uguale ovunque: ciò che si toglie scivola via (o si raccoglie su sé stesso),
 * un elemento dopo l'altro, poi il suo posto si chiude e solo allora il dato sparisce davvero. Rispetta la riduzione
 * del movimento e non lascia mai un'azione in sospeso, nemmeno con la scheda in secondo piano.
 */
const STEP = 32; // distacco tra un elemento e il successivo
const MAX_WAVE = 8; // oltre, gli elementi partono insieme: una lista lunga non fa aspettare
const busy = new WeakSet<Element>();

/** L'impostazione dell'app vince su quella del sistema. */
export const still = () => document.documentElement.dataset.motion === 'reduced'
  || (document.documentElement.dataset.motion !== 'full' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

export async function leave(targets: Iterable<Element | null | undefined>, done: () => void, how: 'slide' | 'shrink' = 'slide') {
  const elements = [...targets].filter((item): item is HTMLElement => item instanceof HTMLElement && item.isConnected);
  if (elements.some((item) => busy.has(item))) return;
  if (!elements.length || typeof elements[0].animate !== 'function' || still()) { done(); return; }
  const runs = elements.flatMap((item, index) => {
    busy.add(item);
    const delay = Math.min(index, MAX_WAVE) * STEP;
    const away = item.animate(how === 'slide'
      ? [{ translate: '0', opacity: 1 }, { translate: '28px', opacity: 0 }]
      : [{ scale: '1', opacity: 1 }, { scale: '.82', opacity: 0 }],
    { duration: 170, delay, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' });
    if (how === 'shrink') return [away];
    const style = getComputedStyle(item);
    item.style.overflow = 'clip';
    const full = { height: `${item.offsetHeight}px`, minHeight: '0', paddingBlock: style.paddingBlock, marginBlock: style.marginBlock };
    return [away, item.animate([full, { height: '0', minHeight: '0', paddingBlock: '0', marginBlock: '0' }],
      { duration: 200, delay: delay + 110, easing: 'cubic-bezier(.2, 0, 0, 1)', fill: 'forwards' })];
  });
  const longest = 340 + Math.min(elements.length, MAX_WAVE) * STEP;
  await Promise.race([Promise.allSettled(runs.map((run) => run.finished)), new Promise((resolve) => setTimeout(resolve, longest + 120))]);
  done();
  // Se il dato non è sparito (azione rifiutata), l'elemento torna com'era.
  requestAnimationFrame(() => { for (const run of runs) run.cancel(); for (const item of elements) { item.style.overflow = ''; busy.delete(item); } });
}