/**
 * @module remote/control-update-channel
 * @description Canale privato di aggiornamento di NexusNXS Control. Il server offre l'ultima APK archiviata
 * da `npm run android:tag` (release-android/archivio) solo ai dispositivi con scope console, sullo stesso
 * ingresso già usato da Control (Tailscale o tunnel). Ogni consegna verifica l'impronta SHA-256 scritta al
 * momento del tag; Android, a sua volta, accetta l'aggiornamento solo se la firma coincide con l'app installata.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_DIRECTORY = path.resolve(__dirname, '../../release-android/archivio');
const PACKAGE_PATTERN = /^NexusNXS-Control-(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.apk$/;
const MAX_PACKAGE_BYTES = 64 * 1024 * 1024;

// #region 01 — Archivio delle versioni
/** «1.34.0-nexus-control» → [1, 34, 0]; null se non è una versione di Control. */
function parseVersion(value) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:-nexus-control)?$/.exec(String(value || '').trim());
  return match ? match.slice(1, 4).map(Number) : null;
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) if (left[index] !== right[index]) return left[index] - right[index];
  return 0;
}

/** Ultima APK archiviata con la sua impronta dichiarata; null se l'archivio manca o è vuoto. */
function latestControlRelease(directory = DEFAULT_DIRECTORY) {
  let names;
  try { names = fs.readdirSync(directory); } catch { return null; }
  let best = null;
  for (const name of names) {
    const match = PACKAGE_PATTERN.exec(name);
    if (!match) continue;
    const version = match.slice(1, 4).map(Number);
    if (!best || compareVersions(version, best.version) > 0) best = { version, name };
  }
  if (!best) return null;
  const file = path.join(directory, best.name);
  let declared = '';
  try { declared = fs.readFileSync(`${file}.sha256`, 'utf8').trim().split(/\s+/)[0].toLowerCase(); } catch { declared = ''; }
  if (!/^[a-f0-9]{64}$/.test(declared)) return null;
  const sizeBytes = fs.statSync(file).size;
  if (!(sizeBytes > 0) || sizeBytes > MAX_PACKAGE_BYTES) return null;
  return { versionName: best.version.join('.'), version: best.version, file, sizeBytes, sha256: declared };
}

// #endregion

// #region 02 — Novità della versione
const MAX_NOTES = 5;
const MAX_NOTE_CHARS = 160;

/**
 * Note della versione archiviate da `npm run android:tag` accanto all'APK (`.notes.json`): solo righe di
 * testo brevi, già pubbliche nel codice di Control. Un file assente o malformato non blocca l'aggiornamento.
 */
function releaseNotes(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file.replace(/\.apk$/, '.notes.json'), 'utf8'));
    if (!Array.isArray(value)) return [];
    return value.filter((note) => typeof note === 'string' && note.trim())
      .slice(0, MAX_NOTES).map((note) => note.trim().slice(0, MAX_NOTE_CHARS));
  } catch { return []; }
}

/** Stato per la versione installata sul telefono: solo metadati, mai il percorso del file. */
function controlUpdateStatus(currentVersion, directory = DEFAULT_DIRECTORY) {
  const current = parseVersion(currentVersion);
  const latest = latestControlRelease(directory);
  if (!current || !latest) return { available: false };
  if (compareVersions(latest.version, current) <= 0) return { available: false, latestVersion: latest.versionName };
  const status = { available: true, latestVersion: latest.versionName, sizeBytes: latest.sizeBytes, sha256: latest.sha256 };
  const notes = releaseNotes(latest.file);
  if (notes.length) status.notes = notes;
  return status;
}

// #endregion

// #region 03 — Avviso di aggiornamento pronto
/**
 * Avviso «aggiornamento pronto»: il server ricorda l'ultima versione che Control ha dichiarato controllando
 * il canale e pubblica l'evento opaco `control-update` una sola volta per ogni versione archiviata più nuova.
 * Senza una versione dichiarata non avvisa: il telefono la vedrà comunque all'apertura della Panoramica.
 */
function startControlUpdateWatch({
  hub, directory = DEFAULT_DIRECTORY, stateFile, logger = null,
  intervalMs = 10 * 60_000, firstCheckMs = 30_000,
  setTimer = (callback, ms) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; },
  clearTimer = (timer) => clearTimeout(timer)
} = {}) {
  let state = { reported: '', announced: '' };
  try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; } catch { /* primo avvio */ }
  const save = () => {
    if (!stateFile) return;
    try {
      fs.mkdirSync(path.dirname(stateFile), { recursive: true });
      fs.writeFileSync(stateFile, JSON.stringify({ reported: state.reported, announced: state.announced }));
    } catch (error) { logger?.warn?.(`Stato aggiornamenti Control non salvato: ${error.message}`); }
  };
  const check = () => {
    const reported = parseVersion(state.reported);
    const latest = latestControlRelease(directory);
    if (!reported || !latest || compareVersions(latest.version, reported) <= 0) return null;
    if (state.announced === latest.versionName) return null;
    const event = hub?.publish?.('control-update', { reference: `control-${latest.versionName}` });
    if (!event) return null;
    state.announced = latest.versionName;
    save();
    return event;
  };
  let stopped = false;
  let timer = null;
  const loop = (delay) => {
    timer = setTimer(() => {
      if (stopped) return;
      try { check(); } catch (error) { logger?.warn?.(`Controllo aggiornamenti Control non riuscito: ${error.message}`); }
      loop(intervalMs);
    }, delay);
  };
  loop(firstCheckMs);
  return {
    /** Versione dichiarata da Control quando interroga il canale (scope console già verificato). */
    report(currentVersion) {
      const parsed = parseVersion(currentVersion);
      if (!parsed) return;
      const value = parsed.join('.');
      if (value === state.reported) return;
      state.reported = value;
      save();
    },
    check,
    stop() { stopped = true; if (timer) clearTimer(timer); }
  };
}

// #endregion

// #region 04 — Consegna del pacchetto
/** Pacchetto da consegnare: rifiuta un file cambiato dopo il tag (impronta diversa). */
function readControlPackage(versionName, directory = DEFAULT_DIRECTORY) {
  const latest = latestControlRelease(directory);
  if (!latest || latest.versionName !== String(versionName || '')) return null;
  const bytes = fs.readFileSync(latest.file);
  const actual = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actual !== latest.sha256) throw Object.assign(new Error('Impronta del pacchetto Control non valida.'), { code: 'CONTROL_PACKAGE_TAMPERED' });
  return { versionName: latest.versionName, sizeBytes: bytes.length, sha256: actual, data: bytes.toString('base64') };
}

// #endregion

module.exports = { latestControlRelease, controlUpdateStatus, readControlPackage, releaseNotes, startControlUpdateWatch, parseVersion, compareVersions, DEFAULT_DIRECTORY };
