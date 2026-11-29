/**
 * @module ai/model-storage
 * @description Da dove girano i modelli (copia veloce locale o copia portatile) e se la copia portatile è ancora
 * completa. Il confronto è economico: manifest per contenuto, pesi per nome (sha256-…) e dimensione, senza
 * ricalcolare gli hash dei pesi. Verso l'esterno escono solo etichette e conteggi, mai percorsi.
 */
const fs = require('node:fs');
const path = require('node:path');

// #region Confronto delle librerie

const MANIFEST_KINDS = ['manifests', 'manifests-v2'];
const MIRROR_CHECK_TTL_MS = 10 * 60 * 1000;

function listFiles(root) {
  const files = new Map();
  const visit = (directory, relative) => {
    let entries = [];
    try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(path.join(directory, entry.name), child);
      else if (entry.isFile()) files.set(child, path.join(directory, entry.name));
    }
  };
  visit(root, '');
  return files;
}

function sameFile(left, right) {
  try { return fs.readFileSync(left).equals(fs.readFileSync(right)); } catch { return false; }
}

/**
 * Cosa manca alla copia portatile rispetto a quella attiva.
 * `missingModels`: manifest assenti o diversi (un modello o un tag), `missingBlobs`/`missingBytes`: pesi assenti
 * o di dimensione diversa. Le due librerie coincidenti non hanno nulla da rispecchiare.
 */
function compareLibraries(active, portable) {
  if (path.resolve(active).toLowerCase() === path.resolve(portable).toLowerCase()) return { missingModels: 0, missingBlobs: 0, missingBytes: 0 };
  let missingModels = 0;
  for (const kind of MANIFEST_KINDS) {
    const target = listFiles(path.join(portable, kind));
    for (const [relative, file] of listFiles(path.join(active, kind))) {
      const other = target.get(relative);
      if (!other || !sameFile(file, other)) missingModels += 1;
    }
  }
  let missingBlobs = 0;
  let missingBytes = 0;
  const portableBlobs = path.join(portable, 'blobs');
  for (const [name, file] of listFiles(path.join(active, 'blobs'))) {
    let size = 0;
    try { size = fs.statSync(file).size; } catch { continue; }
    let copy = -1;
    try { copy = fs.statSync(path.join(portableBlobs, name)).size; } catch { copy = -1; }
    if (copy !== size) { missingBlobs += 1; missingBytes += size; }
  }
  return { missingModels, missingBlobs, missingBytes };
}

// #endregion

// #region Stato del generatore immagini

/** Etichetta scritta dal gestore del servizio immagini all'avvio; vale solo per il processo che l'ha scritta. */
function imageStorage({ statePath, pidPath }) {
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const pid = Number(String(fs.readFileSync(pidPath, 'utf8')).trim());
    if (state?.schemaVersion !== 1 || !['fast', 'portable'].includes(state.storage) || !Number.isInteger(pid) || pid !== state.pid) return 'unknown';
    return state.storage;
  } catch { return 'unknown'; }
}

// #endregion

// #region Rapporto per la salute del runtime

/**
 * Crea il rapporto memorizzato: il confronto delle librerie gira al massimo ogni 10 minuti.
 * `activeLibrary` e `portableLibrary` sono le librerie Ollama risolte all'avvio (uguali se non c'è copia veloce).
 */
function createModelStorageReporter({ activeLibrary, portableLibrary, imageStatePath, imagePidPath, now = Date.now, ttlMs = MIRROR_CHECK_TTL_MS }) {
  let cached = null;
  const fast = Boolean(activeLibrary && portableLibrary)
    && path.resolve(activeLibrary).toLowerCase() !== path.resolve(portableLibrary).toLowerCase();
  return function report() {
    const at = now();
    if (!cached || at - cached.checkedAt >= ttlMs) {
      const mirror = fast ? compareLibraries(activeLibrary, portableLibrary) : { missingModels: 0, missingBlobs: 0, missingBytes: 0 };
      cached = { checkedAt: at, mirror };
    }
    return {
      chat: fast ? 'fast' : 'portable',
      images: imageStorage({ statePath: imageStatePath, pidPath: imagePidPath }),
      portableInSync: cached.mirror.missingModels === 0 && cached.mirror.missingBlobs === 0,
      missingModels: cached.mirror.missingModels,
      missingBytes: cached.mirror.missingBytes,
      checkedAt: cached.checkedAt
    };
  };
}

// #endregion

module.exports = { compareLibraries, imageStorage, createModelStorageReporter, MIRROR_CHECK_TTL_MS };
