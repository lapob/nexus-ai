/**
 * @module ai/model-library
 * @description Inventario e rimozione dei modelli di una libreria Ollama letta dal disco: manifest classici e v2,
 * pesi condivisi contati per riferimento. Un peso si cancella solo se nessun altro manifest lo usa: copie
 * nascoste, tag doppi e manifest nei due formati contano tutti (fs.readdirSync elenca anche i file nascosti).
 */
const fs = require('node:fs');
const path = require('node:path');

// #region 01 — Lettura dei manifest

const MANIFEST_KINDS = Object.freeze(['manifests', 'manifests-v2']);
const OFFICIAL_HOSTS = new Set(['registry.ollama.ai', 'ollama.com']);
const DIGEST = /^sha256[:-]([a-f0-9]{64})$/;

function walkFiles(root) {
  const files = [];
  const visit = (directory) => {
    let entries = [];
    try { entries = fs.readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const child = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(child);
      else if (entry.isFile()) files.push(child);
    }
  };
  visit(root);
  return files;
}

/** «registry.ollama.ai/library/qwen3/14b» → «qwen3:14b»; altri host e namespace restano nel nome. */
function modelName(parts) {
  if (parts.length < 4) return '';
  const [host, namespace, ...rest] = parts;
  const tag = rest.pop();
  const repository = rest.join('/');
  if (!repository || !tag) return '';
  const prefix = OFFICIAL_HOSTS.has(host) ? (namespace === 'library' ? '' : `${namespace}/`) : `${host}/${namespace}/`;
  return `${prefix}${repository}:${tag}`;
}

function blobName(digest) {
  const match = DIGEST.exec(String(digest || ''));
  return match ? `sha256-${match[1]}` : '';
}

function manifestBlobs(file) {
  try {
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    return [manifest?.config, ...(Array.isArray(manifest?.layers) ? manifest.layers : [])]
      .map((layer) => ({ blob: blobName(layer?.digest), size: Math.max(0, Number(layer?.size) || 0) }))
      .filter((layer) => layer.blob);
  } catch { return null; }
}

/** Tutti i manifest della libreria, raggruppati per nome di modello. Un manifest illeggibile è un modello senza pesi noti. */
function readManifests(library) {
  const models = new Map();
  for (const kind of MANIFEST_KINDS) {
    const root = path.join(library, kind);
    for (const file of walkFiles(root)) {
      const name = modelName(path.relative(root, file).split(path.sep));
      if (!name) continue;
      const entry = models.get(name) || { name, files: [], blobs: new Map(), readable: true };
      entry.files.push(file);
      const blobs = manifestBlobs(file);
      if (!blobs) entry.readable = false;
      for (const layer of blobs || []) entry.blobs.set(layer.blob, layer.size);
      models.set(name, entry);
    }
  }
  return models;
}

function blobSize(library, blob, declared) {
  try { return fs.statSync(path.join(library, 'blobs', blob)).size; } catch { return declared; }
}

// #endregion

// #region 02 — Inventario

/**
 * Modelli della libreria con peso totale e spazio che la loro rimozione libererebbe davvero
 * (`freeableBytes`: solo i pesi che nessun altro modello usa).
 */
function listLibraryModels(library) {
  if (!library) return [];
  const models = readManifests(library);
  const references = new Map();
  for (const model of models.values()) for (const blob of model.blobs.keys()) references.set(blob, (references.get(blob) || 0) + 1);
  return [...models.values()].map((model) => {
    let bytes = 0;
    let freeableBytes = 0;
    for (const [blob, declared] of model.blobs) {
      const size = blobSize(library, blob, declared);
      bytes += size;
      if (references.get(blob) === 1) freeableBytes += size;
    }
    return { name: model.name, bytes, freeableBytes, readable: model.readable };
  }).sort((left, right) => right.bytes - left.bytes || left.name.localeCompare(right.name));
}

// #endregion

// #region 03 — Rimozione con conteggio dei riferimenti

function removeEmptyParents(file, stop) {
  let directory = path.dirname(file);
  const boundary = path.resolve(stop);
  while (path.resolve(directory).startsWith(boundary + path.sep)) {
    try {
      if (fs.readdirSync(directory).length) return;
      fs.rmdirSync(directory);
    } catch { return; }
    directory = path.dirname(directory);
  }
}

/**
 * Cancella definitivamente un modello: i suoi manifest (tutti i formati) e i pesi rimasti senza riferimenti,
 * con i relativi metadati. Un manifest illeggibile altrove blocca la pulizia dei pesi: meglio lasciare spazio
 * occupato che cancellare un peso forse ancora in uso.
 */
function removeLibraryModel(library, name) {
  const models = readManifests(library);
  const target = models.get(String(name || ''));
  if (!target) return { removed: false, freedBytes: 0 };
  models.delete(target.name);
  const stillUsed = new Set();
  let unknownReferences = false;
  for (const model of models.values()) {
    if (!model.readable) unknownReferences = true;
    for (const blob of model.blobs.keys()) stillUsed.add(blob);
  }
  for (const file of target.files) {
    fs.rmSync(file, { force: true });
    removeEmptyParents(file, path.join(library, MANIFEST_KINDS.find((kind) => file.startsWith(path.join(library, kind) + path.sep)) || 'manifests'));
  }
  let freedBytes = 0;
  if (!unknownReferences) {
    for (const [blob, declared] of target.blobs) {
      if (stillUsed.has(blob)) continue;
      const file = path.join(library, 'blobs', blob);
      const size = blobSize(library, blob, declared);
      try { fs.rmSync(file); freedBytes += size; } catch (error) { if (error?.code !== 'ENOENT') throw error; }
      fs.rmSync(path.join(library, 'metadata', `${blob}.json`), { force: true });
    }
  }
  return { removed: true, freedBytes, blobsKept: unknownReferences };
}

// #endregion

module.exports = { listLibraryModels, removeLibraryModel, modelName, MANIFEST_KINDS };
