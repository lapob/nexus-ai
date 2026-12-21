'use strict';

/**
 * @module infrastructure/windows/disk-space-watch
 * @description Avviso «disco quasi pieno» per Control, una volta per unità finché non torna spazio.
 *
 * Ogni 30 minuti legge lo spazio delle unità (fs.statfs, nessun processo esterno). Un'unità è quasi piena
 * se restano meno di 10 GB, oppure meno del 10% e meno di 100 GB (un disco da 2 TB al 9% ha ancora spazio).
 * L'avviso parte una volta sola e si riarma solo quando l'unità torna sopra il 12% o i 15 GB (isteresi),
 * anche dopo un riavvio (stato salvato). Unità sotto i 16 GB (chiavette, partizioni di servizio) ignorate.
 * La notifica non contiene lettere né percorsi: i dettagli sono in Control › Sistema.
 */

const fs = require('node:fs');
const path = require('node:path');

// #region 01 — Regole

const GB = 1024 ** 3;
const RULES = Object.freeze({
  minTotalBytes: 16 * GB,
  lowFreeBytes: 10 * GB,
  lowPercent: 10,
  lowPercentCapBytes: 100 * GB,
  recoverPercent: 12,
  recoverFreeBytes: 15 * GB,
  intervalMs: 30 * 60_000,
  firstCheckMs: 2 * 60_000
});

/** true se l'unità è da segnalare. */
function isLow({ freeBytes, totalBytes }, rules = RULES) {
  if (!(totalBytes >= rules.minTotalBytes)) return false;
  const percent = (freeBytes / totalBytes) * 100;
  return freeBytes < rules.lowFreeBytes || (percent < rules.lowPercent && freeBytes < rules.lowPercentCapBytes);
}

/** true se l'unità ha di nuovo abbastanza spazio da riarmare l'avviso. */
function hasRecovered({ freeBytes, totalBytes }, rules = RULES) {
  if (!(totalBytes > 0)) return true;
  return (freeBytes / totalBytes) * 100 >= rules.recoverPercent && freeBytes >= rules.recoverFreeBytes;
}

/** Unità Windows presenti (C:\ … Z:\), lette con statfs; le assenti si saltano in silenzio. */
async function readWindowsDrives() {
  const drives = [];
  for (let code = 67; code <= 90; code += 1) {
    const root = `${String.fromCharCode(code)}:\\`;
    try {
      const stat = await fs.promises.statfs(root);
      const totalBytes = Number(stat.blocks) * Number(stat.bsize);
      const freeBytes = Number(stat.bavail) * Number(stat.bsize);
      if (totalBytes > 0) drives.push({ name: root.slice(0, 2), freeBytes, totalBytes });
    } catch { /* unità assente o non pronta */ }
  }
  return drives;
}

// #endregion

// #region 02 — Controllo periodico

function createDiskSpaceWatch({ statePath, notify, readDrives = readWindowsDrives, logger = null, rules = RULES } = {}) {
  if (!statePath || typeof notify !== 'function') throw new Error('Stato o notifica mancanti.');
  let alerted = new Set();
  try { alerted = new Set(JSON.parse(fs.readFileSync(statePath, 'utf8')).alerted || []); } catch { /* primo avvio */ }
  let timer = null;
  let first = null;
  let running = false;

  function save() {
    try {
      fs.mkdirSync(path.dirname(statePath), { recursive: true });
      const temporary = `${statePath}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify({ alerted: [...alerted] }));
      fs.renameSync(temporary, statePath);
    } catch (error) { logger?.warn?.('Stato dell\'avviso disco non salvato.', { error: error?.message }); }
  }

  /** Un controllo; restituisce le unità appena segnalate. */
  async function checkNow() {
    if (running) return [];
    running = true;
    try {
      const drives = await readDrives();
      const fresh = [];
      let changed = false;
      for (const drive of drives) {
        if (isLow(drive, rules)) {
          if (!alerted.has(drive.name)) { alerted.add(drive.name); fresh.push(drive.name); changed = true; }
        } else if (alerted.has(drive.name) && hasRecovered(drive, rules)) {
          alerted.delete(drive.name);
          changed = true;
        }
      }
      if (changed) save();
      if (fresh.length) {
        logger?.warn?.('Spazio su disco quasi esaurito.', { drives: fresh });
        notify('disk-low');
      }
      return fresh;
    } catch (error) {
      logger?.warn?.('Controllo dello spazio su disco non riuscito.', { error: error?.message });
      return [];
    } finally { running = false; }
  }

  function start() {
    stop();
    first = setTimeout(checkNow, rules.firstCheckMs);
    first.unref?.();
    timer = setInterval(checkNow, rules.intervalMs);
    timer.unref?.();
    return () => stop();
  }

  function stop() {
    clearTimeout(first);
    clearInterval(timer);
    first = null;
    timer = null;
  }

  return { start, stop, checkNow, alerted: () => [...alerted] };
}

// #endregion

module.exports = { createDiskSpaceWatch, isLow, hasRecovered, readWindowsDrives, RULES };
