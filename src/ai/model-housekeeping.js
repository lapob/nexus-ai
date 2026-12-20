/**
 * @module ai/model-housekeeping
 * @description Spazio dei modelli per Control e pulizia automatica dei modelli di prova.
 * Un modello che NexusNXS non usa (né chat, né rapido, né embedding, né visione, né profilo) e che nessuno ha
 * usato da 7 giorni riceve un avviso; dopo altre 24 ore senza uso si cancella da tutte le librerie.
 * «Tieni» in Control lo esclude per sempre. Il registro d'uso vive nei dati del server, mai nel repository.
 */
const fs = require('node:fs');
const path = require('node:path');
const { listLibraryModels, removeLibraryModel } = require('./model-library');
const { canonicalModelId, publicModelName } = require('./model-manifest');

// #region 01 — Registro d'uso

const DAY_MS = 86_400_000;
const UNUSED_MS = 7 * DAY_MS;
const GRACE_MS = DAY_MS;
const NOTE_INTERVAL_MS = 60_000;

function readLedger(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (value?.schemaVersion === 1 && value.models && typeof value.models === 'object') return value;
  } catch { /* registro assente o illeggibile: si riparte vuoto */ }
  return { schemaVersion: 1, models: {} };
}

function writeLedger(file, ledger) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(ledger));
  fs.renameSync(temporary, file);
}

/** Uso di un modello registrato da uno script (valutazioni): lettura, aggiornamento e scrittura atomica. */
function recordModelUse(file, model, now = Date.now()) {
  const name = canonicalModelId(model);
  if (!name || !file) return;
  try {
    const ledger = readLedger(file);
    ledger.models[name] = { ...(ledger.models[name] || {}), lastUsedAt: now, warnedAt: 0 };
    writeLedger(file, ledger);
  } catch { /* il registro non deve mai far fallire una valutazione */ }
}

/** Percorso del registro usato da server e script: `<dati>/runtime/model-usage.json`. */
function modelUsagePath(dataRoot) {
  return path.join(dataRoot, 'runtime', 'model-usage.json');
}

// #endregion

// #region 02 — Inventario, rimozione e pulizia

function createModelHousekeeper({
  libraries = [], ledgerPath, modelsInUse = () => [], notify = () => {}, logger = null,
  now = Date.now, unusedMs = UNUSED_MS, graceMs = GRACE_MS
} = {}) {
  // Stessa cartella vista da due percorsi (collegamento): una sola libreria, niente copie e spazio contati due volte.
  const realPath = (library) => { try { return fs.realpathSync.native(library); } catch { return path.resolve(library); } };
  const roots = [...new Map(libraries.filter(Boolean).map((library) => [realPath(library).toLowerCase(), path.resolve(library)])).values()];
  const recentNotes = new Map();
  let timer = null;
  let startTimer = null;

  /** Modelli che NexusNXS usa; null se non si sa ancora (servizi in avvio): allora non si cancella nulla. */
  const protectedNames = () => {
    const names = modelsInUse();
    return Array.isArray(names) ? new Set(names.map(canonicalModelId).filter(Boolean)) : null;
  };

  /** Stesso modello in più librerie: una voce, con le copie e lo spazio che si libererebbe in tutto. */
  function collect() {
    const byName = new Map();
    for (const library of roots) {
      for (const model of listLibraryModels(library)) {
        const name = canonicalModelId(model.name);
        const entry = byName.get(name) || { name, bytes: 0, freeableBytes: 0, copies: 0, readable: true };
        entry.bytes = Math.max(entry.bytes, model.bytes);
        entry.freeableBytes += model.freeableBytes;
        entry.copies += 1;
        entry.readable = entry.readable && model.readable;
        byName.set(name, entry);
      }
    }
    return byName;
  }

  function noteUse(model) {
    const name = canonicalModelId(model);
    if (!name || !ledgerPath) return;
    const at = now();
    if (at - (recentNotes.get(name) || 0) < NOTE_INTERVAL_MS) return;
    recentNotes.set(name, at);
    recordModelUse(ledgerPath, name, at);
  }

  function lastActivity(record, at) {
    return Math.max(Number(record?.lastUsedAt) || 0, Number(record?.firstSeenAt) || 0) || at;
  }

  /** Elenco per Control: solo nomi, dimensioni e stato. Mai percorsi. */
  function inventory() {
    const at = now();
    const ledger = readLedger(ledgerPath);
    const inUse = protectedNames() || new Set();
    const models = [...collect().values()].map((model) => {
      const record = ledger.models[model.name] || {};
      const isProtected = inUse.has(model.name);
      const warnedAt = Number(record.warnedAt) || 0;
      const label = publicModelName(model.name);
      return {
        name: model.name,
        label: label === model.name ? null : label,
        bytes: model.bytes,
        freeableBytes: model.freeableBytes,
        copies: model.copies,
        inUse: isProtected,
        keep: record.keep === true,
        lastUsedAt: Number(record.lastUsedAt) || null,
        deleteAt: !isProtected && record.keep !== true && warnedAt ? warnedAt + graceMs : null
      };
    }).sort((left, right) => Number(right.inUse) - Number(left.inUse) || right.bytes - left.bytes);
    return { models, totalBytes: models.reduce((sum, model) => sum + model.bytes * model.copies, 0), checkedAt: at };
  }

  function remove(model) {
    const name = canonicalModelId(model);
    if (!name) throw Object.assign(new Error('Modello non valido.'), { code: 'MODEL_INVALID' });
    const inUse = protectedNames();
    if (!inUse) throw Object.assign(new Error('Servizi ancora in avvio: riprova tra poco.'), { code: 'MODELS_UNKNOWN' });
    if (inUse.has(name)) throw Object.assign(new Error('Il modello è in uso da NexusNXS: non si può eliminare.'), { code: 'MODEL_IN_USE' });
    const found = collect().get(name);
    if (!found) throw Object.assign(new Error('Modello non trovato.'), { code: 'MODEL_NOT_FOUND' });
    let freedBytes = 0;
    for (const library of roots) {
      const original = listLibraryModels(library).find((item) => canonicalModelId(item.name) === name);
      if (!original) continue;
      freedBytes += removeLibraryModel(library, original.name).freedBytes;
    }
    try {
      const ledger = readLedger(ledgerPath);
      delete ledger.models[name];
      writeLedger(ledgerPath, ledger);
    } catch { /* il registro si ricostruisce */ }
    logger?.info('Modello eliminato dalle librerie.', { model: name, freedBytes });
    return { status: 'removed', model: name, freedBytes };
  }

  function setKeep(model, keep) {
    const name = canonicalModelId(model);
    if (!name || !collect().has(name)) throw Object.assign(new Error('Modello non trovato.'), { code: 'MODEL_NOT_FOUND' });
    const ledger = readLedger(ledgerPath);
    ledger.models[name] = { ...(ledger.models[name] || {}), keep: keep === true, warnedAt: 0, firstSeenAt: now() };
    writeLedger(ledgerPath, ledger);
    return { status: keep === true ? 'kept' : 'released', model: name };
  }

  /**
   * Un giro di pulizia. Prima volta che un modello compare: parte il suo conto di 7 giorni (nessuna sorpresa
   * al primo avvio). Dopo 7 giorni senza uso: avviso. Dopo altre 24 ore ancora senza uso: eliminazione.
   */
  function sweep() {
    const at = now();
    const inUse = protectedNames();
    if (!inUse) return { warned: [], removed: [], freedBytes: 0 };
    const ledger = readLedger(ledgerPath);
    const warned = [];
    const due = [];
    let changed = false;
    const present = collect();
    for (const name of Object.keys(ledger.models)) {
      if (!present.has(name)) { delete ledger.models[name]; changed = true; }
    }
    for (const model of present.values()) {
      const record = ledger.models[model.name] || {};
      if (!ledger.models[model.name]) { ledger.models[model.name] = { firstSeenAt: at }; changed = true; continue; }
      if (inUse.has(model.name) || record.keep === true || !model.readable) {
        if (record.warnedAt) { record.warnedAt = 0; changed = true; }
        continue;
      }
      const idle = at - lastActivity(record, at);
      if (idle < unusedMs) {
        if (record.warnedAt) { record.warnedAt = 0; changed = true; }
        continue;
      }
      if (!record.warnedAt) { record.warnedAt = at; warned.push(model); changed = true; continue; }
      if (at - record.warnedAt >= graceMs) due.push(model);
    }
    if (changed) writeLedger(ledgerPath, ledger);
    if (warned.length) {
      const bytes = warned.reduce((sum, model) => sum + model.freeableBytes, 0);
      notify('models-expiring', `Tra 24 ore elimino ${warned.length === 1 ? 'un modello di prova' : `${warned.length} modelli di prova`} non usati da 7 giorni: ${warned.map((model) => model.name).join(', ')} (${gigabytes(bytes)}). Per tenerli tocca Tieni in Servizi → Spazio modelli.`);
    }
    const removed = [];
    let freedBytes = 0;
    for (const model of due) {
      try {
        const result = remove(model.name);
        removed.push(model.name);
        freedBytes += result.freedBytes;
      } catch (error) { logger?.warn('Pulizia di un modello di prova non riuscita.', { model: model.name, code: error?.code }); }
    }
    if (removed.length) notify('models-removed', `Spazio liberato: ${gigabytes(freedBytes)}. Eliminati i modelli di prova non usati da 8 giorni: ${removed.join(', ')}.`);
    return { warned: warned.map((model) => model.name), removed, freedBytes };
  }

  function start({ firstDelayMs = 10 * 60_000, intervalMs = 60 * 60_000 } = {}) {
    stop();
    const run = () => { try { sweep(); } catch (error) { logger?.warn('Pulizia dei modelli di prova non riuscita.', { error }); } };
    startTimer = setTimeout(run, firstDelayMs);
    startTimer.unref?.();
    timer = setInterval(run, intervalMs);
    timer.unref?.();
    return stop;
  }

  function stop() {
    if (startTimer) clearTimeout(startTimer);
    if (timer) clearInterval(timer);
    startTimer = null;
    timer = null;
  }

  return { inventory, remove, setKeep, sweep, noteUse, start, stop };
}

function gigabytes(bytes) {
  return `${(Math.max(0, bytes) / 1e9).toLocaleString('it-IT', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} GB`;
}

// #endregion

module.exports = { createModelHousekeeper, recordModelUse, modelUsagePath, readLedger, UNUSED_MS, GRACE_MS };
