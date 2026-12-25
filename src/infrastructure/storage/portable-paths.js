/**
 * @module infrastructure/storage/portable-paths
 * @description Disposizione dei dati locali, senza dipendere dalla lettera del disco.
 */
const path = require('node:path');

/** Cartelle dei dati. `workspace` è lo spazio di lavoro vuoto usato finché non si sceglie una cartella. */
function localDataLayout(userDataPath) {
  const root = path.resolve(userDataPath, 'data');
  return {
    root,
    database: path.join(root, 'database'),
    workspace: path.join(root, 'workspace'),
    logs: path.join(root, 'logs')
  };
}

module.exports = { localDataLayout };
