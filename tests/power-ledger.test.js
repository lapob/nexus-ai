const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createPowerLedger, localAbortPath, readPendingRequest } = require('../src/infrastructure/windows/power-ledger');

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

test('avviso sul PC: richiesta leggibile dal Desktop Bridge e annullamento locale consumato una volta', () => {
  const { root, file } = tempFile();
  try {
    let clock = 1_000_000;
    const ledger = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 900_000, heartbeatMs: 0 }).open();
    assert.equal(readPendingRequest(file, clock), null);
    ledger.noteRequested('restart', clock + 15_000);
    assert.deepEqual(readPendingRequest(file, clock + 1_000), { action: 'restart', until: 1_015_000 });
    assert.equal(readPendingRequest(file, clock + 16_000), null, 'scaduto: nessun avviso');
    assert.equal(ledger.consumeLocalAbort(), false);
    fs.writeFileSync(localAbortPath(file), '1');
    assert.equal(ledger.consumeLocalAbort(), true);
    assert.equal(ledger.consumeLocalAbort(), false, 'consumato una sola volta');
    // Un segnale rimasto da prima non annulla la richiesta successiva.
    fs.writeFileSync(localAbortPath(file), '1');
    ledger.noteRequested('shutdown', clock + 15_000);
    assert.equal(ledger.consumeLocalAbort(), false);
    ledger.noteAborted();
    assert.equal(readPendingRequest(file, clock), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('registro accensioni: disponibilità del periodo coperto, mai prima del registro', () => {
  const { root, file } = tempFile();
  const hour = 3_600_000;
  try {
    let clock = 100 * hour;
    const ledger = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 100 * hour, heartbeatMs: 0 }).open();
    clock = 100 * hour + 30 * 60_000;
    assert.equal(ledger.availability(), null, 'meno di un\'ora di copertura: nessuna stima');

    // Acceso 10 h, spento 2 h, poi acceso altre 8 h: 18 h su 20 = 90 %.
    clock = 110 * hour;
    ledger.noteRequested('shutdown');
    clock = 112 * hour;
    const next = createPowerLedger({ filePath: file, now: () => clock, bootTimeMs: () => 112 * hour, heartbeatMs: 0 }).open();
    clock = 120 * hour;
    const value = next.availability(30);
    assert.equal(value.percent, 90);
    assert.equal(value.since, 100 * hour);
    assert.equal(value.offlineMs, 2 * hour);

    // Finestra di 1 giorno che taglia lo spegnimento a metà: conta solo la parte dentro.
    clock = 100 * hour + 24 * hour + 11 * hour;
    const sliced = next.availability(1);
    assert.equal(sliced.since, clock - 24 * hour);
    assert.equal(sliced.offlineMs, 1 * hour, 'solo l\'ora di spegnimento dentro la finestra');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
