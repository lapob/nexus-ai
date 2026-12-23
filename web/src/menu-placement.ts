/**
 * @module web/menu-placement
 * @description Dove si apre un menu agganciato alla casella del messaggio. Nella home preferisce scendere, in
 * conversazione salire, ma decide lo spazio vero: se dal lato preferito non entra e dall'altro ce n'è di più cambia
 * lato, e non è mai più alto dello spazio che ha (dentro si scorre). Vale anche mentre la finestra si ridimensiona.
 */
import { useLayoutEffect, type RefObject } from 'react';

const GAP = 10;
const MARGIN = 10;
const MIN_HEIGHT = 112;

export interface MenuRoom { side: 'up' | 'down'; maxHeight: number }

/** Lato e altezza massima per un menu alto `wanted` accanto a `anchor`, tra i bordi visibili `top` e `bottom`. */
export function menuRoom(anchor: { top: number; bottom: number }, bounds: { top: number; bottom: number }, wanted: number, prefersDown: boolean): MenuRoom {
  const below = bounds.bottom - anchor.bottom - GAP - MARGIN;
  const above = anchor.top - bounds.top - GAP - MARGIN;
  const [first, second] = prefersDown ? [below, above] : [above, below];
  const down = (first >= wanted || first >= second) === prefersDown;
  return { side: down ? 'down' : 'up', maxHeight: Math.max(MIN_HEIGHT, Math.floor(down ? below : above)) };
}

/** Applica {@link menuRoom} al menu `selector` dentro `root` finché è aperto. */
export function useMenuPlacement(open: boolean, root: RefObject<HTMLElement | null>, selector: string, tallest = Infinity) {
  useLayoutEffect(() => {
    const anchor = root.current;
    const menu = open ? anchor?.querySelector<HTMLElement>(selector) : null;
    if (!anchor || !menu) return;
    const fit = () => {
      const stage = anchor.closest('.stage')?.getBoundingClientRect();
      const bar = document.querySelector('.topbar')?.getBoundingClientRect();
      const bounds = { top: Math.max(0, stage?.top ?? 0, bar?.bottom ?? 0), bottom: window.visualViewport?.height ?? window.innerHeight };
      const room = menuRoom(anchor.getBoundingClientRect(), bounds, Math.min(menu.scrollHeight + 2, tallest), Boolean(anchor.closest("[data-home='true']")));
      menu.dataset.side = room.side;
      menu.style.maxHeight = `${Math.min(room.maxHeight, tallest)}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(anchor);
    watch.observe(menu);
    window.addEventListener('resize', fit);
    return () => { watch.disconnect(); window.removeEventListener('resize', fit); };
  }, [open, root, selector, tallest]);
}
