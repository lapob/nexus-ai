/**
 * @module tests/media-remote
 * @description Telecomando audio: comandi ammessi, stato senza identificativi di Windows, processo unico e in ordine.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createMediaRemote, normalizeMediaRequest, publicState, publicCover } = require('../src/infrastructure/windows/media-remote');

// #region Prove

const RAW = '{0.0.0.00000000}.{cuffie}';

function fakePc() {
  const seen = [], scripts = [];
  let spawned = 0;
  const spawnImpl = () => {
    spawned += 1;
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.kill = () => {};
    child.stdin = Object.assign(new EventEmitter(), { write(line) {
      if (!line.startsWith('{')) { scripts.push(Buffer.from(line, 'base64').toString('utf8')); return; }
      const request = JSON.parse(line);
      seen.push([request.op, request.value]);
      if (request.op === 'next') return;
      setImmediate(() => child.stdout.emit('data', `${JSON.stringify({ id: request.id, ok: true, volume: 40, muted: false, outputs: [{ id: RAW, name: 'Cuffie', current: true }], playing: null })}\n`));
    } });
    return child;
  };
  return { seen, scripts, spawnImpl, spawned: () => spawned };
}

test('livelli: un gruppo di istantanee, solo canali veri, e un comando passa in mezzo', async () => {
  const { publicLevels } = require('../src/infrastructure/windows/voicemeeter');
  assert.deepEqual(publicLevels({ s0: 12, b1: 100, s2: 0, s3: 101, x9: 5, s4: '7', s99: 3 }), Object.fromEntries(Object.entries({ s0: 12, b1: 100, s99: 3 }).filter(([id]) => /^[sb]\d$/.test(id))));
  let open = true; const seen = [];
  const spawnImpl = () => {
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.kill = () => {};
    child.stdin = Object.assign(new EventEmitter(), { write(line) {
      if (!line.startsWith('{')) return;
      const request = JSON.parse(line); seen.push(request.op);
      const reply = request.op === 'levels' ? { peaks: open ? { s7: 40, b0: 0 } : null } : { volume: 40, outputs: [], playing: null };
      setImmediate(() => child.stdout.emit('data', `${JSON.stringify({ id: request.id, ok: true, ...reply })}\n`));
    } });
    return child;
  };
  const media = createMediaRemote({ spawnImpl, platform: 'win32', replyMs: 400 });
  try {
    const watching = media.execute({ op: 'levels' });
    await media.execute({ op: 'mute', value: true });
    assert.deepEqual(await watching, { every: 50, frames: [{ s7: 40 }, { s7: 40 }, { s7: 40 }, { s7: 40 }] });
    assert.ok(seen.indexOf('mute') < seen.lastIndexOf('levels'), 'il comando non aspetta la fine del gruppo');
    open = false;
    await assert.rejects(media.execute({ op: 'levels' }), { code: 'MIXER_CLOSED' });
  } finally { media.stop(); }
});

test('solo comandi previsti e valori sensati', () => {
  assert.deepEqual(normalizeMediaRequest({ op: 'volume', value: 30 }), { op: 'volume', value: 30 });
  assert.deepEqual(normalizeMediaRequest({ op: 'toggle', value: 'x' }), { op: 'toggle' });
  for (const value of [{ op: 'shell' }, { op: 'volume', value: 101 }, { op: 'volume', value: '30' }, { op: 'output', value: RAW }]) assert.throws(() => normalizeMediaRequest(value), { status: 400 });
});

test('lo stato non rivela gli identificativi di Windows', () => {
  const state = publicState({ volume: 40, outputs: [{ id: RAW, name: 'Cuffie', current: true }], playing: { title: 'Brano\n', artist: 'Artista', active: true } });
  assert.equal(JSON.stringify(state).includes('cuffie}'), false);
  assert.match(state.outputs[0].id, /^[0-9a-f]{12}$/);
  assert.equal(state.playing.title, 'Brano');
  assert.equal(publicState({ volume: -1 }).available, false);
});

test('un lettore senza brano non toglie volume e uscite, e i tasti valgono anche per chi non si dichiara', () => {
  const source = require('node:fs').readFileSync(require.resolve('../src/infrastructure/windows/media-remote'), 'utf8');
  assert.match(source, /function Wait-Operation\([^)]*\) \{ try \{[^\n]*\} catch \{ \} \}/);
  assert.match(source, /PlaybackStatus -eq 'Playing'\) \{ return \$one \}/, 'prima chi suona davvero');
  assert.match(source, /if \(-not \$done\) \{ \[NexusAudio\]::Press\(\$key\) \}/);
});

test('c’è suono anche quando nessun programma dice che cosa sta suonando', () => {
  assert.equal(publicState({ volume: 40, sounding: true, playing: null }).sounding, true);
  assert.equal(publicState({ volume: 40, playing: { title: 'Brano', active: true } }).sounding, true);
  assert.equal(publicState({ volume: 40, playing: { title: 'Brano', active: false } }).sounding, false);
});

test('copertina: solo un JPEG vero, piccolo e del brano in ascolto', () => {
  const playing = { title: 'Brano', artist: 'Artista', active: true };
  assert.deepEqual(publicCover({ playing, jpeg: '/9j/AAAA' }), { title: 'Brano', artist: 'Artista', jpeg: '/9j/AAAA' });
  for (const jpeg of ['', 'PHN2Zz4=', '/9j/<script>', `/9j/${'A'.repeat(40_000)}`]) assert.equal(publicCover({ playing, jpeg }).jpeg, '');
  assert.equal(publicCover({ playing: null, jpeg: '/9j/AAAA' }).jpeg, '');
  assert.deepEqual(normalizeMediaRequest({ op: 'cover', value: 'x' }), { op: 'cover' });
});

test('un processo solo, comandi in ordine, uscita tradotta sul PC, errore se non risponde', async () => {
  const pc = fakePc();
  const media = createMediaRemote({ spawnImpl: pc.spawnImpl, platform: 'win32', replyMs: 400 });
  await Promise.all([media.execute({ op: 'volume', value: 10 }), media.execute({ op: 'volume', value: 20 }), media.execute({ op: 'mute', value: true })]);
  const { outputs } = await media.execute({ op: 'status' });
  await media.execute({ op: 'output', value: outputs[0].id });
  assert.deepEqual(pc.seen, [['volume', 10], ['volume', 20], ['mute', true], ['status', undefined], ['output', RAW]]);
  assert.equal(pc.spawned(), 1);
  assert.equal(pc.scripts.length, 1, 'lo script arriva una volta sola, prima dei comandi');
  await assert.rejects(media.execute({ op: 'output', value: '000000000000' }), { status: 409 });
  await assert.rejects(media.execute({ op: 'next' }), { code: 'MEDIA_TIMEOUT' });
  assert.equal((await media.execute({ op: 'status' })).volume, 40, 'riparte da solo');
  media.stop();
  await assert.rejects(createMediaRemote({ platform: 'linux' }).execute({ op: 'status' }), { code: 'MEDIA_UNSUPPORTED' });
});

const MIXER = {
  top: -6, muted: false, master: true,
  strips: [
    { id: 's0', label: 'MIC 1', device: 'Microfono', gain: -60, muted: false, routes: ['b5'], live: false, place: -1 },
    { id: 's5', label: '/', device: '', gain: -12.34, muted: true, routes: ['b0'], live: false, place: 0 }
  ],
  buses: [{ id: 'b0', tag: 'A1', label: 'BOOST', device: 'Cuffie', gain: -6, muted: false }, { id: 'b5', tag: 'B1', label: 'BOOST', device: '', gain: 0, muted: false }]
};

test('Voicemeeter: il volume generale è quello delle sue uscite, e i canali hanno nomi veri', () => {
  const state = publicState({ volume: 100, muted: false, mixer: MIXER }, (id) => id === 's5');
  assert.equal(state.volume, 90);
  assert.deepEqual(state.mixer.strips.map(({ name, mic, live, gain }) => [name, mic, live, gain]), [['MIC 1', true, false, -60], ['Voicemeeter Input', false, true, -12.3]]);
  assert.deepEqual(state.mixer.buses.map(({ tag, name }) => [tag, name]), [['A1', 'Cuffie'], ['B1', 'Microfono virtuale']]);
  assert.equal(publicState({ volume: 100, mixer: { ...MIXER, master: false } }).volume, 100, 'se Windows non passa dal mixer vale il suo volume');
  assert.equal(publicState({ volume: 100, muted: false, mixer: { ...MIXER, muted: true } }).muted, true);
  assert.equal('mixer' in publicState({ volume: 40 }), false);
});

test('Voicemeeter: un canale, una cosa sola, e nulla che possa uscire dal comando', () => {
  const change = (value) => normalizeMediaRequest({ op: 'channel', value });
  assert.deepEqual(change({ id: 's5', gain: -17.54, muted: true }).value, { id: 's5', gain: -17.5 });
  assert.deepEqual(change({ id: 'b1', muted: false }).value, { id: 'b1', muted: false });
  assert.deepEqual(change({ id: 's7', route: 'b0', on: true }).value, { id: 's7', route: 'b0', on: true });
  for (const value of [null, {}, { id: 's9', gain: 0 }, { id: 's1;Command.Shutdown=1', gain: 0 }, { id: 's1', gain: 13 }, { id: 's1', gain: '0' }, { id: 's1', gain: NaN }, { id: 'b1', route: 'b0', on: true }, { id: 's1', route: 'A1=1;', on: true }]) assert.throws(() => change(value), { status: 400 });
});

test('equalizzatore, effetti e interruttori: una cosa sola per comando, dentro i limiti', () => {
  const ok = (value) => normalizeMediaRequest({ op: 'channel', value }).value;
  assert.deepEqual(ok({ id: 's0', band: 2, gain: -3.5 }), { id: 's0', band: 2, gain: -3.5 });
  assert.deepEqual(ok({ id: 'b0', flat: true }), { id: 'b0', flat: true });
  assert.deepEqual(ok({ id: 'b0', eq: false }), { id: 'b0', eq: false });
  assert.deepEqual(ok({ id: 's1', solo: true }), { id: 's1', solo: true });
  assert.deepEqual(ok({ id: 's0', gate: 2.5 }), { id: 's0', gate: 2.5 });
  for (const value of [{ id: 's0', band: 9, gain: 0 }, { id: 's0', band: 0, gain: 13 }, { id: 's0', band: 0 }, { id: 'b0', solo: true }, { id: 's0', comp: 11 }, { id: 's0', eq: 'sì' }, { id: 's0', flat: false }])
    assert.throws(() => normalizeMediaRequest({ op: 'channel', value }), { code: 'MEDIA_COMMAND_INVALID' }, JSON.stringify(value));
  assert.deepEqual(normalizeMediaRequest({ op: 'mixer-restart' }), { op: 'mixer-restart' });
});

test('programmi: volume e muto, senza rivelare il processo', () => {
  const { programId, publicPrograms } = require('../src/infrastructure/windows/program-volume');
  const id = programId('firefox');
  assert.deepEqual(normalizeMediaRequest({ op: 'program', value: { id, volume: 40 } }).value, { id, volume: 40 });
  assert.deepEqual(normalizeMediaRequest({ op: 'program', value: { id, muted: true } }).value, { id, muted: true });
  for (const value of [null, { id }, { id, volume: 101 }, { id: 'firefox', volume: 10 }, { id, volume: '10' }])
    assert.throws(() => normalizeMediaRequest({ op: 'program', value }), { code: 'MEDIA_COMMAND_INVALID' });
  const shown = publicPrograms([{ key: 'firefox', name: 'Browser\u0000', volume: 140, muted: false }, null, { name: 'senza chiave' }]);
  assert.deepEqual(shown, [{ id, name: 'Browser', volume: 100, muted: false }]);
  assert.doesNotMatch(JSON.stringify(shown), /firefox/);
});

test('un cursore audio non consuma il limite di richieste del resto di Control', () => {
  const gateway = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/remote/remote-session-gateway.js'), 'utf8');
  assert.match(gateway, /url\.pathname === '\/api\/media' && device\.scope === 'console'/);
  assert.match(gateway, /\`\$\{requestKey\}:media\`, MEDIA_REQUEST_LIMIT/);
});

// #endregion
