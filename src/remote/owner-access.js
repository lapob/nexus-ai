/**
 * @module remote/owner-access
 * @description L'AI è solo del proprietario: un browser o un'app entrano una volta con un codice creato da Control,
 * poi il server riconosce la loro impronta. Nessun altro ottiene una sessione.
 */
const crypto = require('node:crypto');

/** Senza 0/O, 1/I/L: si legge e si detta senza errori. 31^8 ≈ 40 bit, validi pochi minuti. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 8;
const CODE_TTL_MS = 5 * 60_000;
/** Tentativi sbagliati, da chiunque, prima che il codice aperto si annulli. */
const MAX_FAILURES = 60;
const MAX_CLIENTS = 20;
const SEEN_EVERY_MS = 60_000;
const ID_PREFIX = 'web-';

// #region 01 — Codici e righe salvate

const digest = (value) => crypto.createHash('sha256').update('nexusnxs-owner-access-v1\0').update(String(value)).digest('hex');
const same = (left, right) => left.length === right.length && crypto.timingSafeEqual(Buffer.from(left), Buffer.from(right));
const cleanCode = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32);

/** Righe salvate, ricontrollate: chi non ha un'impronta valida non entra. */
function normalizeClients(value, cleanName) {
  return (Array.isArray(value) ? value : [])
    .filter((entry) => /^web-[a-f0-9-]{36}$/.test(entry?.id || '') && /^[a-f0-9]{64}$/.test(entry?.hash || ''))
    .map((entry) => ({ id: entry.id, hash: entry.hash, name: cleanName(entry.name), createdAt: Number(entry.createdAt) || 0, lastSeenAt: Number(entry.lastSeenAt) || 0 }))
    .slice(-MAX_CLIENTS);
}

// #endregion

// #region 02 — Ingresso, controllo e revoca

/**
 * @param {{ enabled: boolean, read: () => object[], write: (clients: object[]) => void, cleanName: (name: unknown) => string, now?: () => number }} options
 */
function createOwnerAccess({ enabled, read, write, cleanName, now = Date.now }) {
  /** Un solo codice alla volta, solo in memoria e solo come impronta. */
  let open = null;

  function issue() {
    let code = '';
    while (code.length < CODE_LENGTH) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
    open = { hash: digest(code), expiresAt: now() + CODE_TTL_MS, failures: 0 };
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: open.expiresAt };
  }

  /** @returns {'enrolled'|'wrong'|'voided'} */
  function enroll(installationId, code, name) {
    if (!open || open.expiresAt <= now()) { open = null; return 'wrong'; }
    if (!same(digest(cleanCode(code)), open.hash)) {
      if (++open.failures < MAX_FAILURES) return 'wrong';
      open = null;
      return 'voided';
    }
    open = null;
    const hash = digest(installationId);
    const at = now();
    const entry = { id: ID_PREFIX + crypto.randomUUID(), hash, name: cleanName(name), createdAt: at, lastSeenAt: at };
    write([...read().filter((client) => client.hash !== hash), entry].slice(-MAX_CLIENTS));
    return 'enrolled';
  }

  function find(installationId) {
    const hash = digest(installationId);
    return read().find((client) => same(client.hash, hash)) || null;
  }

  /** Chi può aprire una sessione. L'ultimo accesso si annota al più una volta al minuto. */
  function admit(installationId) {
    if (!enabled) return { allowed: true, owner: false };
    const client = find(installationId);
    if (!client) return { allowed: false, owner: false };
    if (now() - client.lastSeenAt > SEEN_EVERY_MS) write(read().map((entry) => (entry === client ? { ...entry, lastSeenAt: now() } : entry)));
    return { allowed: true, owner: true, id: client.id };
  }

  function revoke(id) {
    const kept = read().filter((client) => client.id !== String(id));
    if (kept.length === read().length) return false;
    write(kept);
    return true;
  }

  return {
    enabled, issue, enroll, admit, revoke,
    owns: (id) => String(id || '').startsWith(ID_PREFIX),
    /** Stessa forma dei dispositivi: Control li mostra e li revoca nello stesso elenco. */
    list: () => read().map(({ id, name, createdAt, lastSeenAt }) => ({ id, name, scope: 'chat', createdAt, lastSeenAt }))
  };
}

// #endregion

module.exports = { createOwnerAccess, normalizeClients, CODE_TTL_MS, MAX_FAILURES };