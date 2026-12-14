/**
 * @module web/live-motion
 * @description Barre della voce live: a ogni fotogramma il livello reale (microfono o audio) diventa `--lv` (0–1) sulla
 * pillola, con salita rapida e discesa morbida. Caricato solo quando la voce live si apre: fuori dal modulo d'ingresso.
 */
export function trackVoiceLevel(target: () => HTMLElement | null, level: { readonly current: number }): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  let frame = 0; let smooth = 0;
  const tick = () => {
    const value = Math.min(1, Math.max(0, Number(level.current) || 0) * 2.4);
    smooth += (value - smooth) * (value > smooth ? .5 : .18);
    target()?.style.setProperty('--lv', smooth.toFixed(3));
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

/** Punto da cui si apre (o su cui si richiude) il portale della voce live, relativo allo stage: centro dell'elemento. */
export function placeLiveOrigin(selector: string) {
  const stage = document.querySelector<HTMLElement>('.stage');
  if (!stage) return;
  const area = stage.getBoundingClientRect();
  const box = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
  stage.style.setProperty('--live-x', `${Math.round(box ? box.left + box.width / 2 - area.left : area.width / 2)}px`);
  stage.style.setProperty('--live-y', `${Math.round(box ? box.top + box.height / 2 - area.top : area.height - 48)}px`);
}