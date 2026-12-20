'use strict';

/**
 * @module infrastructure/windows/power-ledger
 * @description Registro di accensioni e spegnimenti del PC per Control.
 *
 * Il server scrive un battito ogni minuto; quando riparte dopo un nuovo avvio di Windows
 * confronta l'avvio salvato con quello attuale e annota «spento alle X, riacceso alle Y».
 * Se lo spegnimento era stato chiesto da Control lo dice; altrimenti resta «fuori da Control»
 * (spento da Windows, da un aggiornamento o da un'interruzione di corrente: non si indovina).
 * Solo orari e cause: nessun indirizzo, nessun nome di dispositivo.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// #region 01 — File del registro

const SAME_BOOT_TOLERANCE_MS = 120_000;
const DEFAULT_LIMIT = 30;

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value));
  fs.renameSync(temporary, filePath);
}

function cleanEntry(entry) {
  const offAt = Number(entry?.offAt) || 0;
  const onAt = Number(entry?.onAt) || 0;
  if (!onAt) return null;
  const cause = ['control-shutdown', 'control-restart'].includes(entry?.cause) ? entry.cause : 'other';
  return { offAt, onAt, offlineMs: offAt && onAt > offAt ? onAt - offAt : 0, cause };
}

// #endregion

// #region 02 — Registro

function createPowerLedger({
  filePath,
  now = Date.now,
  bootTimeMs = () => now() - os.uptime() * 1000,
  heartbeatMs = 60_000,
  limit = DEFAULT_LIMIT,
  logger = null
} = {}) {
  if (!filePath) throw new Error('Percorso del registro di alimentazione mancante.');
  let state = { bootTimeMs: 0, heartbeatAt: 0, requested: null, entries: [] };
  let timer = null;

  const save = () => {
    try { writeJsonAtomic(filePath, state); }
    catch (error) { logger?.warn?.('Registro accensioni non salvato.', { error: error?.message || String(error) }); }
  };

  /** Legge il registro e, se Windows è ripartito, annota lo spegnimento appena trascorso. */
  function open() {
    const saved = readJson(filePath) || {};
    const entries = Array.isArray(saved.entries) ? saved.entries.map(cleanEntry).filter(Boolean) : [];
    const boot = Math.round(Number(bootTimeMs()) || now());
    const previousBoot = Number(saved.bootTimeMs) || 0;
    if (previousBoot && Math.abs(previousBoot - boot) > SAME_BOOT_TOLERANCE_MS) {
      const lastAlive = Math.min(Number(saved.heartbeatAt) || 0, boot);
      const requested = saved.requested && Number(saved.requested.at) >= previousBoot ? saved.requested : null;
      const cause = requested?.action === 'shutdown' ? 'control-shutdown' : requested?.action === 'restart' ? 'control-restart' : 'other';
      entries.unshift(cleanEntry({ offAt: lastAlive, onAt: boot, cause }));
    }
    state = { bootTimeMs: boot, heartbeatAt: now(), requested: null, entries: entries.slice(0, limit) };
    save();
    return api;
  }

  function start() {
    open();
    if (!timer && heartbeatMs > 0) {
      timer = setInterval(() => { state.heartbeatAt = now(); save(); }, heartbeatMs);
      timer.unref?.();
    }
    return () => stop();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    state.heartbeatAt = now();
    save();
  }

  /** Control ha confermato uno spegnimento o un riavvio: al prossimo avvio si saprà chi l'ha chiesto. */
  function noteRequested(action) {
    if (!['shutdown', 'restart'].includes(action)) return;
    state.requested = { action, at: now() };
    state.heartbeatAt = now();
    save();
  }

  function noteAborted() {
    state.requested = null;
    save();
  }

  /** Ultimi eventi, dal più recente: { offAt, onAt, offlineMs, cause }. */
  function entries(count = 5) {
    return state.entries.slice(0, Math.max(0, Math.min(limit, count))).map((entry) => ({ ...entry }));
  }

  const api = { open, start, stop, noteRequested, noteAborted, entries, get bootTimeMs() { return state.bootTimeMs; } };
  return api;
}

// #endregion

module.exports = { createPowerLedger, SAME_BOOT_TOLERANCE_MS };
