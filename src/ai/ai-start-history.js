/**
 * @module ai/ai-start-history
 * @description Storico delle accensioni del motore AI: quanto ci mette ogni volta a essere pronto.
 *
 * Ogni voce divide il tempo in verifica e avvio del runtime e caricamento del modello in memoria video,
 * più la sorgente ('control' o 'timer') e se è stata un'accensione rapida. Le ultime 30, su disco, senza contenuti:
 * Control le mostra come grafico per accorgersi subito se qualcosa rallenta.
 */
const fs = require('node:fs');
const path = require('node:path');

const HISTORY_LIMIT = 30;

// #region 01 — Lettura e mediana

function readStartHistory(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(value?.starts) ? value.starts.filter((entry) => Number.isFinite(entry?.at) && Number.isFinite(entry?.totalMs)) : [];
  } catch { return []; }
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

// #endregion

// #region 02 — Storico delle accensioni

/**
 * Misura un'accensione: `startRuntime` (verifica e avvio) e poi `warmup` (modello in VRAM) se il runtime è pronto.
 * Non lancia mai: l'esito resta quello dell'accensione, la misura è un di più.
 */
function createStartHistory({ file, limit = HISTORY_LIMIT, now = () => Date.now(), logger = null } = {}) {
  function list() {
    const starts = readStartHistory(file).slice(-limit).reverse();
    const ok = starts.filter((entry) => entry.ok);
    return { starts, medianMs: median(ok.map((entry) => entry.totalMs)), lastMs: ok[0]?.totalMs || 0 };
  }

  function record(entry) {
    try {
      const starts = [...readStartHistory(file), entry].slice(-limit);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify({ schemaVersion: 1, starts }));
      fs.renameSync(temporary, file);
    } catch (error) { logger?.warn?.('Storico delle accensioni non salvato.', { code: error?.code }); }
  }

  let warming = false;

  async function measure({ source = 'control', startRuntime, warmup, quick = () => false }) {
    const startedAt = now();
    let runtimeMs = 0, warmupMs = 0, ok = false, result = null;
    try {
      result = await startRuntime();
      runtimeMs = now() - startedAt;
      if (result?.available) {
        const warmStarted = now();
        warming = true;
        try { await warmup?.(); } finally { warming = false; }
        warmupMs = now() - warmStarted;
        ok = true;
      }
      return result;
    } finally {
      // Un riavvio annullato da uno spegnimento non è un'accensione: niente voce.
      if (result?.reason !== 'runtime-stopped' && result?.reason !== 'runtime-paused') {
        record({ at: startedAt, totalMs: now() - startedAt, runtimeMs, warmupMs, quick: Boolean(quick()), source, ok });
      }
    }
  }

  /** `loading`: il motore risponde già, ma il modello sta ancora entrando nella memoria video. */
  return { list, record, measure, loading: () => warming };
}

function startHistoryPath(dataRoot) {
  return path.join(dataRoot, 'runtime', 'ai-start-history.json');
}

// #endregion

module.exports = { createStartHistory, readStartHistory, startHistoryPath, HISTORY_LIMIT };
