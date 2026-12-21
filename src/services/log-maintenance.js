'use strict';

/**
 * @module services/log-maintenance
 * @description Pulizia settimanale dei log del server, con limiti di dimensione.
 *
 * Il logger principale ruota già i propri file (1 MB, 3 copie); altri log crescono senza limite (uscita del
 * runtime AI, avvii dei servizi, launcher). Una volta a settimana, e all'avvio se la settimana è passata:
 *   - i log fermi da oltre 30 giorni si eliminano (anche le copie ruotate vecchie);
 *   - un log oltre 2 MB si accorcia alle ultime righe (512 KB), con scrittura atomica;
 *   - se la cartella supera 25 MB si eliminano prima le copie ruotate più vecchie.
 * Solo file di log nella cartella `logs` (mai sottocartelle, mai altri tipi); un file in uso che Windows non
 * lascia riscrivere resta com'è fino al giro successivo.
 */

const fs = require('node:fs');
const path = require('node:path');

// #region 01 — Regole e utilità

const DAY_MS = 86_400_000;
const DEFAULTS = Object.freeze({
  intervalMs: 7 * DAY_MS,
  maxAgeMs: 30 * DAY_MS,
  maxFileBytes: 2 * 1024 * 1024,
  keepTailBytes: 512 * 1024,
  maxTotalBytes: 25 * 1024 * 1024,
  firstRunDelayMs: 90_000,
  checkEveryMs: 6 * 60 * 60_000
});
const LOG_FILE = /\.(log|out|err)(\.\d{1,2})?$/i;
const ROTATED = /\.\d{1,2}$/;

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

function listLogs(logsDir) {
  let names = [];
  try { names = fs.readdirSync(logsDir); } catch { return []; }
  const files = [];
  for (const name of names) {
    if (!LOG_FILE.test(name)) continue;
    const filePath = path.join(logsDir, name);
    try {
      const stat = fs.lstatSync(filePath);
      if (stat.isFile()) files.push({ name, filePath, size: stat.size, mtimeMs: stat.mtimeMs, rotated: ROTATED.test(name) });
    } catch { /* sparito nel frattempo */ }
  }
  return files;
}

/** Tiene solo la coda del file, dall'inizio della prima riga intera; true se riscritto. */
function trimToTail(filePath, size, keepBytes) {
  const start = Math.max(0, size - keepBytes);
  const handle = fs.openSync(filePath, 'r');
  let tail;
  try {
    tail = Buffer.alloc(size - start);
    fs.readSync(handle, tail, 0, tail.length, start);
  } finally { fs.closeSync(handle); }
  const newline = tail.indexOf(0x0a);
  const body = newline >= 0 && newline < tail.length - 1 ? tail.subarray(newline + 1) : tail;
  const temporary = `${filePath}.${process.pid}.trim`;
  fs.writeFileSync(temporary, body);
  try { fs.renameSync(temporary, filePath); }
  catch (error) { fs.rmSync(temporary, { force: true }); throw error; }
  return true;
}

// #endregion

// #region 02 — Pulizia pianificata

function createLogMaintenance({ logsDir, statePath, now = Date.now, logger = null, ...options } = {}) {
  if (!logsDir || !statePath) throw new Error('Cartella dei log o file di stato mancante.');
  const rules = { ...DEFAULTS, ...options };
  let state = readJson(statePath) || { lastRunAt: 0, freedBytes: 0, totalBytes: 0, removed: 0, trimmed: 0 };
  let firstTimer = null;
  let checkTimer = null;

  function save() {
    try {
      fs.mkdirSync(path.dirname(statePath), { recursive: true });
      const temporary = `${statePath}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(state));
      fs.renameSync(temporary, statePath);
    } catch (error) { logger?.warn?.('Stato della pulizia log non salvato.', { error: error?.message }); }
  }

  /** Un giro completo, subito. Restituisce il riepilogo salvato. */
  function runNow() {
    const at = now();
    let freed = 0, removed = 0, trimmed = 0;
    const remove = (file) => {
      try { fs.rmSync(file.filePath, { force: true }); freed += file.size; removed += 1; return true; }
      catch { return false; }
    };
    let files = listLogs(logsDir);
    for (const file of files) {
      if (at - file.mtimeMs > rules.maxAgeMs) remove(file);
    }
    files = listLogs(logsDir);
    for (const file of files) {
      if (file.rotated || file.size <= rules.maxFileBytes) continue;
      try {
        trimToTail(file.filePath, file.size, rules.keepTailBytes);
        freed += Math.max(0, file.size - rules.keepTailBytes);
        trimmed += 1;
      } catch { /* in uso: si riprova al prossimo giro */ }
    }
    files = listLogs(logsDir);
    let total = files.reduce((sum, file) => sum + file.size, 0);
    for (const file of files.filter((entry) => entry.rotated).sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (total <= rules.maxTotalBytes) break;
      if (remove(file)) total -= file.size;
    }
    state = { lastRunAt: at, freedBytes: freed, totalBytes: total, removed, trimmed };
    save();
    if (freed > 0) logger?.info?.('Pulizia log completata.', { freedBytes: freed, removed, trimmed, totalBytes: total });
    return { ...state };
  }

  function runIfDue() {
    if (now() - (Number(state.lastRunAt) || 0) >= rules.intervalMs) runNow();
  }

  /** Primo giro poco dopo l'avvio (non rallenta l'accensione), poi un controllo ogni 6 ore. */
  function start() {
    stop();
    firstTimer = setTimeout(runIfDue, rules.firstRunDelayMs);
    firstTimer.unref?.();
    checkTimer = setInterval(runIfDue, rules.checkEveryMs);
    checkTimer.unref?.();
    return () => stop();
  }

  function stop() {
    clearTimeout(firstTimer);
    clearInterval(checkTimer);
    firstTimer = null;
    checkTimer = null;
  }

  /** Per la telemetria: valori salvati all'ultimo giro, nessuna lettura del disco. */
  function status() {
    return { lastRunAt: Number(state.lastRunAt) || 0, totalBytes: Number(state.totalBytes) || 0, freedBytes: Number(state.freedBytes) || 0 };
  }

  return { start, stop, runNow, runIfDue, status };
}

// #endregion

module.exports = { createLogMaintenance, DEFAULTS };
