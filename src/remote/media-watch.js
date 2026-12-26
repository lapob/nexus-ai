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

module.exports = { awaitMedia, stamped, MAX_WAIT_MS };
