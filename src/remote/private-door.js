/**
 * @module remote/private-door
 * @description La porta del proprietario sul suo PC. Il server scrive nella cartella personale dell'utente un indirizzo interno
 * e una chiave nuova a ogni avvio; l'app sullo stesso PC la legge ed entra da dentro, senza passare da Internet.
 * Una pagina web, un altro utente o un altro computer non possono leggerla.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HEADER = 'x-nexus-private';
const DEFAULT_PATH = path.join(os.homedir(), '.nexusnxs', 'private-door.json');
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/** Chi passa da un intermediario (tunnel, rete privata) non è «da dentro», anche se la connessione è locale. */
const FORWARDED = ['cf-ray', 'cf-connecting-ip', 'cf-visitor', 'cdn-loop', 'x-forwarded-for', 'x-forwarded-host', 'forwarded', 'tailscale-user-login'];

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

/** Lato server. */
function createPrivateDoor({ filePath = '' } = {}) {
  const key = crypto.randomBytes(32).toString('base64url'), expected = digest(key);

  return {
    open(port) {
      if (!filePath) return;
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const draft = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(draft, JSON.stringify({ url: `http://127.0.0.1:${port}`, key }), { mode: 0o600 });
      fs.renameSync(draft, filePath);
    },
    /** Toglie solo la propria chiave: un server appena ripartito può averne già scritta un'altra. */
    close() { if (filePath && readPrivateDoor(filePath)?.key === key) fs.rmSync(filePath, { force: true }); },
    admits(request) {
      const supplied = request.headers?.[HEADER];
      return typeof supplied === 'string' && supplied.length <= 128
        && LOOPBACK.has(String(request.socket?.remoteAddress || ''))
        && !FORWARDED.some((name) => request.headers[name] !== undefined)
        && crypto.timingSafeEqual(digest(supplied), expected);
    }
  };
}

/** Lato app: null se su questo PC non c'è un server del proprietario. */
function readPrivateDoor(filePath = DEFAULT_PATH) {
  try {
    const { url, key } = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return /^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(url) && /^[\w-]{43}$/.test(key) ? { url, key } : null;
  } catch { return null; }
}

module.exports = { createPrivateDoor, readPrivateDoor, HEADER, DEFAULT_PATH };