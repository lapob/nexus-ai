const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createUpdateCheck, codeFingerprint, pageWorks } = require('../src/application/update-check');
const { NOTIFICATION_KINDS } = require('../src/remote/device-notification-hub');

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function lab(t, checks, code = { value: 'a' }) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-update-check-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const timers = [], alerts = [];
  const make = () => createUpdateCheck({ statePath: path.join(folder, 'state.json'), fingerprint: () => code.value, checks, notify: () => alerts.push(1), logger: {}, setTimer: (run) => { timers.push(run); return null; } });
  return { make, alerts, folder, code, async tick() { timers.shift()?.(); await settle(); }, pending: () => timers.length };
}

test('tutto risponde: nessun avviso, e senza codice nuovo non si ricontrolla', async (t) => {
  const pc = lab(t, { Server: () => true, Dati: async () => true });
  assert.equal(pc.make().start(), true);
  await pc.tick();
  assert.deepEqual([pc.alerts.length, pc.make().trouble(), pc.make().start()], [0, null, false]);
  pc.code.value = 'b';
  assert.equal(pc.make().start(), true, 'un aggiornamento si controlla');
});

test('un intoppo passeggero non avvisa', async (t) => {
  let tries = 0;
  const pc = lab(t, { Server: () => true, Rete: () => (tries += 1) > 1 });
  const check = pc.make();
  check.start();
  await pc.tick();
  assert.equal(pc.pending(), 1);
  await pc.tick();
  assert.deepEqual([pc.alerts.length, check.trouble()], [0, null]);
});

test('un guasto vero avvisa una volta, resta segnato e sparisce quando è risolto', async (t) => {
  let broken = true;
  const pc = lab(t, { Server: () => true, Rete: () => { if (broken) throw new Error('giù'); return true; } });
  const check = pc.make();
  check.start();
  for (let turn = 0; turn < 3; turn += 1) await pc.tick();
  assert.equal(pc.alerts.length, 1);
  assert.deepEqual(check.trouble().failed, ['Rete']);
  broken = false;
  const later = pc.make();
  assert.equal(later.start(), true);
  await pc.tick();
  assert.deepEqual([later.trouble(), pc.alerts.length], [null, 1]);
});

test('impronta del codice e avviso ammesso', (t) => {
  const pc = lab(t, {});
  fs.mkdirSync(path.join(pc.folder, 'src'));
  fs.writeFileSync(path.join(pc.folder, 'src', 'a.js'), '1');
  const first = codeFingerprint(pc.folder);
  assert.equal(codeFingerprint(pc.folder), first);
  fs.writeFileSync(path.join(pc.folder, 'src', 'a.js'), '22');
  assert.notEqual(codeFingerprint(pc.folder), first);
  assert.ok(NOTIFICATION_KINDS['update-trouble']);
});

test('una pagina senza il suo programma non passa', async (t) => {
  let script = 200;
  const server = http.createServer((request, response) => {
    if (request.url === '/') return response.setHeader('content-type', 'text/html').end('<script type="module" src="/assets/app.js"></script>');
    response.writeHead(script, { 'content-type': script === 200 ? 'text/javascript' : 'text/html' });
    return response.end('x');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await pageWorks(origin), true);
  script = 404;
  assert.equal(await pageWorks(origin), false);
});
