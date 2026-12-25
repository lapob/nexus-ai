/**
 * @module remote/device-admission
 * @description Ammissione dei dispositivi Control. Essere nella rete privata non basta: il dispositivo prova di avere la
 * sua chiave hardware e il proprietario lo approva, sul PC o da un dispositivo già collegato, confrontando un numero.
 *
 * Una chiave già approvata rientra da sola, ma solo firmando. La richiesta per il PC passa da un file nella cartella dati
 * (il server gira senza schermo, la scheda la mostra il Desktop Bridge), come l'avviso di spegnimento.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// #region 01 — Limiti e passaggio di consegne con il PC

const REQUEST_MS = 3 * 60_000;
const MAX_PENDING = 3;
const HOUR = 3_600_000;
/** Richieste nuove in un'ora: per chiave e in tutto. Oltre, il PC non mostra più nulla. */
const KEY_REQUESTS = 3;
const ALL_REQUESTS = 10;

const requestPath = (root) => path.join(root, 'device-admission.json');
const decisionPath = (root) => path.join(root, 'device-admission-decision.json');

function writeAtomic(file, value) {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/** La richiesta da mostrare sul PC, se è ancora valida. */
function readAdmissionRequest(root, now = Date.now()) {
  const value = readJson(requestPath(root));
  return value && /^[\w-]{16,64}$/.test(value.id || '') && /^\d{2}$/.test(value.code || '') && Number(value.expiresAt) > now
    ? { id: value.id, name: String(value.name || '').slice(0, 80), code: value.code, expiresAt: Number(value.expiresAt) } : null;
}

const writeAdmissionDecision = (root, id, allow) => writeAtomic(decisionPath(root), { id, allow: allow === true });

// #endregion

// #region 02 — Richieste in attesa e decisioni

class DeviceAdmission {
  constructor({ directory = '', now = Date.now, onChange = () => {} } = {}) {
    this.directory = directory;
    this.now = now;
    this.onChange = onChange;
    this.pending = new Map();
    this.asked = [];
    if (directory) this.clearFiles();
  }

  clearFiles() {
    for (const file of [requestPath(this.directory), decisionPath(this.directory)]) try { fs.rmSync(file, { force: true }); } catch { /* occupato: scade da sé */ }
  }

  sweep() {
    const now = this.now();
    for (const [keyId, entry] of this.pending) if (entry.expiresAt <= now) this.pending.delete(keyId);
    this.asked = this.asked.filter((entry) => now - entry.at < HOUR);
  }

  /** Richiesta di questa chiave: quella in corso o una nuova; null se se ne sono viste troppe. */
  request({ keyId, name, foreign = false }) {
    this.sweep();
    const current = this.pending.get(keyId);
    if (current) return current;
    if (this.pending.size >= MAX_PENDING || this.asked.length >= ALL_REQUESTS || this.asked.filter((entry) => entry.keyId === keyId).length >= KEY_REQUESTS) return null;
    this.asked.push({ keyId, at: this.now() });
    const taken = new Set([...this.pending.values()].map((entry) => entry.code));
    let code;
    do code = String(crypto.randomInt(10, 100)); while (taken.has(code));
    const entry = { id: crypto.randomUUID(), keyId, name, code, foreign, decision: '', expiresAt: this.now() + REQUEST_MS };
    this.pending.set(keyId, entry);
    this.publish();
    this.onChange(entry, 'requested');
    return entry;
  }

  /** In attesa di una risposta, per chi è già collegato. */
  list() {
    this.sweep();
    return [...this.pending.values()].filter((entry) => !entry.decision).map(({ id, name, code, foreign, expiresAt }) => ({ id, name, code, foreign, expiresAt }));
  }

  /** `local`: deciso sul PC. Un account diverso da quello del proprietario si ammette solo da lì. */
  decide(id, allow, { local = false } = {}) {
    this.sweep();
    const entry = [...this.pending.values()].find((item) => item.id === id && !item.decision);
    if (!entry) return 'missing';
    if (allow && entry.foreign && !local) return 'pc-only';
    entry.decision = allow ? 'allowed' : 'refused';
    this.publish();
    this.onChange(entry, entry.decision);
    return entry.decision;
  }

  /** Esito per la chiave che ha chiesto; un'ammissione si usa una volta sola. */
  outcome(keyId) {
    if (this.directory) {
      const decision = readJson(decisionPath(this.directory));
      if (decision) {
        try { fs.rmSync(decisionPath(this.directory), { force: true }); } catch { /* si rilegge: la decisione vale una volta */ }
        this.decide(String(decision.id || ''), decision.allow === true, { local: true });
      }
    }
    this.sweep();
    const entry = this.pending.get(keyId);
    if (entry?.decision === 'allowed') this.pending.delete(keyId);
    return entry?.decision || '';
  }

  publish() {
    if (!this.directory) return;
    const next = [...this.pending.values()].find((entry) => !entry.decision);
    try {
      if (next) writeAtomic(requestPath(this.directory), { id: next.id, name: next.name, code: next.code, expiresAt: next.expiresAt });
      else fs.rmSync(requestPath(this.directory), { force: true });
    } catch { /* cartella non scrivibile: resta l'approvazione da un dispositivo collegato */ }
  }
}

// #endregion

module.exports = { DeviceAdmission, readAdmissionRequest, writeAdmissionDecision, REQUEST_MS };
