/**
 * @module tests/energy-ledger
 * @description Corrente della postazione: misura dove c'è un sensore, stima dichiarata altrove, niente conteggio del tempo sospeso.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createEnergyLedger, estimateWatts, kindOf } = require('../src/infrastructure/windows/energy-ledger');
const { energyReport } = require('../src/infrastructure/windows/energy-report');
const { createEnergyMeter } = require('../src/infrastructure/windows/energy-meter');
const { createDisplayWatch, parseDisplays } = require('../src/infrastructure/windows/display-state');
const { parseSpans } = require('../src/infrastructure/windows/power-on-history');

function ledger(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-energy-'));
  const clock = { at: new Date(2026, 11, 23, 12).getTime() };
  const filePath = path.join(root, 'energy.json');
  const make = () => createEnergyLedger({ filePath, now: () => clock.at, bootTimeMs: () => clock.at, readCpu: () => ({ idle: 0, total: 0 }), ...options });
  return { clock, make, filePath, clean: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('watt misurati quando ci sono, altrimenti stima crescente con il carico', () => {
  assert.deepEqual(estimateWatts({ cpuPowerW: 60, gpuPowerW: 265 }).sensed, ['cpu', 'gpu']);
  assert.equal(Math.round(estimateWatts({ cpuPowerW: 60, gpuPowerW: 265 }).watts), 400);
  const idle = estimateWatts({}), full = estimateWatts({ cpu: 100, gpu: 100 });
  assert.deepEqual(idle.sensed, []);
  assert.ok(idle.watts > 100 && idle.watts < 150 && full.watts > 480 && full.watts < 560);
  // Due monitor da 40 W: uno al massimo, uno in attesa. Quelli muti si contano accesi.
  assert.equal(estimateWatts({ displays: [{ on: true, brightness: 100 }, { on: false, brightness: 100 }], monitorW: 40, otherW: 12 }).watts.toFixed(3), (idle.watts + 52.5).toFixed(3));
  assert.equal(estimateWatts({ displays: [{ on: null, brightness: null }], monitorW: 40 }).parts.monitors, 40);
  assert.equal(kindOf({ aiBusy: true, gpu: 99 }), 'ai');
  assert.equal(kindOf({ aiBusy: false, gpu: 80 }), 'graphics');
  assert.equal(kindOf({ aiBusy: false, gpu: 3 }), 'rest');
});

test('un’ora a 400 W fa 0,4 kWh, divisa per uso; la sospensione non conta; il prezzo resta', () => {
  let busy = true;
  const { clock, make, filePath, clean } = ledger({ sensors: () => ({ gpuPercent: 90, cpuPowerW: 60, gpuPowerW: 265 }), aiBusy: () => busy, displays: () => [{ on: true, brightness: 100 }, { on: true, brightness: 100 }] });
  const first = make();
  try {
    first.start();
    for (let index = 0; index < 240; index += 1) { if (index === 120) busy = false; clock.at += 15_000; first.tick(); }
    clock.at += 60 * 60_000; first.tick();
    const { today, month } = first.summary();
    assert.deepEqual([today.wh, today.ai, today.graphics, today.rest], [473, 200, 200, 70]);
    // Monitor nel resto; un'ora sospeso a 3 W; 325 W su 470 vengono dai sensori.
    assert.deepEqual([today.off, today.parts.monitors, today.parts.gpu, today.measuredPercent], [3, 70, 265, 69]);
    assert.equal(month.wh, today.wh);
    // Dodici ore in punto: un'ora di lavoro, un'ora sospeso che non è acceso.
    assert.equal(today.onMin, 60);
    const { hours, days, months } = first.history();
    assert.ok(Math.abs(hours[12].wh - 470) < 3 && hours[14].wh < .1);
    assert.deepEqual([days.length, months.length, days[0].key, months[0].key], [1, 1, '2026-12-23', '2026-12']);
    for (const wrong of [{}, null, { cents: 0 }, { cents: '30' }, { cents: 25, since: 1 }, { monitorW: 1000 }, { auto: 1 }, { auto: 'no' }]) assert.throws(() => first.configure(wrong), { status: 400 });
    first.configure({ cents: 24, monitorW: 28 });
    first.stop();
    const again = make();
    again.start();
    assert.equal(again.summary().cents, 24);
    assert.equal(again.summary().monitorW, 28);
    assert.equal(again.summary().today.wh, today.wh);
    again.stop();
    fs.writeFileSync(filePath, '{rotto');
    const fresh = make();
    fresh.start();
    assert.equal(fresh.summary().cents, 30);
    fresh.stop();
  } finally { first.stop(); clean(); }
});

test('ogni mese ha il suo prezzo di mercato; quello scritto a mano vince e si può tornare indietro', () => {
  const { make, clean } = ledger({ price: (month) => ({ cents: month === '2026-12' ? 38.7 : 34.1, source: 'market', market: 19 }) });
  const one = make();
  try {
    one.start();
    assert.deepEqual([one.summary().cents, one.summary().month.cents, one.brief().cents, one.summary().auto], [38.7, 38.7, 38.7, true]);
    one.configure({ monitorW: 30 });
    assert.equal(one.summary().auto, true);
    one.configure({ cents: 25 });
    assert.deepEqual([one.summary().cents, one.summary().today.cents, one.summary().auto], [25, 25, false]);
    one.configure({ auto: true });
    assert.equal(one.summary().cents, 38.7);
  } finally { one.stop(); clean(); }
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
    assert.deepEqual([days[0].missMin, Math.round(days[0].lowWh), Math.round(days[0].highWh)], [240, 651, 2224]);
    assert.match(page, /da \d,\d\d a \d,\d\d<\/td><td>0,300<\/td><td>da \d,\d\d a \d,\d\d<\/td>/);
    first.stop();
    const again = make();
    again.start();
    await new Promise(setImmediate);
    again.stop();
    assert.equal(reads, 1);
  } finally { first.stop(); clean(); }
  assert.deepEqual(parseSpans('1000,2000;3000,2500;x,1;'), [[1000, 2000]]);
});

test('il contatore del processore è cumulativo; un salto o una riga rotta non diventano watt', () => {
  let feed = null, clock = 0;
  const child = { unref() {}, once() {}, kill() {}, stdout: { unref() {}, setEncoding() {}, on: (_event, handler) => { feed = handler; } } };
  const meter = createEnergyMeter({ spawnImpl: () => child, platform: 'win32', now: () => clock });
  meter.start();
  const line = (ms, cpu, gpu) => feed(`${JSON.stringify({ ms, cpu, gpu })}\n`);
  // 36 W per 5 secondi = 0,05 Wh = 50.000.000.000 pWh, oltre i 53 bit del contatore.
  line(5_000, '90071992547409930000', 40); line(10_000, '90071992597409930000', 60);
  assert.deepEqual(meter.peek(), { cpuW: 36, gpuW: 60 });
  feed('{rotto\n');
  line(15_000, '90071992597409930000', null);
  const { cpuW, gpuW } = meter.take();
  assert.deepEqual([Math.round(cpuW), Math.round(gpuW)], [36, 60]);
  assert.deepEqual(meter.take(), { cpuW: null, gpuW: null });
  line(60_000, '90091992597409930000', 500);
  assert.equal(meter.take().cpuW, null);
  clock = 60_000;
  assert.equal(meter.peek(), null);
});

test('i monitor dicono se sono accesi e quanto; senza risposta vale l’ultimo stato per un quarto d’ora', async () => {
  assert.deepEqual(parseDisplays('100,1;,;40,4;<x>;'), [{ brightness: 100, on: true }, { brightness: null, on: null }, { brightness: 40, on: false }]);
  let at = 1, asked = 0;
  const watch = createDisplayWatch({ now: () => at, read: async () => { asked += 1; if (asked > 1) throw new Error('chiuso'); return { displays: [{ on: true, brightness: 50 }] }; } });
  assert.equal(watch(), null);
  await new Promise(setImmediate);
  at += 6 * 60_000;
  assert.equal(watch().length, 1);
  at += 11 * 60_000;
  assert.equal(watch(), null);
});
