/**
 * @module infrastructure/windows/program-key
 * @description Segno opaco di un programma: unisce chi pesa sul PC alla sua app aperta, senza far uscire nomi di file.
 */
const crypto = require('node:crypto');

/** Motori usati da molti programmi diversi: non dicono di quale app si tratta. */
const SHARED = new Set(['node', 'electron', 'msedgewebview2', 'explorer', 'applicationframehost', 'conhost', 'cmd', 'powershell', 'pwsh', 'java', 'javaw', 'python', 'pythonw', 'svchost', 'rundll32']);
const MOST = 8;

function programKey(name) {
  const plain = String(name || '').toLowerCase().replace(/\.exe$/, '');
  return plain && !SHARED.has(plain) ? crypto.createHash('sha256').update(`programma:${plain}`).digest('hex').slice(0, 10) : '';
}

/** I programmi di un'app, da nomi o percorsi; il campo manca se non ce n'è uno solo suo. */
function programsField(files) {
  const programs = [...new Set([...files].map((file) => programKey(String(file).split('\\').pop())))].filter(Boolean).slice(0, MOST);
  return programs.length ? { programs } : {};
}

module.exports = { programKey, programsField };
