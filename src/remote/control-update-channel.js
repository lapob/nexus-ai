/**
 * @module remote/control-update-channel
 * @description Canale privato di aggiornamento di NexusNXS Control. Il server offre l'ultima APK archiviata
 * da `npm run android:tag` (release-android/archivio) solo ai dispositivi con scope console, sullo stesso
 * ingresso già usato da Control (Tailscale o tunnel). Ogni consegna verifica l'impronta SHA-256 scritta al
 * momento del tag; Android, a sua volta, accetta l'aggiornamento solo se la firma coincide con l'app installata.
 * Lo stesso archivio e le stesse verifiche servono anche l'app dell'orologio (`product: 'wear'`).
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_DIRECTORY = path.resolve(__dirname, '../../release-android/archivio');
const PACKAGE_PATTERNS = Object.freeze({
  control: /^NexusNXS-Control-(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.apk$/,
  wear: /^NexusNXS-Wear-(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.apk$/
});
const MAX_PACKAGE_BYTES = 64 * 1024 * 1024;
const MAX_PROFILE_BYTES = 256 * 1024;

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

/** APK archiviate, dalla più nuova alla più vecchia: solo nomi validi, nessuna lettura del contenuto. */
function archivedReleases(directory = DEFAULT_DIRECTORY, product = 'control') {
  const pattern = PACKAGE_PATTERNS[product] || PACKAGE_PATTERNS.control;
  let names;
  try { names = fs.readdirSync(directory); } catch { return []; }
  return names.map((name) => ({ name, match: pattern.exec(name) }))
    .filter(({ match }) => match)
    .map(({ name, match }) => ({ name, version: match.slice(1, 4).map(Number), file: path.join(directory, name) }))
    .sort((left, right) => compareVersions(right.version, left.version));
}

// L'impronta reale si ricalcola solo se il file cambia (dimensione o data): un'APK alterata dopo il tag
// non viene più nemmeno annunciata, non solo rifiutata al download.
const verifiedHashes = new Map();
function actualSha256(file, stat) {
  const key = `${file}:${stat.size}:${stat.mtimeMs}`;
  if (!verifiedHashes.has(key)) {
    for (const cached of verifiedHashes.keys()) if (cached.startsWith(`${file}:`)) verifiedHashes.delete(cached);
    verifiedHashes.set(key, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  }
  return verifiedHashes.get(key);
}

/** Ultima APK archiviata con impronta dichiarata e verificata; null se l'archivio manca, è vuoto o alterato. */
function latestControlRelease(directory = DEFAULT_DIRECTORY, product = 'control') {
  const best = archivedReleases(directory, product)[0];
  if (!best) return null;
  const { file } = best;
  let declared = '';
  try { declared = fs.readFileSync(`${file}.sha256`, 'utf8').trim().split(/\s+/)[0].toLowerCase(); } catch { declared = ''; }
  if (!/^[a-f0-9]{64}$/.test(declared)) return null;
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  const sizeBytes = stat.size;
  if (!(sizeBytes > 0) || sizeBytes > MAX_PACKAGE_BYTES) return null;
  try { if (actualSha256(file, stat) !== declared) return null; } catch { return null; }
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

/**
 * Cronologia per Control: ultime versioni archiviate con data, impronta abbreviata (verificabile sul PC) e novità.
 * Solo metadati già pubblici nel codice di Control; mai percorsi.
 */
function releaseHistory(directory = DEFAULT_DIRECTORY, limit = 6) {
  return archivedReleases(directory).slice(0, Math.max(1, Math.min(12, limit))).map((item) => {
    let publishedAt = 0;
    let sha256 = '';
    try { publishedAt = Math.round(fs.statSync(item.file).mtimeMs); } catch { publishedAt = 0; }
    try { sha256 = fs.readFileSync(`${item.file}.sha256`, 'utf8').trim().split(/\s+/)[0].toLowerCase(); } catch { sha256 = ''; }
    return { version: item.version.join('.'), publishedAt, sha256: /^[a-f0-9]{64}$/.test(sha256) ? sha256.slice(0, 12) : '', notes: releaseNotes(item.file).slice(0, 3) };
  });
}

/** Versione dell'app desktop e del server (package.json del progetto). */
const DESKTOP_VERSION = (() => {
  try { return String(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8')).version || ''); } catch { return ''; }
})();

/** Stato per la versione installata sul telefono: solo metadati, mai il percorso del file. */
function controlUpdateStatus(currentVersion, directory = DEFAULT_DIRECTORY) {
  const history = releaseHistory(directory);
  const base = { history, desktopVersion: DESKTOP_VERSION };
  const current = parseVersion(currentVersion);
  const latest = latestControlRelease(directory);
  if (!current || !latest) return { available: false, ...base };
  if (compareVersions(latest.version, current) <= 0) return { available: false, latestVersion: latest.versionName, ...base };
  const status = { available: true, latestVersion: latest.versionName, sizeBytes: latest.sizeBytes, sha256: latest.sha256, ...base };
  const notes = cumulativeNotes(current, directory);
  if (notes.length) status.notes = notes;
  const skipped = archivedReleases(directory).filter((item) => compareVersions(item.version, current) > 0).length;
  if (skipped > 1) status.versionsBehind = skipped;
  return status;
}

/** L'orologio chiede solo se c'è una versione più nuova: niente cronologia né versione del server. */
function wearUpdateStatus(currentVersion, directory = DEFAULT_DIRECTORY) {
  const current = parseVersion(currentVersion);
  const latest = latestControlRelease(directory, 'wear');
  if (!current || !latest || compareVersions(latest.version, current) <= 0) return { available: false };
  return { available: true, latestVersion: latest.versionName, sizeBytes: latest.sizeBytes, sha256: latest.sha256 };
}

/**
 * Chi salta versioni (es. 1.46 → 1.49) vede le novità di tutte quelle mancate, dalla più nuova,
 * senza doppioni e sempre entro cinque righe.
 */
function cumulativeNotes(current, directory = DEFAULT_DIRECTORY) {
  const notes = [];
  for (const item of archivedReleases(directory)) {
    if (compareVersions(item.version, current) <= 0) break;
    for (const note of releaseNotes(item.file)) {
      if (notes.length >= MAX_NOTES) return notes;
      if (!notes.includes(note)) notes.push(note);
    }
  }
  return notes;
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
/** Profilo di compilazione dell'APK, se c'è e la sua impronta (seconda riga del .sha256) coincide; altrimenti si fa senza. */
function compileProfile(apk) {
  try {
    const bytes = fs.readFileSync(apk.replace(/\.apk$/, '.dm'));
    const declared = fs.readFileSync(`${apk}.sha256`, 'utf8').split('\n')[1]?.trim().split(/\s+/)[0];
    return bytes.length <= MAX_PROFILE_BYTES && crypto.createHash('sha256').update(bytes).digest('hex') === declared ? bytes.toString('base64') : '';
  } catch { return ''; }
}

/** Pacchetto da consegnare: rifiuta un file cambiato dopo il tag (impronta diversa). */
function readControlPackage(versionName, directory = DEFAULT_DIRECTORY, product = 'control') {
  const latest = archivedReleases(directory, product)[0];
  if (!latest || latest.version.join('.') !== String(versionName || '')) return null;
  let declared = '';
  try { declared = fs.readFileSync(`${latest.file}.sha256`, 'utf8').trim().split(/\s+/)[0].toLowerCase(); } catch { declared = ''; }
  if (!/^[a-f0-9]{64}$/.test(declared)) return null;
  const bytes = fs.readFileSync(latest.file);
  if (!bytes.length || bytes.length > MAX_PACKAGE_BYTES) return null;
  // Sempre ricalcolata sui byte consegnati: la cache dell'annuncio non basta per la consegna.
  const actual = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actual !== declared) throw Object.assign(new Error('Impronta del pacchetto Control non valida.'), { code: 'CONTROL_PACKAGE_TAMPERED' });
  const profile = compileProfile(latest.file);
  return { versionName: latest.version.join('.'), sizeBytes: bytes.length, sha256: actual, data: bytes.toString('base64'), ...(profile ? { profile } : {}) };
}

// #endregion

module.exports = { latestControlRelease, controlUpdateStatus, wearUpdateStatus, readControlPackage, releaseNotes, startControlUpdateWatch, parseVersion, compareVersions, DEFAULT_DIRECTORY };
