/**
 * @module infrastructure/windows/clipboard-share
 * @description Testo copiato tra PC e telefono, solo quando il proprietario lo chiede da Control.
 * Vive nella sessione desktop, dove gli appunti esistono. Niente sincronizzazione continua, niente registro del testo;
 * ciò che un gestore di password marca come riservato non lascia il PC.
 */
const TEXT_LIMIT = 8_000;
const native = (name) => `electron application/osclipboard;format="${name}"`;
const EXCLUDED = native('ExcludeClipboardContentFromMonitorProcessing');
const HISTORY = native('CanIncludeInClipboardHistory');

const failure = (message, code) => Object.assign(new Error(message), { code, status: 400 });
/** Restano tabulazioni e a capo; gli altri caratteri di controllo non servono a un testo. */
const clean = (value) => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');

function normalizeClipboardRequest(value) {
  const op = String(value?.op || '');
  if (op === 'read') return Object.freeze({ op });
  if (op !== 'write') throw failure('Comando appunti non consentito.', 'CLIPBOARD_COMMAND_INVALID');
  const text = typeof value.text === 'string' ? clean(value.text) : '';
  if (!text.trim()) throw failure('Non c’è testo da inviare.', 'CLIPBOARD_EMPTY');
  if (text.length > TEXT_LIMIT) throw failure('Testo troppo lungo: invialo come file.', 'CLIPBOARD_TOO_LONG');
  return Object.freeze({ op, text });
}

/** Nel dubbio il testo è riservato: meglio non passarlo che passare una password. */
async function isReserved(clipboard) {
  try {
    if (await clipboard.has(EXCLUDED)) return true;
    if (!await clipboard.has(HISTORY)) return false;
    for (const item of await clipboard.read()) {
      if (!item.types.includes(HISTORY)) continue;
      const flag = Buffer.from(await (await item.getType(HISTORY)).arrayBuffer());
      return flag.every((byte) => byte === 0);
    }
    return true;
  } catch { return true; }
}

function createClipboardShare({ clipboard }) {
  return {
    async execute(value) {
      const request = normalizeClipboardRequest(value);
      if (request.op === 'write') { await clipboard.writeText(request.text); return { ok: true }; }
      if (await isReserved(clipboard)) return { ok: false, reason: 'reserved' };
      const text = clean(await clipboard.readText());
      if (!text.trim()) return { ok: false, reason: 'empty' };
      return text.length > TEXT_LIMIT ? { ok: false, reason: 'long' } : { ok: true, text };
    }
  };
}

module.exports = { createClipboardShare, normalizeClipboardRequest, TEXT_LIMIT };
