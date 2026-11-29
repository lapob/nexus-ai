/**
 * @module web/stream-retry
 * @description Quando e quanto riprovare una risposta in streaming. Il server conserva la generazione per
 * clientMessageId e la riprende dal cursore, quindi un calo di rete o un riavvio del motore non devono
 * perdere la risposta: il client aspetta e si ricollega da dove era rimasto.
 */

// #region Politica

/** Attese tra i tentativi dopo un calo di rete: circa 90 s in tutto, poi la risposta si arrende. */
export const NETWORK_DELAYS_MS = [800, 1_500, 3_000, 5_000, 8_000, 12_000, 15_000, 15_000, 15_000, 15_000] as const;
/** Il motore si sta preparando (503 not_ready): si riprova a ritmo fisso fino a questo limite. */
export const WARMING_RETRY_MS = 3_000;
export const WARMING_LIMIT_MS = 5 * 60_000;

export type RetryCause = 'network' | 'warming';

/**
 * Attesa prima del prossimo tentativo, oppure null per arrendersi.
 * `failures` conta i fallimenti consecutivi senza progressi: chi riceve token lo azzera.
 */
export function retryDelay(cause: RetryCause, failures: number, waitingMs: number): number | null {
  if (cause === 'warming') return waitingMs + WARMING_RETRY_MS <= WARMING_LIMIT_MS ? WARMING_RETRY_MS : null;
  return failures < NETWORK_DELAYS_MS.length ? NETWORK_DELAYS_MS[failures] : null;
}

// #endregion

// #region Attesa

/** Attende `ms`, ma riparte subito se il browser torna online; rifiuta se la richiesta viene annullata. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const done = () => { clearTimeout(timer); window.removeEventListener('online', done); signal.removeEventListener('abort', abort); resolve(); };
    const abort = () => { clearTimeout(timer); window.removeEventListener('online', done); reject(signal.reason); };
    const timer = setTimeout(done, ms);
    window.addEventListener('online', done, { once: true });
    signal.addEventListener('abort', abort, { once: true });
  });
}

// #endregion
