const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createRoutines, cleanStep, nameOf } = require('../src/application/routines');
const { normalizeDesktopPresenceStatus, PRESENCE_ACTIONS } = require('../src/remote/desktop-presence-contract');

/** Un PC finto: due monitor, tre app, audio. */
function desk(t, { broken = [] } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-routines-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const open = new Set(), places = {}, sent = [], heard = [];
  let front = '', claude = false;
  const status = async () => normalizeDesktopPresenceStatus({
    available: true, claudeOpen: claude, fullAppOpen: false, allowedActions: PRESENCE_ACTIONS, monitors: 2, places, foregroundApplicationId: front,
    applications: ['brave', 'notepad', 'vlc'].map((id) => ({ id, label: { brave: 'Brave', notepad: 'Note', vlc: 'VLC' }[id], available: true, canClose: true, open: open.has(id) }))
  });
  const act = async (command) => {
    sent.push(command);
    const id = command.applicationId;
    if (broken.includes(id)) throw new Error('rifiutato');
    if (command.action === 'open-claude') { claude = true; front = 'claude'; }
    if (command.action === 'open-application') { open.add(id); places[id] ??= 0; front = id; }
    if (command.action === 'close-application') { open.delete(id); delete places[id]; }
    if (command.action === 'move-application') places[id] = (places[id] + 1) % 2;
  };
  const statePath = path.join(folder, 'routines.json');
  let clock = 1_000;
  const make = () => createRoutines({ statePath, status, act, media: async (command) => { heard.push(command); return {}; }, now: () => clock, wait: async (ms) => { clock += ms; } });
  return { make, status, act, sent, heard, places, open, statePath, front: () => front, pass: (ms) => { clock += ms; } };
}

async function teach(pc, routines, device = 'telefono') {
  routines.record(device);
  for (const request of [{ action: 'open-application', applicationId: 'brave' }, { action: 'open-claude' }, { action: 'open-application', applicationId: 'notepad' }, { action: 'move-application', applicationId: 'notepad' }]) {
    await pc.act(request);
    routines.noteApp(device, request, await pc.status());
  }
  routines.noteMedia(device, { op: 'volume', value: 80 });
  routines.noteMedia(device, { op: 'volume', value: 40 });
}

test('un percorso si registra facendo e si ripete da capo', async (t) => {
  const pc = desk(t), routines = pc.make();
  await teach(pc, routines);
  assert.equal(routines.summary('orologio').recording, null, 'un altro dispositivo non vede la registrazione');
  assert.equal(routines.summary('telefono').recording.steps.length, 5, 'del volume resta solo l’ultimo');
  routines.save('telefono');
  const [routine] = routines.summary('orologio').routines;
  assert.equal(routine.name, 'Brave, Claude, Note, volume 40%');
  await pc.act({ action: 'close-application', applicationId: 'brave' });
  await pc.act({ action: 'close-application', applicationId: 'notepad' });
  const outcome = await routines.run(routine.id, { device: { id: 'orologio' } });
  assert.deepEqual(outcome.failed, []);
  assert.ok(pc.open.has('brave') && pc.open.has('notepad'));
  assert.equal(pc.places.notepad, 1, 'la finestra torna sul monitor registrato');
  assert.equal(pc.front(), 'notepad', 'davanti resta l’ultima aperta');
  assert.deepEqual(pc.heard, [{ op: 'volume', value: 40 }]);
  await routines.run(routine.id, {});
  assert.equal(pc.places.notepad, 1, 'ripeterlo non rimbalza la finestra');
});

test('un passo che non riesce non ferma gli altri e viene detto', async (t) => {
  const pc = desk(t, { broken: ['vlc'] }), routines = pc.make();
  routines.record('a');
  routines.note('a', { kind: 'open', app: 'vlc', label: 'VLC' });
  routines.note('a', { kind: 'open', app: 'brave', label: 'Brave' });
  routines.save('a');
  const { id } = routines.summary('a').routines[0], job = routines.run(id, {});
  assert.throws(() => routines.run(id, {}), { code: 'ROUTINE_BUSY' });
  assert.deepEqual((await job).failed, ['VLC']);
  assert.ok(pc.open.has('brave'));
  assert.deepEqual(routines.summary('a').last.failed, ['VLC']);
});

test('una revoca a metà ferma i passi successivi', async (t) => {
  const pc = desk(t), routines = pc.make();
  await teach(pc, routines);
  routines.save('telefono');
  pc.sent.length = 0;
  await routines.run(routines.summary('x').routines[0].id, {}, { allowed: () => false });
  assert.equal(pc.sent.length, 0);
});

test('i percorsi restano dopo il riavvio e un file toccato a mano non aggiunge comandi', async (t) => {
  const pc = desk(t), routines = pc.make();
  await teach(pc, routines);
  routines.save('telefono');
  const again = pc.make();
  assert.equal(again.summary('x').routines.length, 1);
  const { id } = again.summary('x').routines[0];
  fs.writeFileSync(pc.statePath, JSON.stringify({ schema: 1, routines: [{ id, steps: [{ kind: 'open', app: 'C:\\\\Windows\\\\cmd.exe' }, { kind: 'shell', app: 'brave' }] }] }));
  assert.equal(pc.make().summary('x').routines.length, 0);
  again.remove(id);
  assert.throws(() => again.run(id, {}), { code: 'ROUTINE_MISSING' });
});

test('una registrazione vuota non si salva e una dimenticata scade', (t) => {
  const pc = desk(t), routines = pc.make();
  assert.equal(routines.note('a', { kind: 'mute', on: true }), false, 'senza registrazione non si annota nulla');
  routines.record('a');
  assert.throws(() => routines.save('a'), { code: 'ROUTINE_EMPTY' });
  pc.pass(16 * 60_000);
  assert.equal(routines.summary('a').recording, null);
});

test('passi ammessi e nomi', () => {
  assert.equal(cleanStep({ kind: 'volume', level: 101 }), null);
  assert.equal(cleanStep({ kind: 'output', output: '../x' }), null);
  assert.equal(cleanStep({ kind: 'move', app: 'brave' }), null);
  assert.equal(nameOf([{ kind: 'close', label: 'Steam' }, { kind: 'mute', on: true }]), 'Chiudi Steam, muto');
});
