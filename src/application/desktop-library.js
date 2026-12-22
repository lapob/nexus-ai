/**
 * @module application/desktop-library
 * @description Raccolta dei programmi del PC con le loro icone: la scrive il ponte del desktop, che vede la sessione di
 * Windows, e la legge il server per Control. Nel file ci sono nomi, identificatori opachi e immagini: nessun percorso.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { INSTALLED_APPLICATION_ID, APPLICATION_IDS } = require('../remote/desktop-presence-contract');

const FILE_NAME = 'desktop-library.json';
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const PNG_BASE64 = /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/;
const EMPTY = Object.freeze({ revision: '', applications: Object.freeze([]), icons: Object.freeze([]) });

function libraryPath(sharedDataRoot) { return path.join(path.resolve(sharedDataRoot), 'runtime', FILE_NAME); }

// #region 01 — Scrittura dal ponte

function publishDesktopLibrary(sharedDataRoot, { applications, icons }) {
  const content = { applications: applications.map(({ id, label, kind }) => ({ id, label, kind })), icons: icons.map(({ id, png }) => ({ id, png })) };
  const revision = crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 12);
  const target = libraryPath(sharedDataRoot);
  if (readDesktopLibrary(target).revision === revision) return revision;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ revision, ...content }), 'utf8');
  fs.renameSync(temporary, target);
  return revision;
}

// #endregion

// #region 02 — Lettura dal server

function readDesktopLibrary(file) {
  try {
    if (fs.statSync(file).size > MAX_FILE_BYTES) return EMPTY;
    const source = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!/^[0-9a-f]{12}$/.test(source.revision)) return EMPTY;
    const known = new Set([...APPLICATION_IDS, 'nexusnxs', 'claude']);
    const applications = source.applications.filter(({ id, label }) => INSTALLED_APPLICATION_ID.test(id) && typeof label === 'string' && label)
      .map(({ id, label, kind }) => { known.add(id); return Object.freeze({ id, label: label.slice(0, 48), kind: kind === 'game' ? 'game' : 'app' }); });
    const icons = source.icons.filter(({ id, png }) => known.has(id) && PNG_BASE64.test(png)).map(({ id, png }) => Object.freeze({ id, png }));
    return Object.freeze({ revision: source.revision, applications: Object.freeze(applications), icons: Object.freeze(icons) });
  } catch { return EMPTY; }
}

/** Rilegge il file solo quando il ponte lo ha cambiato. */
function createDesktopLibraryReader({ sharedDataRoot }) {
  const file = libraryPath(sharedDataRoot);
  let version = '';
  let library = EMPTY;
  return Object.freeze({
    read() {
      let current = '';
      try { const { mtimeMs, size } = fs.statSync(file); current = `${mtimeMs}:${size}`; } catch { return EMPTY; }
      if (current !== version) { library = readDesktopLibrary(file); version = current; }
      return library;
    }
  });
}

// #endregion

module.exports = { createDesktopLibraryReader, libraryPath, publishDesktopLibrary };
