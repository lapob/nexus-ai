/**
 * @module web/adaptive-quality
 * @description Regola che tiene alti i fotogrammi del nucleo: quanta densità togliere, quando risalire e il limite sotto cui non scende.
 */
/** Metà della densità: sotto, i grani si vedrebbero quadrati. È il limite oltre il quale si dirada il ritmo. */
export const QUALITY_FLOOR = 0.5;

/**
 * Prima la fluidità: se i fotogrammi rallentano scende la densità del nucleo, un passo alla volta fino al minimo;
 * solo lì, e solo sotto i 40 al secondo, il nucleo disegna un fotogramma sì e uno no. Quando torna fluido risale.
 * `beat` è il passo naturale dello schermo in quel momento (decimo intervallo su cento): 60, 120 o 240 Hz.
 */
export function adaptQuality(state: { quality: number; throttle: boolean }, average: number, beat: number): { quality: number; throttle: boolean } {
  const { quality, throttle } = state;
  if (average > Math.max(Math.min(beat, 17) * 1.2, 5)) {
    if (quality > QUALITY_FLOOR) return { quality: Math.max(QUALITY_FLOOR, quality * 0.8), throttle };
    return { quality, throttle: throttle || average > 25 };
  }
  if (average > 17.6) return state;
  if (throttle) return { quality, throttle: false };
  return { quality: Math.min(1, quality * 1.08), throttle };
}
