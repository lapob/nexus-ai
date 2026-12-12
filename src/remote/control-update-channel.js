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

/** Stato per la versione installata sul telefono: solo metadati, mai il percorso del file. */
function controlUpdateStatus(currentVersion, directory = DEFAULT_DIRECTORY) {
  const current = parseVersion(currentVersion);
  const latest = latestControlRelease(directory);
  if (!current || !latest) return { available: false };
  if (compareVersions(latest.version, current) <= 0) return { available: false, latestVersion: latest.versionName };
  return { available: true, latestVersion: latest.versionName, sizeBytes: latest.sizeBytes, sha256: latest.sha256 };
}

/** Pacchetto da consegnare: rifiuta un file cambiato dopo il tag (impronta diversa). */
function readControlPackage(versionName, directory = DEFAULT_DIRECTORY) {
  const latest = latestControlRelease(directory);
  if (!latest || latest.versionName !== String(versionName || '')) return null;
  const bytes = fs.readFileSync(latest.file);
  const actual = crypto.createHash('sha256').update(bytes).digest('hex');
  if (actual !== latest.sha256) throw Object.assign(new Error('Impronta del pacchetto Control non valida.'), { code: 'CONTROL_PACKAGE_TAMPERED' });
  return { versionName: latest.versionName, sizeBytes: bytes.length, sha256: actual, data: bytes.toString('base64') };
}

module.exports = { latestControlRelease, controlUpdateStatus, readControlPackage, parseVersion, compareVersions, DEFAULT_DIRECTORY };
