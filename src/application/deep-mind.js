/**
 * @module application/deep-mind
 * @description Il livello massimo: chi sceglie «Approfondito» riceve il modello che ragiona di più. Occupa la stessa scheda di quello
 * di ogni giorno, quindi si danno il cambio: arriva quando serve e dopo un po' di quiete torna l'altro.
 */
const os = require('node:os');
const { MODEL_CATALOG, canonicalModelId } = require('../ai/model-manifest');

/** Finita una risposta approfondita si aspetta la domanda dopo, poi torna il modello di ogni giorno. */
const STAY_MS = 3 * 60_000;

/** Il modello profondo installato che questo PC regge adesso; null: ragiona quello di sempre. */
function deepModelOf(models, freeMemoryBytes = os.freemem()) {
  const found = models.find((model) => MODEL_CATALOG[canonicalModelId(model)]?.role === 'deep');
  return found && freeMemoryBytes >= MODEL_CATALOG[canonicalModelId(found)].freeMemoryBytes ? found.id : null;
}

/** @param {{ listModels: () => Promise<object[]>, comeBack: () => Promise<unknown>, freeMemory?: () => number, stayMs?: number, logger?: object }} options */
function createDeepMind({ listModels, comeBack, freeMemory = os.freemem, stayMs = STAY_MS, logger = null }) {
  let present = false, working = 0, timer = null;

  /** Le impostazioni del turno: stesso percorso, altra mente. */
  async function settingsFor(settings, wanted) {
    if (!wanted) return settings;
    // Già in memoria: ciò che occupa è suo, non manca.
    const model = await listModels().then((models) => deepModelOf(models, present ? Infinity : freeMemory()), () => null);
    return model ? { ...settings, chatModel: model, fastModel: model, deepMind: true } : settings;
  }

  /** Un turno del modello profondo, dall'inizio alla fine. @returns {() => void} */
  function hold(settings) {
    if (!settings?.deepMind) return () => {};
    let held = true;
    present = true;
    working += 1;
    clearTimeout(timer);
    return () => {
      if (!held) return;
      held = false;
      working -= 1;
      if (working) return;
      clearTimeout(timer);
      timer = setTimeout(() => { present = false; comeBack().catch((error) => logger?.info?.('Il modello di ogni giorno torna alla prossima domanda.', { code: error?.code })); }, stayMs);
      timer.unref?.();
    };
  }

  /** Una domanda di ogni giorno l'ha già richiamato: non serve farlo tornare. */
  function daily() { if (!working) { present = false; clearTimeout(timer); } }

  return Object.freeze({ settingsFor, hold, daily });
}

module.exports = { createDeepMind, deepModelOf };