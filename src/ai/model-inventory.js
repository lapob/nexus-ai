/**
 * @module ai/model-inventory
 * @description Elenco in sola lettura dei modelli che NexusNXS usa davvero su questo PC: linguaggio, memoria e
 * visione dalla libreria Ollama, più i pesi di immagini e voce. Verso Control escono solo nome, compito e
 * dimensione: mai percorsi. Scelta, sostituzione e pulizia dei modelli si fanno sul PC, non dal telefono.
 */
const fs = require('node:fs');
const path = require('node:path');
const { listLibraryModels } = require('./model-library');
const { MODEL_CATALOG, VISION_MODELS, canonicalModelId, publicModelName } = require('./model-manifest');

const WEIGHTS = /\.(?:safetensors|gguf|onnx|data|bin|pth?)$/i;

/** Peso dei modelli in una cartella; 0 se manca. */
function weightBytes(directory, only = () => true) {
  let total = 0;
  let entries = [];
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return 0; }
  for (const entry of entries) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) total += weightBytes(child, only);
    else if (entry.isFile() && WEIGHTS.test(entry.name) && only(entry.name)) { try { total += fs.statSync(child).size; } catch { /* file in sostituzione */ } }
  }
  return total;
}

/** «qwen3-vl:8b» → «Qwen3 VL 8B»: un nome leggibile anche per i modelli senza nome di prodotto. */
function readable(id) {
  return id.split(/[:\-\s]+/).map((part) => /^(?:vl|\d+b)$/i.test(part) ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)).join(' ');
}

/** Posto nell'elenco: chi risponde sta in cima. */
const rank = (role) => ['chat', 'deep', 'peak'].indexOf(role) + 1 || 4;

function roleOf(name) {
  if (VISION_MODELS.includes(name)) return 'vision';
  return MODEL_CATALOG[name]?.role || 'chat';
}

/**
 * @param {object} options
 * @param {string} options.library libreria attiva dei modelli
 * @param {() => string[]} options.modelsInUse modelli usati da chat, memoria e visione
 * @param {Array<{role:string,label:string,directories:() => string[], only?:(file:string) => boolean}>} options.extras pesi fuori da Ollama
 */
function createModelInventory({ library, modelsInUse = () => [], extras = [] } = {}) {
  return function inventory() {
    const wanted = new Set(modelsInUse().map(canonicalModelId).filter(Boolean));
    const models = listLibraryModels(library)
      .map((model) => ({ ...model, id: canonicalModelId(model.name) }))
      .filter((model) => wanted.has(model.id))
      .map((model) => {
        const label = publicModelName(model.id);
        return { name: model.id, label: label === model.id ? readable(model.id) : label, role: roleOf(model.id), bytes: model.bytes, inUse: true };
      })
      // Prima chi risponde: quello di ogni giorno, poi quello profondo.
      .sort((one, two) => rank(one.role) - rank(two.role));
    for (const extra of extras) {
      const bytes = extra.directories().reduce((sum, directory) => sum + weightBytes(directory, extra.only), 0);
      if (bytes > 0) models.push({ name: extra.label, label: null, role: extra.role, bytes, inUse: true });
    }
    return { models, totalBytes: models.reduce((sum, model) => sum + model.bytes, 0) };
  };
}

module.exports = { createModelInventory };
