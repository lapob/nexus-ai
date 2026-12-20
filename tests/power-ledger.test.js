const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createPowerLedger } = require('../src/infrastructure/windows/power-ledger');

function tempFile() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-power-ledger-'));
  return { root, file: path.join(root, 'power-ledger.json') };
}

test('registro accensioni: un nuovo avvio di Windows annota spento/riacceso e chi l’ha chiesto', () => {
  const { root, file } = tempFile();
  try {
    let clock = 1_000_000;
    const first = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 900_000, heartbeatMs: 0 }).open();
    clock = 1_500_000;
    first.noteRequested('shutdown');
    clock = 1_520_000;
    first.stop();
    assert.deepEqual(first.entries(), [], 'stesso avvio: nessuna voce');

    // Stesso avvio (il server si riavvia senza riavviare Windows): niente voce nuova.
    clock = 1_600_000;
    createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 900_500, heartbeatMs: 0 }).open();
    let entries = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 900_500, heartbeatMs: 0 }).open().entries();
    assert.equal(entries.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('registro accensioni: causa Control, causa esterna, limite e file rovinato', () => {
  const { root, file } = tempFile();
  try {
    let clock = 1_000_000;
    const ledger = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 900_000, heartbeatMs: 0, limit: 2 }).open();
    clock = 1_200_000;
    ledger.noteRequested('shutdown');

    // Windows riparte: lo spegnimento chiesto da Control diventa la prima voce.
    clock = 5_000_000;
    let next = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 4_900_000, heartbeatMs: 0, limit: 2 }).open();
    let [entry] = next.entries();
    assert.equal(entry.cause, 'control-shutdown');
    assert.equal(entry.offAt, 1_200_000);
    assert.equal(entry.onAt, 4_900_000);
    assert.equal(entry.offlineMs, 3_700_000);

    // Spento fuori da Control (aggiornamento, corrente): causa «other».
    clock = 9_000_000;
    next = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 8_900_000, heartbeatMs: 0, limit: 2 }).open();
    assert.equal(next.entries()[0].cause, 'other');
    assert.equal(next.entries()[0].offAt, 5_000_000);

    // Richiesta annullata: al prossimo avvio non risulta «da Control».
    next.noteRequested('restart');
    next.noteAborted();
    clock = 12_000_000;
    next = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 11_900_000, heartbeatMs: 0, limit: 2 }).open();
    assert.equal(next.entries()[0].cause, 'other');
    assert.equal(next.entries().length, 2, 'il limite tiene solo le più recenti');

    fs.writeFileSync(file, '{rotto');
    const fresh = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 11_900_000, heartbeatMs: 0 }).open();
    assert.deepEqual(fresh.entries(), [], 'un file illeggibile riparte da zero senza errori');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
