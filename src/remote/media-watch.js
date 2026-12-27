/**
 * @module remote/media-watch
 * @description Attesa di un cambiamento dell'audio: chi guarda la pagina riceve subito il nuovo stato, senza chiedere di
 * continuo. Lo stato porta un'impronta breve; chi la rimanda resta in attesa finché è ancora quella.
 */
const crypto = require('node:crypto');
const { setTimeout: pause } = require('node:timers/promises');

const STAMP = /^[0-9a-f]{12}$/;
/** Sotto il tempo massimo di lettura di Control. */
const MAX_WAIT_MS = 8_000;
const LOOK_MS = 250;

const stamped = (state) => ({ ...state, stamp: crypto.createHash('sha256').update(JSON.stringify(state)).digest('hex').slice(0, 12) });

/** Legge subito; se nulla è cambiato da `seen` rilegge finché cambia, scade l'attesa o chi chiedeva se ne va. */
async function awaitMedia(read, { seen = '', waitMs = 0, lookMs = LOOK_MS, gone = () => false } = {}) {
  const until = Date.now() + (STAMP.test(seen) ? Math.max(0, Math.min(MAX_WAIT_MS, Number(waitMs) || 0)) : 0);
  for (;;) {
    const state = stamped(await read());
    if (state.stamp !== seen || Date.now() + lookMs > until || gone()) return state;
    await pause(lookMs);
  }
}

/** In silenzio si guarda più di rado; se il mixer non c'è, ancora di più. */
const HUSH_LOOK_MS = 300;
const GONE_LOOK_MS = 2_000;
const BEAT_MS = 5_000;

/**
 * Passa i livelli finché `open` lo consente. Il silenzio si dice una volta sola; poi parte solo un battito ogni tanto
 * (`write()` senza nulla), così chi guarda sa che il collegamento è vivo.
 */
async function followLevels({ read, open, write, hushMs = HUSH_LOOK_MS, goneMs = GONE_LOOK_MS, beatMs = BEAT_MS }) {
  let silent = false, wroteAt = Date.now();
  while (open()) {
    const batch = await Promise.resolve().then(read).catch(() => null);
    const hush = !batch?.frames?.some((frame) => Object.keys(frame).length);
    if (batch && !(hush && silent)) { write(batch); wroteAt = Date.now(); }
    else if (Date.now() - wroteAt >= beatMs) { write(); wroteAt = Date.now(); }
    silent = hush;
    if (hush) await pause(batch ? hushMs : goneMs);
  }
}

const TICKET = /^[0-9a-f-]{16,40}$/;
const KEEP_MS = 60_000, MOST_KEPT = 400;

/**
 * Un comando ripetuto con lo stesso biglietto si esegue una volta sola: se la risposta si è persa per strada, chi richiede
 * riceve quella di prima, e «brano successivo» non salta due volte. Un valore non riuscito si può invece riprovare davvero.
 */
function createOnce({ now = Date.now } = {}) {
  const kept = new Map();
  return function once(owner, ticket, work, { again = false } = {}) {
    if (typeof ticket !== 'string' || !TICKET.test(ticket)) return Promise.resolve().then(work);
    const key = `${owner}:${ticket}`;
    for (const [old, entry] of kept) if (now() - entry.at > KEEP_MS || kept.size > MOST_KEPT) kept.delete(old); else break;
    const known = kept.get(key);
    if (known) return known.answer;
    const answer = Promise.resolve().then(work);
    kept.set(key, { at: now(), answer });
    answer.catch(() => { if (again) kept.delete(key); });
    return answer;
  };
}

module.exports = { createOnce, awaitMedia, followLevels, stamped, MAX_WAIT_MS };
