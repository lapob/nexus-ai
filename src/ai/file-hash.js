/**
 * @module ai/file-hash
 * @description SHA-256 di un file letto a blocchi, annullabile.
 */
const fs = require('node:fs');
const crypto = require('node:crypto');

async function hashFile(file, signal) {
  signal?.throwIfAborted();
  const hash = crypto.createHash('sha256');
  // Limita gli attraversamenti fs/ASAR in Electron senza saltare byte o usare cache di fiducia.
  for await (const chunk of fs.createReadStream(file, { signal, highWaterMark: 4 * 1024 * 1024 })) {
    signal?.throwIfAborted(); hash.update(chunk);
  }
  return hash.digest('hex');
}

module.exports = { hashFile };
