const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createWeeklyBackup, decryptWithKey } = require('../src/infrastructure/storage/weekly-backup');

const secrets = { protectSecret: (value) => `w:${value}`, unprotectSecret: (value) => { if (!value.startsWith('w:')) throw new Error('altro utente'); return value.slice(2); } };

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-weekly-'));
  const dataRoot = path.join(root, 'data-root');
  const backupRoot = path.join(root, 'other-disk', 'backups');
  fs.mkdirSync(path.join(dataRoot, 'data', 'database'), { recursive: true });
  fs.mkdirSync(path.join(dataRoot, 'runtime-profiles', 'core'), { recursive: true });
  fs.writeFileSync(path.join(dataRoot, 'runtime-profiles', 'core', 'settings.json'), '{"ai":{"chatModel":"gemma4"}}');
  const database = new DatabaseSync(path.join(dataRoot, 'data', 'database', 'conversations.sqlite3'));
  database.exec("CREATE TABLE chats (title TEXT); INSERT INTO chats VALUES ('viaggio a Kyoto');");
  database.close();
  return { root, dataRoot, backupRoot };
}

const titles = (dataRoot) => {
  const database = new DatabaseSync(path.join(dataRoot, 'data', 'database', 'conversations.sqlite3'), { readOnly: true });
  try { return database.prepare('SELECT title FROM chats').all().map((row) => row.title); } finally { database.close(); }
};

test('backup settimanale: cifrato su un altro disco, chiave protetta in due copie, uno per settimana', () => {
  const { root, dataRoot, backupRoot } = fixture();
  let clock = Date.now();
  try {
    const backups = createWeeklyBackup({ dataRoot, backupRoot, secrets, now: () => clock });
    assert.equal(backups.due(), true);
    const entry = backups.run();
    assert.equal(entry.id, `settimana-${new Date(clock).toISOString().slice(0, 10)}`);
    assert.equal(entry.ok, true);
    assert.equal(entry.files, 2);
    // Nessun testo in chiaro nelle copie: tutto passa dalla chiave AES-256-GCM.
    for (const name of fs.readdirSync(path.join(backupRoot, entry.id)).filter((item) => item !== 'manifest.json')) {
      assert.match(name, /\.protected$/);
      assert.equal(fs.readFileSync(path.join(backupRoot, entry.id, name)).includes(Buffer.from('Kyoto')), false);
    }
    assert.ok(fs.existsSync(path.join(backupRoot, 'backup-key.dpapi')));
    assert.ok(fs.existsSync(path.join(dataRoot, 'runtime', 'backup-key.dpapi')));
    assert.equal(backups.due(), false);
    // La data del backup è quella reale del manifest: otto giorni dopo è di nuovo ora.
    clock = Date.now() + 8 * 24 * 60 * 60_000;
    assert.equal(backups.due(), true);
    // Disco dei dati perso: la copia della chiave accanto ai backup basta ancora.
    fs.rmSync(path.join(dataRoot, 'runtime', 'backup-key.dpapi'));
    const again = createWeeklyBackup({ dataRoot, backupRoot, secrets, now: () => clock });
    assert.equal(again.verifyRestorable(entry.id).files, 2);
    assert.ok(fs.existsSync(path.join(dataRoot, 'runtime', 'backup-key.dpapi')));
    assert.throws(() => decryptWithKey(Buffer.alloc(32), fs.readFileSync(path.join(backupRoot, entry.id, 'conversations.sqlite3.protected'))));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('ripristino: preparato e verificato, applicato all avvio dopo una copia dello stato attuale', () => {
  const { root, dataRoot, backupRoot } = fixture();
  try {
    const backups = createWeeklyBackup({ dataRoot, backupRoot, secrets, now: () => Date.parse('2026-12-20T10:00:00Z') });
    const entry = backups.run();
    const database = new DatabaseSync(path.join(dataRoot, 'data', 'database', 'conversations.sqlite3'));
    database.exec("DELETE FROM chats; INSERT INTO chats VALUES ('chat nuova');");
    database.close();
    assert.throws(() => backups.stageRestore('../fuori'), { code: 'BACKUP_INVALID' });
    backups.stageRestore(entry.id);
    assert.equal(backups.pendingRestore(), entry.id);
    assert.deepEqual(titles(dataRoot), ['chat nuova']);
    const applied = backups.applyPendingRestore();
    assert.equal(applied.restored, 2);
    assert.deepEqual(titles(dataRoot), ['viaggio a Kyoto']);
    assert.equal(backups.pendingRestore(), '');
    assert.equal(fs.readdirSync(path.join(backupRoot, 'prima-del-ripristino')).length, 1);
    assert.equal(backups.applyPendingRestore(), null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('ripristino di un backup alterato: rifiutato e dati attuali intatti', () => {
  const { root, dataRoot, backupRoot } = fixture();
  try {
    const backups = createWeeklyBackup({ dataRoot, backupRoot, secrets, now: () => Date.parse('2026-12-20T10:00:00Z') });
    const entry = backups.run();
    const target = path.join(backupRoot, entry.id, 'conversations.sqlite3.protected');
    const bytes = fs.readFileSync(target);
    bytes[bytes.length - 1] ^= 0xff;
    fs.writeFileSync(target, bytes);
    assert.throws(() => backups.stageRestore(entry.id), { code: 'BACKUP_INVALID' });
    assert.deepEqual(titles(dataRoot), ['viaggio a Kyoto']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('primo backup: dovuto anche con un orologio che avanza a ogni lettura, e il giro automatico lo esegue', async () => {
  const { root, dataRoot, backupRoot } = fixture();
  let clock = Date.parse('2026-12-20T10:00:00Z');
  try {
    // Ogni lettura avanza di 1 ms, come l'orologio reale: prima del fix due() era sempre falso senza backup.
    const backups = createWeeklyBackup({ dataRoot, backupRoot, secrets, now: () => (clock += 1) });
    assert.equal(backups.due(), true);
    const stop = backups.start({ firstDelayMs: 5, intervalMs: 60_000 });
    await new Promise((resolve) => setTimeout(resolve, 200));
    stop();
    assert.equal(backups.list().length, 1, 'il primo giro crea il backup');
    assert.equal(backups.due(), false, 'poi si aspetta una settimana');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('prova di ripristino mensile: ripristino completo in una cartella separata, dati intatti, esito notificato', () => {
  const { root, dataRoot, backupRoot } = fixture();
  let clock = Date.now();
  const sent = [];
  try {
    const backups = createWeeklyBackup({ dataRoot, backupRoot, secrets, now: () => clock, notify: (kind) => sent.push(kind) });
    assert.equal(backups.rehearseRestore(), null, 'senza backup non c è nulla da provare');
    backups.run();
    const before = fs.readFileSync(path.join(dataRoot, 'data', 'database', 'conversations.sqlite3'));
    assert.equal(backups.rehearsalDue(), true);
    const result = backups.rehearseRestore();
    assert.equal(result.ok, true);
    assert.equal(result.files, 2);
    assert.equal(result.databases, 1);
    assert.deepEqual(sent, ['restore-test-ok']);
    // La cartella di prova sparisce e i dati veri non cambiano di un byte.
    assert.deepEqual(fs.readdirSync(backupRoot).filter((name) => name.startsWith('.prova-ripristino-')), []);
    assert.ok(fs.readFileSync(path.join(dataRoot, 'data', 'database', 'conversations.sqlite3')).equals(before));
    assert.equal(backups.summary().restoreTest.ok, true);
    assert.equal(backups.rehearsalDue(), false);
    clock += 31 * 24 * 60 * 60_000;
    assert.equal(backups.rehearsalDue(), true);
    // Copia manomessa: la prova fallisce, lo dice e non tocca nulla.
    const id = backups.list()[0].id;
    const target = path.join(backupRoot, id, 'conversations.sqlite3.protected');
    const bytes = fs.readFileSync(target); bytes[bytes.length - 1] ^= 0xff; fs.writeFileSync(target, bytes);
    const failed = backups.rehearseRestore();
    assert.equal(failed.ok, false);
    assert.equal(sent.at(-1), 'restore-test-failed');
    assert.equal(titles(dataRoot)[0], 'viaggio a Kyoto');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
