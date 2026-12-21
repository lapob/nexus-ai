'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createLogMaintenance } = require('../src/services/log-maintenance');

const DAY = 86_400_000;

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-logs-'));
  const logsDir = path.join(root, 'logs');
  fs.mkdirSync(logsDir);
  return { root, logsDir, statePath: path.join(root, 'log-maintenance.json') };
}

function write(dir, name, bytes, ageDays = 0, now = Date.now()) {
  const filePath = path.join(dir, name);
  const line = 'x'.repeat(99) + '\n';
  fs.writeFileSync(filePath, line.repeat(Math.ceil(bytes / 100)).slice(0, bytes));
  const time = new Date(now - ageDays * DAY);
  fs.utimesSync(filePath, time, time);
  return filePath;
}

test('pulizia log: vecchi eliminati, grandi accorciati a righe intere, altri file intatti', () => {
  const { root, logsDir, statePath } = fixture();
  try {
    const now = Date.now();
    write(logsDir, 'old.log', 1000, 40, now);
    write(logsDir, 'nexus.log.3', 1000, 45, now);
    const big = write(logsDir, 'runtime.log', 5000, 0, now);
    write(logsDir, 'nexus.log', 800, 0, now);
    write(logsDir, 'crash-reports.json', 1000, 90, now);
    fs.mkdirSync(path.join(logsDir, 'nested'));
    write(path.join(logsDir, 'nested'), 'deep.log', 1000, 90, now);

    const maintenance = createLogMaintenance({ logsDir, statePath, now: () => now, maxFileBytes: 2000, keepTailBytes: 1000 });
    const result = maintenance.runNow();

    assert.equal(fs.existsSync(path.join(logsDir, 'old.log')), false);
    assert.equal(fs.existsSync(path.join(logsDir, 'nexus.log.3')), false);
    assert.equal(fs.existsSync(path.join(logsDir, 'crash-reports.json')), true, 'solo file di log');
    assert.equal(fs.existsSync(path.join(logsDir, 'nested', 'deep.log')), true, 'mai sottocartelle');
    const trimmed = fs.readFileSync(big, 'utf8');
    assert.ok(trimmed.length <= 1000 && trimmed.length > 0);
    assert.ok(trimmed.split('\n').filter(Boolean).every((line) => line.length === 99), 'inizia da una riga intera');
    assert.equal(result.removed, 2);
    assert.equal(result.trimmed, 1);
    assert.ok(result.freedBytes >= 2000 + 4000);
    assert.deepEqual(maintenance.status(), { lastRunAt: now, totalBytes: result.totalBytes, freedBytes: result.freedBytes });
    assert.equal(JSON.parse(fs.readFileSync(statePath, 'utf8')).lastRunAt, now);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('pulizia log: oltre il totale si tolgono prima le copie ruotate più vecchie', () => {
  const { root, logsDir, statePath } = fixture();
  try {
    const now = Date.now();
    write(logsDir, 'nexus.log', 1500, 0, now);
    write(logsDir, 'nexus.log.1', 1500, 1, now);
    write(logsDir, 'nexus.log.2', 1500, 2, now);
    write(logsDir, 'nexus.log.3', 1500, 3, now);
    const maintenance = createLogMaintenance({ logsDir, statePath, now: () => now, maxTotalBytes: 3500 });
    const result = maintenance.runNow();
    assert.equal(fs.existsSync(path.join(logsDir, 'nexus.log.3')), false);
    assert.equal(fs.existsSync(path.join(logsDir, 'nexus.log.2')), false);
    assert.equal(fs.existsSync(path.join(logsDir, 'nexus.log.1')), true);
    assert.equal(fs.existsSync(path.join(logsDir, 'nexus.log')), true, 'il log attivo resta');
    assert.equal(result.totalBytes, 3000);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('pulizia log: una volta a settimana, anche dopo un riavvio', () => {
  const { root, logsDir, statePath } = fixture();
  try {
    let now = 10 * DAY;
    const first = createLogMaintenance({ logsDir, statePath, now: () => now });
    first.runIfDue();
    assert.equal(first.status().lastRunAt, 10 * DAY);
    now += 3 * DAY;
    const restarted = createLogMaintenance({ logsDir, statePath, now: () => now });
    restarted.runIfDue();
    assert.equal(restarted.status().lastRunAt, 10 * DAY, 'non prima di 7 giorni');
    now += 4 * DAY;
    restarted.runIfDue();
    assert.equal(restarted.status().lastRunAt, 17 * DAY);
    assert.throws(() => createLogMaintenance({ logsDir }), /mancante/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
