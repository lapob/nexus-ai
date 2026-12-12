/**
 * @module remote/runtime-security-watch
 * @description Sorveglia la scadenza delle eccezioni di sicurezza del runtime AI. Quando una scade entro
 * pochi giorni, è già scaduta o la policy è illeggibile, pubblica per NexusNXS Control l'evento opaco
 * "runtime-security" (al massimo uno al giorno per stato) e lo scrive nel log: così il runtime si
 * aggiorna prima che il gate lo blocchi e la chat pubblica si fermi.
 */

const DEFAULT_INTERVAL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_FIRST_CHECK_MS = 60 * 1000;
const ALERT_STATES = Object.freeze(new Set(['expiring', 'expired', 'invalid']));

/** Chiave che cambia una volta al giorno (UTC) e quando cambia lo stato: limita gli avvisi a uno al giorno. */
function alertKey(status, now) {
  return `${status.state}:${new Date(now).toISOString().slice(0, 10)}`;
}

/**
 * Esegue un controllo. Restituisce l'evento pubblicato, oppure null se non serve avvisare
 * o se oggi l'avviso per questo stato è già partito.
 */
function checkRuntimeSecurity({ status, hub, logger, now = Date.now(), memory }) {
  let current;
  try { current = status(); } catch { current = { state: 'invalid' }; }
  if (!current || !ALERT_STATES.has(current.state)) { memory.lastKey = ''; return null; }
  const key = alertKey(current, now);
  if (memory.lastKey === key) return null;
  memory.lastKey = key;
  const detail = current.state === 'expiring'
    ? `Eccezione di sicurezza del runtime in scadenza tra ${current.daysLeft} giorni: aggiorna Ollama prima che il gate lo blocchi.`
    : current.state === 'expired'
      ? 'Eccezione di sicurezza del runtime scaduta: il gate bloccherà Ollama finché non viene aggiornato.'
      : 'Policy delle eccezioni del runtime illeggibile: il gate rifiuta il runtime.';
  logger?.warn?.(detail, { state: current.state, daysLeft: current.daysLeft ?? null });
  return hub?.publish?.('runtime-security', { reference: `runtime-security:${key}` }) ?? null;
}

/** Avvia il controllo periodico; restituisce la funzione di arresto. */
function startRuntimeSecurityWatch({
  status, hub, logger, now = () => Date.now(),
  intervalMs = DEFAULT_INTERVAL_MS, firstCheckMs = DEFAULT_FIRST_CHECK_MS,
  setTimer = (callback, ms) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; },
  clearTimer = (timer) => clearTimeout(timer)
} = {}) {
  if (typeof status !== 'function') return () => {};
  const memory = { lastKey: '' };
  let timer = null;
  let stopped = false;
  const run = () => {
    if (stopped) return;
    checkRuntimeSecurity({ status, hub, logger, now: now(), memory });
    timer = setTimer(run, intervalMs);
  };
  timer = setTimer(run, firstCheckMs);
  return () => { stopped = true; if (timer) clearTimer(timer); };
}

module.exports = { startRuntimeSecurityWatch, checkRuntimeSecurity, DEFAULT_INTERVAL_MS, ALERT_STATES };
