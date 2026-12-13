/**
 * @module agents/approval-relay
 * @description Ponte locale tra la finestra desktop (dove nascono le richieste di consenso dell'agente) e il server
 * headless (che parla con Control sul telefono). Sono due processi distinti con la stessa cartella dati condivisa:
 * la finestra pubblica un'istantanea compatta delle richieste in attesa; il server la legge e può solo chiedere un
 * RIFIUTO. L'approvazione resta sul computer: dal telefono un'azione si può fermare, mai autorizzare.
 *
 * File (cartella `agent-relay` nei dati locali, permessi 0600):
 * - `approvals.json`: { version, updatedAt, owner, approvals[] } riscritto a ogni cambio e come battito ogni 5 s;
 * - `denials.json`:   { version, denials: { [ticketId]: at } } scritto dal server, consumato dalla finestra.
 */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// #region Formato

const VERSION = 1;
const STALE_MS = 15_000;
const TICKET_ID = /^[A-Za-z0-9-]{8,128}$/;
const MAX_APPROVALS = 8;
const MAX_FILES = 6;
const MAX_LINES = 10;

const clip = (value, limit) => String(value ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, limit);

/** Riassunto di una scheda di revisione per un telefono: file, conteggi e poche righe cambiate (mai l'intero file). */
function compactApproval(detail) {
  const files = Array.isArray(detail?.files) ? detail.files : [];
  return {
    ticketId: clip(detail?.ticketId, 128),
    label: clip(detail?.label || detail?.tool, 80),
    tool: clip(detail?.tool, 40),
    risk: clip(detail?.risk, 20),
    expiresAt: Number(detail?.expiresAt) || 0,
    ...(detail?.command ? { command: clip(detail.command, 240) } : {}),
    added: files.reduce((sum, file) => sum + (Number(file.added) || 0), 0),
    removed: files.reduce((sum, file) => sum + (Number(file.removed) || 0), 0),
    fileCount: files.length,
    files: files.slice(0, MAX_FILES).map((file) => ({
      path: clip(file.path, 200),
      status: file.status === 'created' ? 'created' : 'modified',
      added: Number(file.added) || 0,
      removed: Number(file.removed) || 0,
      lines: (file.hunks || []).flatMap((hunk) => hunk.lines || []).filter((line) => line.kind === '+' || line.kind === '-')
        .slice(0, MAX_LINES).map((line) => `${line.kind}${clip(line.text, 120)}`)
    }))
  };
}

// #endregion

// #region File condivisi

function writeAtomic(target, value) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporary, target);
}

function readJson(target, limit = 256 * 1024) {
  try {
    if (!fs.existsSync(target) || fs.statSync(target).size > limit) return null;
    return JSON.parse(fs.readFileSync(target, 'utf8'));
  } catch { return null; }
}

/**
 * @param {{ directory: string, now?: () => number }} options
 */
function createApprovalRelay({ directory, now = () => Date.now() } = {}) {
  if (!directory) throw new Error('Cartella del ponte approvazioni mancante.');
  const approvalsPath = path.join(directory, 'approvals.json');
  const denialsPath = path.join(directory, 'denials.json');
  const owner = `${process.pid}`;
  return {
    /** Lato finestra: pubblica le richieste aperte (vuoto = nessuna). */
    publish(details) {
      const approvals = (details || []).slice(0, MAX_APPROVALS).map(compactApproval).filter((item) => TICKET_ID.test(item.ticketId));
      writeAtomic(approvalsPath, { version: VERSION, updatedAt: now(), owner, approvals });
    },
    /** Lato finestra: rifiuti chiesti dal telefono per i ticket ancora aperti; li consuma. */
    takeDenials(openIds) {
      const record = readJson(denialsPath);
      const denials = record?.version === VERSION && record.denials && typeof record.denials === 'object' ? record.denials : {};
      const ids = Object.keys(denials).filter((id) => TICKET_ID.test(id));
      if (!ids.length) return [];
      const open = new Set(openIds);
      const taken = ids.filter((id) => open.has(id));
      const remaining = Object.fromEntries(ids.filter((id) => !open.has(id) && now() - Number(denials[id]) < 60_000).map((id) => [id, denials[id]]));
      writeAtomic(denialsPath, { version: VERSION, denials: remaining });
      return taken;
    },
    /** Lato server: istantanea valida solo se recente (la finestra potrebbe essere stata chiusa di colpo). */
    snapshot() {
      const record = readJson(approvalsPath);
      if (record?.version !== VERSION || !Array.isArray(record.approvals) || now() - Number(record.updatedAt) > STALE_MS) return { approvals: [], updatedAt: 0 };
      const approvals = record.approvals.filter((item) => TICKET_ID.test(String(item?.ticketId || '')) && Number(item.expiresAt) > now()).slice(0, MAX_APPROVALS);
      return { approvals, updatedAt: Number(record.updatedAt) };
    },
    /** Lato server: chiede di rifiutare una richiesta mostrata sul telefono. Solo rifiuto, mai approvazione. */
    requestDenial(ticketId) {
      const id = String(ticketId || '');
      if (!TICKET_ID.test(id)) throw Object.assign(new Error('Richiesta non valida.'), { code: 'INVALID_TICKET' });
      if (!this.snapshot().approvals.some((item) => item.ticketId === id)) return { status: 'not-found' };
      const record = readJson(denialsPath);
      const denials = record?.version === VERSION && record.denials && typeof record.denials === 'object' ? record.denials : {};
      writeAtomic(denialsPath, { version: VERSION, denials: { ...denials, [id]: now() } });
      return { status: 'requested' };
    }
  };
}

// #endregion

// #region Collegamento al broker

/**
 * Collega il broker delle approvazioni al ponte: pubblica a ogni cambio, battito ogni 5 s finché c'è qualcosa in
 * attesa, e controlla i rifiuti dal telefono ogni secondo (solo mentre c'è una richiesta aperta).
 */
function attachApprovalRelay(broker, relay, { setTimer = setInterval, clearTimer = clearInterval, logger = null } = {}) {
  let timer = null;
  let beats = 0;
  const safely = (work) => { try { work(); } catch (error) { logger?.warn?.('Ponte approvazioni non aggiornato.', { error }); } };
  const tick = () => {
    const open = broker.list();
    if (!open.length) { stop(); safely(() => relay.publish([])); return; }
    safely(() => { for (const ticketId of relay.takeDenials(open.map((item) => item.ticketId))) broker.denyRemote(ticketId); });
    if (++beats % 5 === 0) safely(() => relay.publish(broker.list()));
  };
  const stop = () => { if (timer) { clearTimer(timer); timer = null; } };
  const changed = () => {
    safely(() => relay.publish(broker.list()));
    if (broker.list().length && !timer) { beats = 0; timer = setTimer(tick, 1_000); timer?.unref?.(); }
    if (!broker.list().length) stop();
  };
  broker.onChange(changed);
  safely(() => relay.publish([]));
  return { stop };
}

// #endregion

module.exports = { STALE_MS, attachApprovalRelay, compactApproval, createApprovalRelay };
