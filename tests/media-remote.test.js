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
  const seen = [];
  let spawned = 0;
  const spawnImpl = () => {
    spawned += 1;
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.kill = () => {};
    child.stdin = Object.assign(new EventEmitter(), { write(line) {
      const request = JSON.parse(line);
      seen.push([request.op, request.value]);
      if (request.op === 'next') return;
      setImmediate(() => child.stdout.emit('data', `${JSON.stringify({ id: request.id, ok: true, volume: 40, muted: false, outputs: [{ id: RAW, name: 'Cuffie', current: true }], playing: null })}\n`));
    } });
    return child;
  };
  return { seen, spawnImpl, spawned: () => spawned };
}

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
  await assert.rejects(media.execute({ op: 'output', value: '000000000000' }), { status: 409 });
  await assert.rejects(media.execute({ op: 'next' }), { code: 'MEDIA_TIMEOUT' });
  assert.equal((await media.execute({ op: 'status' })).volume, 40, 'riparte da solo');
  media.stop();
  await assert.rejects(createMediaRemote({ platform: 'linux' }).execute({ op: 'status' }), { code: 'MEDIA_UNSUPPORTED' });
});

// #endregion
