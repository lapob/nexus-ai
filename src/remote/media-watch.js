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

module.exports = { awaitMedia, followLevels, stamped, MAX_WAIT_MS };
