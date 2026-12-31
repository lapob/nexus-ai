/**
 * @module web/minds
 * @description I modelli tra cui si sceglie e quanto devono ragionare: nomi e spiegazioni in un posto solo.
 */
import type { ChatMode, Effort } from './api';

export const MINDS: { mode: ChatMode; name: string; hint: string }[] = [
  { mode: 'fast', name: 'Sirio 3.0', hint: 'Veloce, per le attività di ogni giorno' },
  { mode: 'deep', name: 'Zenit 3.0', hint: 'Il più capace, per i problemi complessi' }
];

export const EFFORTS: { id: Effort; name: string; hint: string }[] = [
  { id: 'low', name: 'Basso', hint: 'Risposte immediate' },
  { id: 'medium', name: 'Medio', hint: 'Ragiona quando serve' },
  { id: 'high', name: 'Alto', hint: 'Ragiona sempre prima di rispondere' },
  { id: 'extra', name: 'Extra', hint: 'Ragionamento esteso' },
  { id: 'max', name: 'Max', hint: 'Ragionamento esteso e verifica' }
];

export const mindName = (mode: ChatMode) => MINDS.find((mind) => mind.mode === mode)!.name;
export const isEffort = (value: unknown): value is Effort => EFFORTS.some((effort) => effort.id === value);