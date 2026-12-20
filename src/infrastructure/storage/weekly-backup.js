/**
 * @module infrastructure/storage/weekly-backup
 * @description Backup settimanale cifrato di chat, memoria, progetti e impostazioni su un disco diverso dai dati.
 *
 * Riusa gli snapshot verificati per versione (manifest SHA-256, SQLite coerente) con una chiave AES-256-GCM propria:
 * la chiave è protetta da Windows (DPAPI dell'utente) e ne esiste una copia accanto ai backup, così un guasto del
 * disco dei dati non rende illeggibili le copie. Limite onesto: servono lo stesso utente Windows e lo stesso PC
 * (o il suo profilo). Il ripristino non tocca i database aperti: si prepara, il server si riavvia e lo applica
 * all'accensione, dopo aver salvato una copia dello stato attuale.
 *
 * Prova di ripristino mensile: l'ultimo backup viene ripristinato per intero in una cartella usa e getta accanto ai
 * backup (mai nei dati), ogni database passa quick_check, poi la cartella sparisce. L'esito arriva su Control.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { restoreSnapshot, snapshotUserData, verifySnapshot } = require('./version-snapshot');
const { quickCheckDatabase } = require('./sqlite-durability');

const WEEK_MS = 7 * 24 * 60 * 60_000;
const MONTH_MS = 30 * 24 * 60 * 60_000;
const KEEP = 4;
const MAGIC = Buffer.from('NXB1');
const KEY_FILE = 'backup-key.dpapi';
const SAFETY_DIR = 'prima-del-ripristino';
const ID_PATTERN = /^settimana-\d{4}-\d{2}-\d{2}$/;

function backupError(message, code) {
  return Object.assign(new Error(message), { code });
}

function encryptWithKey(key, bytes) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), ciphertext]);
}

function decryptWithKey(key, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 33 || !bytes.subarray(0, 4).equals(MAGIC)) throw backupError('Copia di backup non valida.', 'BACKUP_INVALID');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, bytes.subarray(4, 16));
  decipher.setAuthTag(bytes.subarray(16, 32));
  return Buffer.concat([decipher.update(bytes.subarray(32)), decipher.final()]);
}

/**
 * @param {object} options
 * @param {string} options.dataRoot dati del server (.nexus-data)
 * @param {string} options.backupRoot cartella dei backup su un altro disco
 * @param {{protectSecret:(v:string)=>string, unprotectSecret:(v:string)=>string}} options.secrets DPAPI
 */
function createWeeklyBackup({ dataRoot, backupRoot, secrets, logger = null, notify = () => {}, now = () => Date.now(), intervalMs = WEEK_MS, keep = KEEP, rehearsalMs = MONTH_MS } = {}) {
  const markerPath = path.join(dataRoot, 'runtime', 'restore-pending.json');
  const rehearsalPath = path.join(dataRoot, 'runtime', 'restore-test.json');
  const keyCopies = [path.join(backupRoot, KEY_FILE), path.join(dataRoot, 'runtime', KEY_FILE)];
  let cachedKey = null;
  let timers = [];
  let running = false;

  // #region Chiave

  function loadKey({ create = false } = {}) {
    if (cachedKey) return cachedKey;
    for (const file of keyCopies) {
      try {
        const key = Buffer.from(secrets.unprotectSecret(fs.readFileSync(file, 'utf8').trim()), 'base64');
        if (key.length === 32) { cachedKey = key; break; }
      } catch { /* copia assente o di un altro utente: si prova la successiva */ }
    }
    if (!cachedKey && create) {
      const key = crypto.randomBytes(32);
      const wrapped = secrets.protectSecret(key.toString('base64'));
      for (const file of keyCopies) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, wrapped, { mode: 0o600 });
      }
      cachedKey = key;
    }
    if (!cachedKey) throw backupError('Chiave dei backup non disponibile per questo utente Windows.', 'BACKUP_KEY_UNAVAILABLE');
    // Una copia mancante (disco sostituito) si ricrea da quella rimasta.
    for (const file of keyCopies) {
      if (fs.existsSync(file)) continue;
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, secrets.protectSecret(cachedKey.toString('base64')), { mode: 0o600 }); } catch { /* resta l'altra copia */ }
    }
    return cachedKey;
  }

  // #endregion

  // #region Elenco e creazione

  function list() {
    let entries = [];
    try { entries = fs.readdirSync(backupRoot, { withFileTypes: true }); } catch { return []; }
    return entries
      .filter((entry) => entry.isDirectory() && ID_PATTERN.test(entry.name))
      .map((entry) => {
        const folder = path.join(backupRoot, entry.name);
        const verification = verifySnapshot(folder);
        return {
          id: entry.name,
          createdAt: Date.parse(verification.createdAt) || fs.statSync(folder).mtimeMs,
          bytes: verification.files.reduce((sum, file) => sum + file.bytes, 0),
          files: verification.files.length,
          ok: verification.ok
        };
      })
      .sort((left, right) => right.createdAt - left.createdAt);
  }

  function lastBackupAt() {
    return list().find((entry) => entry.ok)?.createdAt || 0;
  }

  function nextBackupAt() {
    const last = lastBackupAt();
    return last ? last + intervalMs : now();
  }

  /** Crea il backup della settimana (uno al giorno al massimo: lo stesso giorno restituisce quello esistente). */
  function run() {
    if (running) throw backupError('Backup già in corso.', 'BACKUP_IN_PROGRESS');
    running = true;
    try {
      const key = loadKey({ create: true });
      const id = `settimana-${new Date(now()).toISOString().slice(0, 10)}`;
      const folder = snapshotUserData(dataRoot, id, { backupsRoot: backupRoot, keep, protect: (bytes) => encryptWithKey(key, bytes) });
      const entry = list().find((item) => item.id === path.basename(folder));
      logger?.info?.('Backup settimanale cifrato completato.', { id, files: entry?.files, bytes: entry?.bytes });
      return entry;
    } finally { running = false; }
  }

  /** Nessun backup ancora, oppure l'ultimo ha almeno una settimana. Una sola lettura dell'orologio. */
  function due() {
    const last = lastBackupAt();
    return !last || now() >= last + intervalMs;
  }

  // #endregion

  // #region Ripristino

  /** Controlla che il backup si decifri tutto e che i database siano integri: nessun file dei dati viene toccato. */
  function verifyRestorable(id) {
    if (!ID_PATTERN.test(String(id || ''))) throw backupError('Backup non valido.', 'BACKUP_INVALID');
    const folder = path.join(backupRoot, id);
    const verification = verifySnapshot(folder);
    if (!verification.ok) throw backupError('Il backup non supera la verifica di integrità.', 'BACKUP_INVALID');
    const key = loadKey();
    const scratch = fs.mkdtempSync(path.join(path.dirname(markerPath), '.restore-check-'));
    try {
      for (const file of verification.files) {
        const plain = decryptWithKey(key, fs.readFileSync(path.join(folder, file.name)));
        if (!file.name.replace(/\.protected$/, '').endsWith('.sqlite3')) continue;
        const probe = path.join(scratch, 'probe.sqlite3');
        fs.writeFileSync(probe, plain);
        let database;
        try { database = new DatabaseSync(probe, { readOnly: true }); quickCheckDatabase(database); }
        finally { database?.close(); fs.rmSync(probe, { force: true }); }
      }
    } catch (error) {
      if (error?.code) throw error;
      throw backupError('Il backup non si decifra o contiene un database danneggiato.', 'BACKUP_INVALID');
    } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
    return { id, folder, files: verification.files.length };
  }

  /** Prepara il ripristino: si applica alla prossima accensione del server. */
  function stageRestore(id) {
    const checked = verifyRestorable(id);
    fs.mkdirSync(path.dirname(markerPath), { recursive: true });
    fs.writeFileSync(markerPath, JSON.stringify({ id: checked.id, requestedAt: new Date(now()).toISOString() }));
    logger?.info?.('Ripristino del backup preparato: si applica al riavvio del server.', { id: checked.id });
    return checked;
  }

  function pendingRestore() {
    try { return JSON.parse(fs.readFileSync(markerPath, 'utf8'))?.id || ''; } catch { return ''; }
  }

  /**
   * All'accensione, prima che si aprano i database: salva lo stato attuale e applica il backup scelto.
   * Qualunque errore lascia i dati correnti come sono.
   */
  function applyPendingRestore() {
    const id = pendingRestore();
    if (!id) return null;
    fs.rmSync(markerPath, { force: true });
    try {
      const { folder } = verifyRestorable(id);
      const key = loadKey();
      snapshotUserData(dataRoot, `prima-${new Date(now()).toISOString().replace(/[:.]/g, '-').slice(0, 19)}`, {
        backupsRoot: path.join(backupRoot, SAFETY_DIR), keep: 3, protect: (bytes) => encryptWithKey(key, bytes)
      });
      const result = restoreSnapshot(folder, dataRoot, { unprotect: (bytes) => decryptWithKey(key, bytes) });
      logger?.info?.('Backup ripristinato all\'accensione del server.', { id, files: result.restored });
      notify('backup-restored', 'Backup ripristinato.');
      return { id, restored: result.restored };
    } catch (error) {
      logger?.error?.('Ripristino del backup non riuscito: dati attuali conservati.', { id, code: error?.code, error });
      notify('backup-failed', 'Ripristino del backup non riuscito.');
      return { id, error: error?.code || 'RESTORE_FAILED' };
    }
  }

  // #endregion

  // #region Prova di ripristino

  function lastRehearsal() {
    try {
      const value = JSON.parse(fs.readFileSync(rehearsalPath, 'utf8'));
      return value && Number.isFinite(value.at) ? value : null;
    } catch { return null; }
  }

  /** Ripristino completo dell'ultimo backup in una cartella separata, poi controllo di ogni database. Mai sui dati veri. */
  function rehearseRestore() {
    // Il più recente, anche se non supera la verifica: una copia rovinata deve risultare come prova fallita.
    const backup = list()[0];
    if (!backup) return null;
    const started = now();
    const scratch = fs.mkdtempSync(path.join(backupRoot, '.prova-ripristino-'));
    let result;
    try {
      const { folder } = verifyRestorable(backup.id);
      const key = loadKey();
      const restored = restoreSnapshot(folder, scratch, { unprotect: (bytes) => decryptWithKey(key, bytes) });
      const databases = [];
      (function walk(dir) {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (entry.name.endsWith('.sqlite3')) databases.push(full);
        }
      })(scratch);
      for (const file of databases) {
        let database;
        try { database = new DatabaseSync(file, { readOnly: true }); quickCheckDatabase(database); } finally { database?.close(); }
      }
      result = { at: now(), ok: true, id: backup.id, files: restored.restored, databases: databases.length, ms: Math.max(0, now() - started) };
      logger?.info?.('Prova di ripristino mensile riuscita.', { id: backup.id, files: result.files, databases: result.databases });
      notify('restore-test-ok', 'Prova di ripristino riuscita.');
    } catch (error) {
      result = { at: now(), ok: false, id: backup.id, code: error?.code || 'RESTORE_TEST_FAILED', ms: Math.max(0, now() - started) };
      logger?.warn?.('Prova di ripristino mensile non riuscita.', { id: backup.id, code: result.code, error });
      notify('restore-test-failed', 'Prova di ripristino non riuscita.');
    } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
    try { fs.mkdirSync(path.dirname(rehearsalPath), { recursive: true }); fs.writeFileSync(rehearsalPath, JSON.stringify(result)); } catch { /* l'esito resta nel log */ }
    return result;
  }

  function rehearsalDue() {
    const last = lastRehearsal();
    return !last || now() >= last.at + rehearsalMs;
  }

  // #endregion

  // #region Pianificazione

  function sweep() {
    if (running) return;
    if (due()) {
      try { run(); }
      catch (error) {
        logger?.warn?.('Backup settimanale non riuscito: si riprova più tardi.', { code: error?.code, error });
        notify('backup-failed', 'Backup settimanale non riuscito.');
        return;
      }
    }
    if (rehearsalDue()) rehearseRestore();
  }

  /** Primo controllo dopo 20 minuti dall'avvio, poi ogni 6 ore: il backup parte quando è passata una settimana. */
  function start({ firstDelayMs = 20 * 60_000, intervalMs: everyMs = 6 * 60 * 60_000 } = {}) {
    const first = setTimeout(sweep, firstDelayMs);
    const every = setInterval(sweep, everyMs);
    first.unref?.(); every.unref?.();
    timers = [first, every];
    return stop;
  }

  function stop() {
    for (const timer of timers) { clearTimeout(timer); clearInterval(timer); }
    timers = [];
  }

  // #endregion

  function summary() {
    const backups = list();
    return { available: true, backups, lastBackupAt: backups.find((entry) => entry.ok)?.createdAt || 0, nextBackupAt: nextBackupAt(), pendingRestore: pendingRestore(), running, restoreTest: lastRehearsal() };
  }

  return { list, run, due, summary, stageRestore, verifyRestorable, applyPendingRestore, pendingRestore, rehearseRestore, rehearsalDue, start, stop };
}

module.exports = { createWeeklyBackup, encryptWithKey, decryptWithKey, WEEK_MS, MONTH_MS };
