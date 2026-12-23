/**
 * @module tests/energy-ledger
 * @description Corrente del PC: stima dichiarata, misura quando esiste, niente conteggio del tempo sospeso.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createEnergyLedger, estimateWatts, kindOf } = require('../src/infrastructure/windows/energy-ledger');

function ledger(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-energy-'));
  const clock = { at: new Date(2026, 11, 23, 12).getTime() };
  const filePath = path.join(root, 'energy.json');
  const make = () => createEnergyLedger({ filePath, now: () => clock.at, readCpu: () => ({ idle: 0, total: 0 }), ...options });
  return { clock, make, filePath, clean: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('watt misurati quando ci sono, altrimenti stima crescente con il carico', () => {
  assert.equal(estimateWatts({ cpuPowerW: 60, gpuPowerW: 265 }).measured, true);
  assert.equal(estimateWatts({ cpuPowerW: 60, gpuPowerW: 265 }).watts, 400);
  const idle = estimateWatts({}), full = estimateWatts({ cpu: 100, gpu: 100 });
  assert.equal(idle.measured, false);
  assert.ok(idle.watts > 60 && idle.watts < 110 && full.watts > 480 && full.watts < 560);
  assert.equal(kindOf({ aiBusy: true, gpu: 99 }), 'ai');
  assert.equal(kindOf({ aiBusy: false, gpu: 80 }), 'graphics');
  assert.equal(kindOf({ aiBusy: false, gpu: 3 }), 'rest');
});

test('un’ora a 400 W fa 0,4 kWh, divisa per uso; la sospensione non conta; il prezzo resta', () => {
  let busy = true;
  const { clock, make, filePath, clean } = ledger({ sensors: () => ({ gpuPercent: 90, cpuPowerW: 60, gpuPowerW: 265 }), aiBusy: () => busy });
  const first = make();
  try {
    first.start();
    for (let index = 0; index < 240; index += 1) { if (index === 120) busy = false; clock.at += 15_000; first.tick(); }
    clock.at += 60 * 60_000; first.tick();
    const { today, month } = first.summary();
    assert.deepEqual([today.wh, today.ai, today.graphics, today.rest, today.measured], [400, 200, 200, 0, true]);
    assert.equal(month.wh, 400);
    assert.throws(() => first.setPrice(0), { status: 400 });
    assert.throws(() => first.setPrice('30'), { status: 400 });
    first.setPrice(24);
    first.stop();
    const again = make();
    again.start();
    assert.equal(again.summary().cents, 24);
    assert.equal(again.summary().today.wh, 400);
    again.stop();
    fs.writeFileSync(filePath, '{rotto');
    const fresh = make();
    fresh.start();
    assert.equal(fresh.summary().cents, 30);
    fresh.stop();
  } finally { first.stop(); clean(); }
});
