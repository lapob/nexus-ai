/**
 * @module web/minds
 * @description I modelli tra cui si sceglie e quanto devono ragionare: nomi e spiegazioni in un posto solo.
 */
import type { ChatMode, Effort } from './api';

type Mind = { mode: ChatMode; name: string; hint: string };
export const MINDS: Mind[] = [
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

/** Un modello in più lo annuncia il server, col suo nome, e solo a chi spetta. */
let own: Mind | null = null;
export const knowOwnMind = (name: string) => { own = name ? { mode: 'peak', name, hint: 'Il più potente, solo per te. Più lento' } : null; };
export const minds = (): Mind[] => (own ? [...MINDS, own] : MINDS);
export const mindName = (mode: ChatMode) => (minds().find((mind) => mind.mode === mode) ?? MINDS[1]).name;
export const isEffort = (value: unknown): value is Effort => EFFORTS.some((effort) => effort.id === value);