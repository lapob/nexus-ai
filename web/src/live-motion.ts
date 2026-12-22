/**
 * @module web/live-motion
 * @description Voce viva: l'onda di VoiceWave segue il livello reale (microfono o audio). Il suono nasce al centro e si
 * propaga ai lati; ogni stato ha il proprio ritmo e passa all'altro senza scatti. Il microfono della casella riceve il livello come `--lv` (0–1).
 * Caricato a parte: fuori dal modulo d'ingresso.
 */
import { barHeight, REST_WAVE, WAVE_MIDDLE } from './voice-shape';

// #region Disegno
function draw(bars: ArrayLike<Element>, heights: readonly number[]) {
  for (let index = 0; index < heights.length; index += 1) {
    bars[index]?.setAttribute('y1', (WAVE_MIDDLE - heights[index] / 2).toFixed(2));
    bars[index]?.setAttribute('y2', (WAVE_MIDDLE + heights[index] / 2).toFixed(2));
  }
}
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduced';
/** Avvicinamento morbido indipendente dalla frequenza dello schermo. */
const ease = (elapsed: number, constant: number) => 1 - Math.exp(-elapsed / constant);
// #endregion

// #region Riproduzione
/** Segue il livello finché serve: se il contenitore ha un'onda la anima secondo `data-state`, altrimenti gli scrive `--lv`. */
export function trackVoiceLevel(target: () => HTMLElement | null, level: { readonly current: number }): () => void {
  if (calm()) return () => {};
  let frame = 0; let last = 0;
  const rings = [0, 0, 0];
  const heights = [...REST_WAVE];
  const tick = (now: number) => {
    const elapsed = last ? Math.min(100, now - last) : 16;
    last = now;
    // Curva percettiva: anche una voce a volume normale muove bene l'onda, il grido non la satura.
    const value = Math.min(1, Math.max(0, Number(level.current) || 0) * 2.4) ** .62;
    rings[0] += (value - rings[0]) * ease(elapsed, value > rings[0] ? 24 : 90);
    rings[1] += (rings[0] - rings[1]) * ease(elapsed, 45);
    rings[2] += (rings[1] - rings[2]) * ease(elapsed, 45);
    const host = target();
    if (host) {
      const wave = host.querySelector('.live-state .voice-wave');
      if (wave) {
        const state = wave.closest<HTMLElement>('.live-state')?.dataset.state;
        for (let index = 0; index < heights.length; index += 1) heights[index] += (barHeight(state, index, now / 1_000, rings) - heights[index]) * ease(elapsed, 55);
        draw(wave.children, heights);
      } else host.style.setProperty('--lv', rings[0].toFixed(3));
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(frame); target()?.style.removeProperty('--lv'); };
}

/** Il pulsante della voce «dice una parola»: l'onda si accende dal centro, parla e torna esattamente alla posa di riposo. */
export function greetWave(wave: Element, duration = 1_250): Promise<void> {
  return new Promise((resolve) => {
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const progress = Math.min(1, (now - start) / duration);
      const presence = Math.sin(Math.PI * progress) ** .8;
      const time = (now - start) / 1_000;
      const rings = [0, .07, .14].map((lag) => .62 + .38 * Math.sin((time - lag) * 14));
      draw(wave.children, REST_WAVE.map((rest, index) => rest + (barHeight('speaking', index, time, rings) - rest) * (progress < 1 ? presence : 0)));
      if (progress < 1 && wave.isConnected) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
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
// #endregion