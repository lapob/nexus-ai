/**
 * @module web/VoiceWave
 * @description L'onda della voce, la stessa nel pulsante e nella conversazione dal vivo: sei barre con estremi sempre tondi.
 * Qui c'è solo la posa di riposo; il movimento lo disegna live-motion.
 */
import { REST_WAVE, WAVE_MIDDLE } from './voice-shape';

export function VoiceWave({ size = 20 }: { size?: number }) {
  return (
    <svg className="icon voice-wave" data-icon="voice" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={48 / size} strokeLinecap="round" aria-hidden="true" focusable="false">
      {REST_WAVE.map((height, index) => <line key={index} x1={2 + index * 4} x2={2 + index * 4} y1={WAVE_MIDDLE - height / 2} y2={WAVE_MIDDLE + height / 2} />)}
    </svg>
  );
}