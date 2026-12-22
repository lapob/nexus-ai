/**
 * @module web/voice-shape
 * @description Geometria dell'onda della voce: posa di riposo e altezza di ogni barra per stato e livello.
 */
export const REST_WAVE = [3, 11, 18, 7, 13, 3] as const;
export const WAVE_MIDDLE = 12;
export const WAVE_REACH = 19;
const QUIET = 3;
/** Quanto pesa ogni barra e quanto dista dal centro (anello 0 = centro). */
const WEIGHT = [.42, .78, 1, .92, .7, .38];
const RING = [2, 1, 0, 0, 1, 2];

/** Altezza di una barra: `rings` sono i livelli già propagati dal centro ai lati, `time` in secondi. */
export function barHeight(state: string | undefined, index: number, time: number, rings: readonly number[]) {
  if (state === 'thinking') return QUIET + 9 * (.5 + .5 * Math.sin(time * 4.6 - index * .95)) ** 2;
  const breath = QUIET + .7 * (1 + Math.sin(time * 1.9 - index * .5));
  if (state !== 'listening' && state !== 'speaking') return breath;
  const grain = .66 + .2 * Math.sin(time * 12.7 + index * 2.3) + .14 * Math.sin(time * 7.9 - index * 1.7);
  return Math.min(WAVE_REACH, breath + (WAVE_REACH - QUIET) * rings[RING[index]] * WEIGHT[index] * grain);
}
