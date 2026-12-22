/**
 * @module ai/model-library
 * @description Inventario dei modelli di una libreria Ollama letta dal disco, nei due formati di manifest
 * (classici e v2). fs.readdirSync elenca anche i file nascosti.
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
  } catch { return []; }
}

/** Tutti i manifest della libreria, raggruppati per nome di modello; un manifest illeggibile non ha pesi noti. */
function readManifests(library) {
  const models = new Map();
  for (const kind of MANIFEST_KINDS) {
    const root = path.join(library, kind);
    for (const file of walkFiles(root)) {
      const name = modelName(path.relative(root, file).split(path.sep));
      if (!name) continue;
      const entry = models.get(name) || { name, blobs: new Map() };
      for (const layer of manifestBlobs(file)) entry.blobs.set(layer.blob, layer.size);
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

/** Modelli della libreria con il peso totale su disco. */
function listLibraryModels(library) {
  if (!library) return [];
  return [...readManifests(library).values()].map((model) => ({
    name: model.name,
    bytes: [...model.blobs].reduce((sum, [blob, declared]) => sum + blobSize(library, blob, declared), 0)
  })).sort((left, right) => right.bytes - left.bytes || left.name.localeCompare(right.name));
}

// #endregion

module.exports = { listLibraryModels };
