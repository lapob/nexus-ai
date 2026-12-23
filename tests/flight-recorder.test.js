const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createFlightRecorder, explain, findPattern, readWindowsCrashes, POINTS } = require('../src/infrastructure/windows/flight-recorder');
const { NOTIFICATION_KINDS } = require('../src/remote/device-notification-hub');

const BOOT = 1_000_000_000;
const quiet = { bugcheck: 0, button: false, gpu: false, hardware: false };

function harness(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-black-box-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const clock = { now: BOOT + 60_000, boot: BOOT };
  const sent = [];
  const make = (options = {}) => createFlightRecorder({
    root, now: () => clock.now, bootTimeMs: () => clock.boot, sampleMs: 3_600_000, crashes: async () => [],
    readCpu: () => ({ idle: clock.now / 2, total: clock.now }), totalmem: () => 100, freemem: () => 40,
    notify: (incident) => sent.push(incident.title), ...options
  });
  const record = async (box, count) => { for (let index = 0; index < count; index += 1) { clock.now += 5_000; await box.sample(); } };
  return { root, clock, sent, make, record };
}

test('scatola nera: dopo un blocco del PC restano gli ultimi minuti e la causa di Windows', async (t) => {
  const { clock, sent, make, record } = harness(t);
  await make().start(); // Mai fermata: la corrente è mancata.
  const box = make({ sensors: () => ({ gpuPercent: 99, gpuTemperatureC: 71.4 }) });
  await box.start();
  await record(box, POINTS + 25);
  const lastAt = clock.now;
  clock.boot = clock.now + 300_000;
  clock.now = clock.boot + 90_000;
  const next = make({ crashes: async () => [{ ...quiet, onAt: clock.boot + 5_000, offAt: lastAt - 200_000 }] });
  await next.start();
  const [incident] = next.summary().incidents;
  assert.equal(incident.kind, 'pc');
  assert.equal(incident.at, lastAt, 'l’ora del blocco è quella dell’ultimo campione');
  assert.equal(incident.points.length, POINTS);
  assert.equal(incident.points.at(-1).at, lastAt);
  assert.deepEqual(incident.points.at(-1), { at: lastAt, cpu: 50, ram: 60, gpu: 99, gpuC: 71, cpuC: null, lag: incident.points.at(-1).lag });
  assert.equal(incident.title, 'Corrente mancata o blocco totale');
  assert.deepEqual(sent, ['Corrente mancata o blocco totale']);
  assert.ok(NOTIFICATION_KINDS['black-box'], 'tipo ammesso dal canale notifiche');
  await next.stop();
});

test('scatola nera: arresti ripetuti senza errori diventano un consiglio, distinto fra sforzo e riposo', () => {
  const make = (points) => ({ kind: 'pc', ...explain('pc', quiet, points), points });
  const at = (gpu, extra = {}) => Array.from({ length: 10 }, (_, index) => ({ at: index, cpu: 10, ram: 40, gpu, ...extra }));
  assert.equal(findPattern([make([])]), null, 'uno solo non basta');
  assert.match(findPattern([make([]), make([])]).detail, /^Nell’ordine: presa/);
  assert.match(findPattern([make(at(99)), make(at(95))]).detail, /sotto sforzo/);
  assert.match(findPattern([make(at(2)), make(at(4)), make([])]).title, /^3 arresti/);
  assert.match(findPattern([make(at(2)), make(at(4))]).detail, /a riposo/);
  assert.match(make(at(99, { cpuW: 90, gpuW: 300 })).detail, /GPU 99%, 390 W fra le due/);
  assert.match(make(at(50, { mv12: 11_210 })).title, /Tensione/);
  assert.match(make(at(50, { mv12: 11_210 })).detail, /11,21 V/);
});

test('scatola nera: spegnimento normale, chiusura ordinata e riavvio di Windows non sono blocchi', async (t) => {
  const { clock, sent, make, record } = harness(t);
  const first = make();
  await first.start();
  await record(first, 3);
  await first.stop();
  const second = make();
  await second.start();
  assert.deepEqual(second.summary().incidents, []);
  await record(second, 3);
  // Windows si spegne regolarmente senza lasciare al server il tempo di chiudersi: nessun evento 41.
  clock.boot = clock.now + 300_000;
  clock.now = clock.boot + 60_000;
  const third = make();
  await third.start();
  assert.deepEqual(third.summary().incidents, []);
  assert.deepEqual(sent, []);
  await third.stop();
});

test('scatola nera: il server chiuso da solo si distingue dal blocco del PC e non si ripete', async (t) => {
  const { clock, sent, make, record, root } = harness(t);
  const box = make();
  await box.start();
  await record(box, 4);
  fs.appendFileSync(path.join(root, 'black-box-a.ndjson'), '{"at":12'); // riga tronca
  clock.now += 20_000;
  const next = make();
  await next.start();
  assert.equal(next.summary().incidents.length, 1);
  assert.equal(next.summary().incidents[0].kind, 'server');
  assert.equal(next.summary().incidents[0].points.length, 4);
  await next.stop();
  await make().start();
  assert.deepEqual(sent, ['Il server si è chiuso da solo']);
});

test('scatola nera: i blocchi vecchi di Windows entrano senza grafico e senza avviso', async (t) => {
  const { clock, sent, make } = harness(t);
  clock.boot = clock.now = 40 * 86_400_000;
  const box = make({ crashes: async () => [{ ...quiet, bugcheck: 0x9f, onAt: 86_400_000, offAt: 86_000_000 }] });
  await box.start();
  const [incident] = box.summary().incidents;
  assert.deepEqual([incident.title, incident.detail, incident.points.length], ['Schermata blu di Windows', 'Codice 0x9F.', 0]);
  assert.deepEqual(sent, []);
  await box.stop();
});

test('scatola nera: la causa segue i fatti, a riposo non chiede sensori e il registro non espone altro', async (t) => {
  assert.equal(explain('pc', { ...quiet, button: true }, []).title, 'Spento tenendo premuto il tasto');
  assert.equal(explain('pc', { ...quiet, hardware: true, gpu: true }, []).title, 'Errore hardware');
  assert.equal(explain('pc', { ...quiet, gpu: true }, []).title, 'Scheda grafica bloccata');
  assert.equal(explain('pc', quiet, [{ cpuC: 97 }]).title, 'Temperatura troppo alta');
  assert.equal(explain('server', {}, [{ ram: 99 }]).title, 'Il server si è chiuso con la memoria piena');
  const rows = await readWindowsCrashes({ platform: 'win32', run: async () => ({ stdout: '{"on":10,"off":5,"bugcheck":0,"button":false,"gpu":true,"hardware":false,"user":"x"}' }) });
  assert.deepEqual(rows, [{ onAt: 10, offAt: 5, bugcheck: 0, button: false, gpu: true, hardware: false }]);

  const { make, record, clock } = harness(t);
  const asked = [];
  const box = make({ readCpu: () => ({ idle: clock.now * .95, total: clock.now }), sensors: (busy) => { asked.push(busy); return null; } });
  await box.start();
  await record(box, 2);
  assert.deepEqual(asked, [false, false]);
  await box.stop();
});