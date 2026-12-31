/**
 * @module web/minds
 * @description I modelli tra cui si sceglie e quanto devono ragionare: nomi e spiegazioni in un posto solo.
 */
import type { ChatMode, Effort } from './api';
import type { IconName } from './Icon';

export const MINDS: { mode: ChatMode; name: string; icon: IconName; hint: string }[] = [
  { mode: 'fast', name: 'Sirio 3.0', icon: 'bolt', hint: 'Per ogni giorno: domande, testi, immagini e voce. Risponde subito.' },
  { mode: 'deep', name: 'Zenit 3.0', icon: 'sparkles', hint: 'Il più capace: problemi difficili, codice e analisi. Ci mette un po’ di più.' }
];

export const EFFORTS: { id: Effort; name: string; hint: string }[] = [
  { id: 'auto', name: 'Auto', hint: 'Capisce da solo quando serve pensarci.' },
  { id: 'low', name: 'Subito', hint: 'Risponde di getto. Il più veloce.' },
  { id: 'high', name: 'A fondo', hint: 'Ragiona sempre prima di rispondere.' },
  { id: 'max', name: 'Massimo', hint: 'Risolve, poi ricontrolla tutto da capo. Il più lento.' }
];

export const mindName = (mode: ChatMode) => MINDS.find((mind) => mind.mode === mode)!.name;
export const isEffort = (value: unknown): value is Effort => EFFORTS.some((effort) => effort.id === value);