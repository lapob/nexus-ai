const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { LocalTranscriber, createListening } = require('../src/voice/local-transcriber');
const { agreement } = require('../src/voice/listening-worker');
const { mendNames } = require('../src/voice/heard-names');
const parakeet = require('../config/parakeet-runtime.json');
const cohere = require('../config/cohere-runtime.json');

function wave(seconds = 1, rate = 16_000) {
  const data = Buffer.alloc(Math.round(seconds * rate * 2)), head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** Un orecchio finto: risponde come il processo vero, senza caricare nulla. */
function ear(t, { reply = () => ({ text: 'apri Steam', confidence: .9 }), load = 'ready', fallback, ...options } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-ear-')), workers = [];
  fs.writeFileSync(path.join(root, 'a'), 'x');
  const start = () => {
    const events = new EventEmitter(), worker = { killed: false, sent: [] };
    workers.push(worker);
    return {
      send: (message) => { worker.sent.push(message); setImmediate(() => { if (message.type === 'load') events.emit('message', { type: load }); else { const answer = reply(message); if (answer) events.emit('message', { type: 'heard', id: message.id, ...answer }); } }); },
      kill: () => { worker.killed = true; setImmediate(() => events.emit('exit')); },
      onMessage: (listener) => events.on('message', listener), onExit: (listener) => events.once('exit', listener), crash: worker.crash = () => events.emit('exit')
    };
  };
  const spare = fallback === undefined ? { calls: 0, audioAvailable: () => true, transcribeAudio: async () => { spare.calls += 1; return { text: 'riserva', backend: 'whisper' }; }, shutdown: () => true } : fallback;
  const transcriber = new LocalTranscriber({ runtimeDirectory: root, files: { a: '' }, start, fallback: spare, ...options });
  t.after(() => { transcriber.shutdown(); fs.rmSync(root, { recursive: true, force: true }); });
  return { transcriber, workers, spare };
}

test('l’orecchio resta pronto: un solo processo per tante frasi, con la sicurezza di ciò che ha capito', async (t) => {
  const { transcriber, workers } = ear(t);
  const heard = await Promise.all([1, 2, 3].map(() => transcriber.transcribeAudio({ audio: wave(), language: 'it' })));
  assert.deepEqual(heard.map((entry) => [entry.text, entry.confidence, entry.backend]), Array(3).fill(['apri Steam', .9, 'parakeet']));
  assert.equal(workers.length, 1);
  assert.equal(transcriber.release(), true);
  assert.equal(workers[0].killed, true, 'la memoria si libera davvero');
  assert.equal((await transcriber.transcribeAudio({ audio: wave() })).text, 'apri Steam', 'e si riparte alla frase dopo');
  assert.equal(workers.length, 2);
});

test('dopo il silenzio il processo si chiude da solo', async (t) => {
  const { transcriber, workers } = ear(t, { idleMs: 20 });
  await transcriber.transcribeAudio({ audio: wave() });
  await new Promise((resolve) => { setTimeout(resolve, 80); });
  assert.equal(workers[0].killed, true);
});

test('se il motore manca, cambia o cade, ascolta la riserva', async (t) => {
  const broken = ear(t, { load: 'failed' });
  assert.equal((await broken.transcriber.transcribeAudio({ audio: wave() })).backend, 'whisper');
  await broken.transcriber.transcribeAudio({ audio: wave() });
  assert.equal(broken.workers.length, 1, 'un file cambiato non si ricarica a ogni frase');
  const alone = ear(t, { load: 'failed', fallback: null });
  await assert.rejects(alone.transcriber.transcribeAudio({ audio: wave() }), { code: 'VOICE_BACKEND_UNAVAILABLE' });
  assert.equal(alone.transcriber.audioAvailable(), false);
  const fallen = ear(t, { reply: () => null }), pending = fallen.transcriber.transcribeAudio({ audio: wave() });
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  fallen.workers[0].crash();
  assert.equal((await pending).backend, 'whisper');
  const other = ear(t);
  assert.equal((await other.transcriber.transcribeAudio({ audio: wave(), language: 'ja' })).backend, 'whisper');
  assert.equal((await other.transcriber.transcribeAudio({ audio: wave(1, 44_100) })).backend, 'whisper');
  assert.equal(other.workers.length, 0);
});

test('silenzio, annullo, attesa e audio non valido hanno ciascuno la sua risposta', async (t) => {
  await assert.rejects(ear(t, { reply: () => ({ text: '' }) }).transcriber.transcribeAudio({ audio: wave() }), { code: 'VOICE_NO_SPEECH' });
  await assert.rejects(ear(t).transcriber.transcribeAudio({ audio: Buffer.from('no') }), { code: 'VOICE_INVALID_AUDIO' });
  await assert.rejects(ear(t, { reply: () => null }).transcriber.transcribeAudio({ audio: wave(), timeoutSeconds: 1 }), { code: 'VOICE_TIMEOUT' });
  const controller = new AbortController(), stuck = ear(t, { reply: () => null }).transcriber, waiting = stuck.transcribeAudio({ audio: wave(), signal: controller.signal });
  controller.abort();
  await assert.rejects(waiting, { code: 'VOICE_CANCELLED' });
  const crowd = Array.from({ length: 5 }, () => stuck.transcribeAudio({ audio: wave(), timeoutSeconds: 1 }).catch((error) => error.code));
  assert.equal((await Promise.all(crowd)).filter((code) => code === 'VOICE_BUSY').length, 1);
});

test('i nomi capiti a orecchio tornano quelli dei programmi, il resto non si tocca', () => {
  const names = ['Steam', 'Brave', 'Spotify', 'Visual Studio Code', 'Blocco note'];
  assert.equal(mendNames('apri stim', names), 'apri Steam');
  assert.equal(mendNames('Apri breiv e chiudi spotifai', names), 'Apri Brave e chiudi Spotify');
  assert.equal(mendNames('apristim', names), 'apri Steam');
  for (const text of ['apri la porta', 'Mi aprirai il cancello?', 'Quando chiudono i negozi?', 'Ho visto un bravo attore', 'apri']) assert.equal(mendNames(text, names), text);
});

test('due ascolti che non concordano valgono come una frase non capita', () => {
  assert.equal(agreement('Accendi tutto!', 'accendi tutto'), 1);
  assert.ok(agreement('alza il volume adesso', 'alza il volume adagio') ** 1.6 > .62, 'tre parole su quattro bastano');
  assert.ok(agreement('metti in pausa', 'mettin pause') ** 1.6 < .62);
  assert.equal(agreement('capriccio di ferro', ''), 0);
});

test('la lingua arriva al motore e chi non la capisce passa la frase al seguente', async (t) => {
  const best = ear(t, { engine: cohere });
  assert.equal((await best.transcriber.transcribeAudio({ audio: wave(), language: 'it-IT' })).backend, 'cohere');
  assert.equal(best.workers[0].sent[0].id, 'cohere');
  assert.equal(best.workers[0].sent[1].language, 'it');
  assert.equal((await best.transcriber.transcribeAudio({ audio: wave(), language: 'ru' })).backend, 'whisper');
  const chain = createListening({ directoryOf: (name) => path.join(os.tmpdir(), 'nexus-assente', name), fallback: best.spare });
  t.after(() => chain.shutdown());
  assert.deepEqual([chain.engine.id, chain.fallback.engine.id], ['cohere', 'parakeet']);
  assert.equal((await chain.transcribeAudio({ audio: wave(), language: 'it' })).backend, 'whisper');
});

test('ogni file dei motori ha la sua impronta e un archivio da cui arriva', () => {
  for (const manifest of [cohere, parakeet]) {
    for (const [name, hash] of Object.entries(manifest.files)) {
      assert.match(hash, /^[a-f0-9]{64}$/);
      assert.ok(manifest.archives.some((entry) => name.startsWith(`${entry.folder}/`)));
    }
  }
});
