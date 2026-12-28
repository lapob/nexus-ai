/**
 * @module ai/providers/service-installation
 * @description Identità di questa installazione verso il servizio: nasce una volta, resta sul disco cifrata da Windows
 * quando possibile. Autorizzata dal proprietario, vale come chiave: non va nei log né nella finestra.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const VALID = /^[a-f0-9-]{36}$/;

/** @param {{ filePath: string, vault?: { isEncryptionAvailable(): boolean, encryptString(text: string): Buffer, decryptString(data: Buffer): string } }} options */
function serviceInstallation({ filePath, vault = null }) {
  const sealed = () => { try { return vault?.isEncryptionAvailable() === true; } catch { return false; } };
  let unreadable = false;
  try {
    const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    unreadable = Boolean(saved.sealed) && !sealed();
    const id = saved.sealed ? vault.decryptString(Buffer.from(saved.sealed, 'base64')) : String(saved.id || '');
    if (VALID.test(id)) return id;
  } catch { /* prima volta, o file di un altro utente: se ne crea una nuova */ }
  const id = crypto.randomUUID();
  // Cassaforte non ancora pronta: non si butta un'identità già autorizzata.
  if (unreadable) return id;
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(sealed() ? { sealed: vault.encryptString(id).toString('base64') } : { id }), { mode: 0o600 });
  } catch { /* disco non scrivibile: vale fino alla chiusura */ }
  return id;
}

module.exports = { serviceInstallation };