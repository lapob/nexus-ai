#!/usr/bin/env node
/**
 * @module scripts/tag-control-release
 * @description Segna con un tag Git il codice dell'APK di Control appena installato: `control-<versione>` sul commit
 * corrente, così si sa sempre quale codice gira sul telefono. Rifiuta se l'app Android ha modifiche non
 * committate (il tag non descriverebbe l'APK) o se il tag esiste già su un altro commit.
 * Archivia anche l'APK di quella versione in `release-android/archivio/` (con il suo SHA-256), così si
 * torna indietro in un minuto; la pulizia delle release ignora le sottocartelle e non lo tocca.
 * L'APK dell'orologio dello stesso codice va nello stesso archivio: da lì l'orologio si aggiorna attraverso il tunnel.
 * Uso: npm run android:tag            crea il tag locale e archivia l'APK
 *      npm run android:tag -- --push  invia anche il tag a origin
 */
'use strict';

// #region Percorsi e versione
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const gradle = path.join(root, 'android', 'NexusConsole', 'app', 'build.gradle');
const wearGradle = path.join(root, 'android', 'NexusConsole', 'wear', 'build.gradle');
const releaseRoot = path.join(root, 'release-android');
const whatsNew = path.join(root, 'android', 'NexusConsole', 'app', 'src', 'main', 'java', 'local', 'nexus', 'console', 'WhatsNewCard.java');

function git(...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function controlVersion(source) {
  const match = /versionName\s+"(\d+\.\d+\.\d+)-nexus-control"/.exec(source);
  if (!match) throw new Error('versionName di Control non trovato in build.gradle.');
  return match[1];
}
// #endregion

// #region Archivio APK
/**
 * Copia l'APK della versione nell'archivio. Rifiuta un APK compilato prima del commit taggato (il codice
 * non coinciderebbe) e non sovrascrive mai un archivio esistente con un contenuto diverso.
 */
function archiveApk({ version, commitTime, releaseDir = releaseRoot, name = 'NexusNXS-Control', suffix = '-nexus-control' }) {
  const source = path.join(releaseDir, `${name}-${version}${suffix}.apk`);
  if (!fs.existsSync(source)) return { archived: false, reason: `APK ${version} non trovato: compila con npm run android:console.` };
  if (fs.statSync(source).mtimeMs < commitTime * 1000) return { archived: false, reason: 'APK compilato prima del commit: ricompila, poi ripeti android:tag.' };
  const data = fs.readFileSync(source);
  const sha256 = createHash('sha256').update(data).digest('hex');
  const archiveDir = path.join(releaseDir, 'archivio');
  const target = path.join(archiveDir, `${name}-${version}.apk`);
  fs.mkdirSync(archiveDir, { recursive: true });
  if (fs.existsSync(target)) {
    const previous = createHash('sha256').update(fs.readFileSync(target)).digest('hex');
    if (previous !== sha256) return { archived: false, reason: `Archivio ${version} già presente con un APK diverso: lasciato intatto.` };
    return { archived: true, target, sha256, already: true };
  }
  fs.writeFileSync(target, data);
  let digests = `${sha256}  ${path.basename(target)}\n`;
  // Il profilo di compilazione segue la sua APK: senza, l'aggiornamento resta valido e parte solo un po' più lento.
  const profile = source.replace(/\.apk$/, '.dm');
  if (fs.existsSync(profile)) {
    const bytes = fs.readFileSync(profile);
    fs.writeFileSync(target.replace(/\.apk$/, '.dm'), bytes);
    digests += `${createHash('sha256').update(bytes).digest('hex')}  ${path.basename(target).replace(/\.apk$/, '.dm')}\n`;
  }
  fs.writeFileSync(`${target}.sha256`, digests);
  return { archived: true, target, sha256 };
}

/** Righe di `WhatsNewCard.NOTES`: le stesse novità che Control mostra dopo l'aggiornamento. */
function controlNotes(source) {
  const block = /static final String\[\] NOTES = \{([\s\S]*?)\};/.exec(source);
  if (!block) return [];
  return [...block[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => JSON.parse(`"${match[1]}"`));
}

/** Scrive le note accanto all'APK archiviato, per la scheda Aggiornamento del canale privato. */
function writeReleaseNotes({ version, notes, releaseDir = releaseRoot }) {
  if (!notes.length) return false;
  const target = path.join(releaseDir, 'archivio', `NexusNXS-Control-${version}.notes.json`);
  fs.writeFileSync(target, `${JSON.stringify(notes, null, 2)}\n`);
  return true;
}
// #endregion

// #region Tag
function main() {
  const version = controlVersion(fs.readFileSync(gradle, 'utf8'));
  const tag = `control-${version}`;
  const dirty = git('status', '--porcelain', '--', 'android');
  if (dirty) throw new Error(`L'app Android ha modifiche non committate: committale prima di creare ${tag}.`);
  const head = git('rev-parse', 'HEAD');
  let existing = '';
  try { existing = git('rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`); } catch { existing = ''; }
  if (existing && existing !== head) throw new Error(`${tag} esiste già su un altro commit (${existing.slice(0, 7)}).`);
  if (!existing) git('tag', '-a', tag, '-m', `Control ${version}`);
  console.log(`${existing ? 'Tag già presente' : 'Tag creato'}: ${tag} → ${head.slice(0, 7)}`);
  const commitTime = Number(git('log', '-1', '--format=%ct', head));
  const archive = archiveApk({ version, commitTime });
  console.log(archive.archived ? `APK archiviato: ${path.relative(root, archive.target)} (SHA-256 ${archive.sha256.slice(0, 12)}…)` : archive.reason);
  if (archive.archived) {
    const notes = controlNotes(fs.readFileSync(whatsNew, 'utf8'));
    if (writeReleaseNotes({ version, notes })) console.log(`Note archiviate: ${notes.length} righe.`);
  }
  const wear = /versionName\s+"(\d+\.\d+\.\d+)"/.exec(fs.readFileSync(wearGradle, 'utf8'))?.[1];
  if (wear) {
    const watch = archiveApk({ version: wear, commitTime, name: 'NexusNXS-Wear', suffix: '' });
    console.log(watch.archived ? `Orologio archiviato: ${path.relative(root, watch.target)} (SHA-256 ${watch.sha256.slice(0, 12)}…)` : watch.reason);
  }
  if (process.argv.includes('--push')) {
    git('push', 'origin', `refs/tags/${tag}`);
    console.log(`Inviato a origin: ${tag}`);
  }
}
// #endregion

if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exit(1); }
}

module.exports = { archiveApk, controlVersion, controlNotes, writeReleaseNotes };
