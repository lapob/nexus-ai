/**
 * @module remote/load-advisor
 * @description Una risposta che tarda spiega perché: mentre si aspetta il primo testo, misura se il computer è
 * davvero sotto carico (scheda grafica usata da altri programmi, memoria, processore) e lo dice una volta sola.
 * Senza una misura non dà la colpa al carico. In pubblico la frase non nomina mai l'hardware.
 */
const os = require('node:os');
const { OWN_PROCESS, busyPercent, cpuTimes } = require('./busy-host');

const LIMITS = Object.freeze({ noticeMs: 7_000, repeatMs: 25_000, gpuPercent: 40, cpuPercent: 92, memoryFreeRatio: .05, spilledBytes: 1.5 * 1024 ** 3 });
// Le voci di sistema disegnano le finestre: non sono un programma che occupa la scheda grafica.
const SYSTEM_PROGRAM = /^(finestre di windows|servizi di windows|nucleo di windows|esplora file|python.*|node)$/i;

const PRIVATE_REASON = Object.freeze({
  gpu: 'un altro programma sta usando la scheda grafica',
  memory: 'la memoria del PC è quasi piena',
  video: 'la memoria video è piena',
  cpu: 'il processore è occupato'
});

/** Prima causa misurata, oppure null. */
function loadReason({ activity = null, cpuPercent = null, freeRatio = null } = {}, limits = LIMITS) {
  const rival = (activity?.programs?.gpu || []).find((row) => row.value >= limits.gpuPercent && !OWN_PROCESS.test(row.name) && !SYSTEM_PROGRAM.test(row.name));
  if (rival) return 'gpu';
  if (freeRatio !== null && freeRatio < limits.memoryFreeRatio) return 'memory';
  if (Number(activity?.gpuMemorySharedBytes) > limits.spilledBytes) return 'video';
  if (cpuPercent !== null && cpuPercent >= limits.cpuPercent) return 'cpu';
  return null;
}

function createLoadAdvisor({
  readActivity = () => null, readCpu = () => cpuTimes(), freeRatio = () => os.freemem() / os.totalmem(), limits = {},
  setTimer = (callback, ms) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; }, clearTimer = (timer) => clearTimeout(timer)
} = {}) {
  const settings = { ...LIMITS, ...limits };
  const safe = (read) => { try { return read(); } catch { return null; } };

  /** Accompagna una richiesta: `settle()` al primo testo o alla fine, `failure(testo)` se non è riuscita. */
  function watch({ notify, audience = 'public' }) {
    const cpuBefore = safe(readCpu);
    // La prima lettura sveglia i sensori, che si spengono da soli quando nessuno li guarda.
    safe(readActivity);
    let settled = false, timer = null;
    const reason = () => loadReason({
      activity: safe(readActivity),
      cpuPercent: cpuBefore ? busyPercent(cpuBefore, safe(readCpu) || cpuBefore) : null,
      freeRatio: safe(freeRatio)
    }, settings);
    const speak = (again) => {
      if (settled) return;
      const cause = reason();
      const text = !cause ? (again ? 'Ci lavoro ancora: è una richiesta impegnativa' : '')
        : audience === 'private' ? `Il PC è sotto carico: ${PRIVATE_REASON[cause]}. Rispondo più lentamente` : 'Il servizio è sotto carico: rispondo più lentamente del solito';
      if (text) { try { notify(text); } catch { /* chi ascoltava se n'è andato */ } }
      if (!again) timer = setTimer(() => speak(true), settings.repeatMs);
    };
    timer = setTimer(() => speak(false), settings.noticeMs);
    const settle = () => { settled = true; if (timer) clearTimer(timer); timer = null; };
    return {
      settle,
      /** Frase d'errore: dice «troppo carico» solo se in quel momento il carico è misurato. */
      failure(fallback) {
        settle();
        const cause = reason();
        if (!cause) return fallback;
        return audience === 'private' ? `Il PC è troppo carico e non ce l'ho fatta: ${PRIVATE_REASON[cause]}. Riprova quando si libera.`
          : 'Il servizio è troppo carico e non ha completato la risposta. Riprova tra poco.';
      }
    };
  }
  return { watch };
}

module.exports = { createLoadAdvisor, loadReason, LIMITS };