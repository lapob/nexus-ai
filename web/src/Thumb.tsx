/**
 * @module web/Thumb
 * @description Cursore di una scelta: passando a un'altra voce scorre dalla posizione di prima, invece di saltare.
 * Usa le animazioni native del browser (solo `transform`) e rispetta la riduzione del movimento.
 */
import { useLayoutEffect, useRef } from 'react';
import { still } from './leave';

const left = new Map<string, { box: DOMRect; at: number }>();
const SAME_CHANGE_MS = 100; // oltre, il gruppo si è chiuso e riaperto: nessuno scorrimento

export function Thumb({ group, className }: { group: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const from = left.get(group);
    left.delete(group);
    const to = element.getBoundingClientRect();
    if (from && performance.now() - from.at < SAME_CHANGE_MS && to.width && to.height && !still() && typeof element.animate === 'function') {
      element.animate([
        { transformOrigin: '0 0', transform: `translate(${from.box.x - to.x}px, ${from.box.y - to.y}px) scale(${from.box.width / to.width}, ${from.box.height / to.height})` },
        { transformOrigin: '0 0', transform: 'none' }
      ], { duration: 300, easing: 'cubic-bezier(.2, 0, 0, 1)' });
    }
    return () => { left.set(group, { box: element.getBoundingClientRect(), at: performance.now() }); };
  }, [group]);
  return <span ref={ref} className={className} />;
}
