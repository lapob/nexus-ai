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
const { energyReport } = require('../src/infrastructure/windows/energy-report');
const { parseSpans } = require('../src/infrastructure/windows/power-on-history');

function ledger(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-energy-'));
  const clock = { at: new Date(2026, 11, 23, 12).getTime() };
  const filePath = path.join(root, 'energy.json');
  const make = () => createEnergyLedger({ filePath, now: () => clock.at, bootTimeMs: () => clock.at, readCpu: () => ({ idle: 0, total: 0 }), ...options });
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
    // Dodici ore in punto: un'ora di lavoro, un'ora sospeso che non è acceso.
    assert.equal(today.onMin, 60);
    const { hours, days, months } = first.history();
    assert.ok(Math.abs(hours[12].wh - 400) < 2 && hours[14].wh === 0);
    assert.deepEqual([days.length, months.length, days[0].key, months[0].key], [1, 1, '2026-12-23', '2026-12']);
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

test('le accensioni passate arrivano da Windows una volta sola e non inventano consumi', async () => {
  let reads = 0;
  const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
  const { make, clean } = ledger({ readPast: async () => { reads += 1; return [[at(20, 9), at(20, 13)], [at(21, 22), at(22, 1, 30)]]; } });
  const first = make();
  try {
    first.start();
    await new Promise(setImmediate);
    const { days } = first.history();
    assert.deepEqual(days.map((row) => [row.key.slice(8), row.onMin, row.wh]), [['20', 240, 0], ['21', 120, 0], ['22', 90, 0], ['23', 0, 0]]);
    const page = energyReport(first.history());
    assert.match(page, /4 h 00 min<\/td><td>09:00<\/td><td>13:00<\/td>/);
    assert.match(page, /non registrato/);
    // Quattro ore senza watt: tra il riposo e lo sforzo massimo, mai zero né un valore unico.
    assert.deepEqual([days[0].missMin, days[0].lowWh, days[0].highWh], [240, 333.3, 2084.4]);
    assert.match(page, /da 0,33 a 2,08<\/td><td>da 0,10 a 0,63<\/td>/);
    first.stop();
    const again = make();
    again.start();
    await new Promise(setImmediate);
    again.stop();
    assert.equal(reads, 1);
  } finally { first.stop(); clean(); }
  assert.deepEqual(parseSpans('1000,2000;3000,2500;x,1;'), [[1000, 2000]]);
});
