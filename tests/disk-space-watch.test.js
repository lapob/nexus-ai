'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDiskSpaceWatch, isLow, hasRecovered, readWindowsDrives } = require('../src/infrastructure/windows/disk-space-watch');
const { NOTIFICATION_KINDS } = require('../src/remote/device-notification-hub');

const GB = 1024 ** 3;

test('soglia disco: pochi GB, oppure poca percentuale e meno di 100 GB; chiavette ignorate', () => {
  assert.equal(isLow({ freeBytes: 8 * GB, totalBytes: 500 * GB }), true, 'meno di 10 GB');
  assert.equal(isLow({ freeBytes: 40 * GB, totalBytes: 500 * GB }), true, '8% e meno di 100 GB');
  assert.equal(isLow({ freeBytes: 180 * GB, totalBytes: 2000 * GB }), false, '9% ma ancora 180 GB');
  assert.equal(isLow({ freeBytes: 2 * GB, totalBytes: 8 * GB }), false, 'unità piccola ignorata');
  assert.equal(isLow({ freeBytes: 300 * GB, totalBytes: 431 * GB }), false);
  assert.equal(hasRecovered({ freeBytes: 55 * GB, totalBytes: 500 * GB }), false, '11%: non ancora');
  assert.equal(hasRecovered({ freeBytes: 70 * GB, totalBytes: 500 * GB }), true);
});

test('avviso disco: una volta per unità, riarmato solo quando torna spazio, anche dopo un riavvio', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-disk-'));
  try {
    const statePath = path.join(root, 'disk-space-watch.json');
    let drives = [{ name: 'C:', freeBytes: 5 * GB, totalBytes: 800 * GB }, { name: 'Z:', freeBytes: 300 * GB, totalBytes: 431 * GB }];
    const sent = [];
    const make = () => createDiskSpaceWatch({ statePath, notify: (kind) => sent.push(kind), readDrives: async () => drives });
    const watch = make();
    assert.deepEqual(await watch.checkNow(), ['C:']);
    assert.deepEqual(await watch.checkNow(), [], 'nessun doppione');
    assert.deepEqual(await make().checkNow(), [], 'nemmeno dopo un riavvio');
    drives = [{ name: 'C:', freeBytes: 90 * GB, totalBytes: 800 * GB }, drives[1]];
    assert.deepEqual(await watch.checkNow(), []);
    assert.deepEqual(watch.alerted(), ['C:'], '11%: sotto la soglia di ripresa, resta segnalata');
    drives = [{ name: 'C:', freeBytes: 120 * GB, totalBytes: 800 * GB }, drives[1]];
    assert.deepEqual(await watch.checkNow(), []);
    assert.deepEqual(watch.alerted(), [], 'spazio tornato: avviso riarmato');
    drives = [{ name: 'C:', freeBytes: 6 * GB, totalBytes: 800 * GB }, drives[1]];
    assert.deepEqual(await watch.checkNow(), ['C:']);
    assert.deepEqual(sent, ['disk-low', 'disk-low']);
    assert.ok(NOTIFICATION_KINDS['disk-low'], 'tipo ammesso dal canale notifiche');
    assert.throws(() => createDiskSpaceWatch({ statePath }), /mancanti/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('lettura delle unità: solo valori numerici, nessun errore senza unità', async () => {
  const drives = await readWindowsDrives();
  for (const drive of drives) {
    assert.match(drive.name, /^[C-Z]:$/);
    assert.ok(drive.totalBytes > 0 && drive.freeBytes >= 0 && drive.freeBytes <= drive.totalBytes);
  }
});
