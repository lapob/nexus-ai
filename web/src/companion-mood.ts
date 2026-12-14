/**
 * @module web/companion-mood
 * @description Priorità degli stati di Nexo, senza React: il consenso dell'agente prima di tutto (mentre aspetta,
 * l'agente è fermo ma `busy` resta vero), poi l'ascolto, il lavoro, la voce che parla e infine l'esito recente.
 */
export type CompanionMood = 'idle' | 'thinking' | 'working' | 'done' | 'error' | 'listening' | 'speaking' | 'waiting';
export type CompanionVoice = 'listening' | 'speaking' | null;

export function pickCompanionMood({ busy, thinking, waiting = false, voice = null, after = null }:
  { busy: boolean; thinking: boolean; waiting?: boolean; voice?: CompanionVoice; after?: CompanionMood | null }): CompanionMood {
  if (waiting) return 'waiting';
  if (voice === 'listening') return 'listening';
  if (busy) return thinking ? 'thinking' : 'working';
  if (voice === 'speaking') return 'speaking';
  return after ?? 'idle';
}
