const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { ZonosSpeechService, spokenText } = require('../src/voice/zonos-speech');
const { LeadTrimmer, PcmResampler, SpeechChunker, TailSoftener, waveFromPcm } = require('../src/voice/speech-pcm');
const { FallbackSpeechService } = require('../src/voice/fallback-speech');
const { RemoteSpeechQueue } = require('../src/voice/speech-arbiter');

function runtime(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-zonos-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of ['bin/zonos3-server.exe', 'gguf/backbone-ptq.gguf', 'gguf/zac-keep2.gguf', 'gguf/voices/README.md']) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), 'x');
  }
  return root;
}

/** Server finto con lo stesso contratto: chiave obbligatoria, voci, PCM float in blocchi non allineati. */
function fakeServer(t, { hang = false } = {}) {
  const state = { spawns: [], bodies: [], closed: 0, unauthorized: 0 };
  const spawnProcess = (file, args, options) => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stderr: new PassThrough(), pid: 4242, kill() { server.closeAllConnections(); server.close(); child.emit('exit', 0); } });
    state.spawns.push({ file, args, options });
    const server = http.createServer((request, response) => {
      if (request.headers.authorization !== `Bearer ${options.env.ZONOS3_ACCESS_TOKEN}`) { state.unauthorized += 1; response.writeHead(401).end(); return; }
      if (request.url === '/v2/speakers') { response.end(JSON.stringify({ speakers: [{ id: 'g', label: 'Ginevra it F 1' }, { id: 'l', label: 'Lorenzo it M 1' }, { id: 'w', label: 'Wyatt en-American M 1' }] })); return; }
      const parts = []; request.on('data', (part) => parts.push(part)); request.on('end', () => {
        state.bodies.push(JSON.parse(Buffer.concat(parts)));
        response.on('close', () => { if (!response.writableEnded) state.closed += 1; });
        const samples = Buffer.alloc(44_100 * 4 * 2);
        for (let index = 0; index < 88_200; index += 1) samples.writeFloatLE(Math.sin(index / 20) * .5, index * 4);
        response.write(samples.subarray(0, 40_001));
        if (!hang) setTimeout(() => response.end(samples.subarray(40_001)), 10);
      });
    });
    t.after(() => { server.closeAllConnections(); server.close(); });
    server.listen(0, '127.0.0.1', () => child.stderr.write(`zonos3-server: listening on http://127.0.0.1:${server.address().port}  (studio: not built)\n`));
    return child;
  };
  return { state, spawnProcess };
}

const seconds = (audio, rate) => (audio.length - 44) / 2 / rate;

test('ZONOS3 usa voci madrelingua, la lingua giusta e un server locale con chiave propria', async (t) => {
  const { state, spawnProcess } = fakeServer(t);
  const voice = new ZonosSpeechService({ runtimeDirectory: runtime(t), spawnProcess });
  assert.equal(voice.capabilities().available, true);
  const chunks = [];
  const [result] = await Promise.all([voice.synthesize({ text: 'Ciao, sono NexusNXS.', gender: 'female', onChunk: (chunk) => chunks.push(chunk) }), voice.ensureServer()]);
  await voice.synthesize({ text: 'Hello.', language: 'en' });
  assert.equal(state.spawns.length, 1, 'un solo server, anche con richieste durante l’avvio');
  assert.deepEqual(state.bodies.map((body) => [body.speaker_embedding_id, body.language, body.text]), [['g', 'it', 'Ciao, sono Nexus.'], ['w', 'en_us', 'Hello.']]);
  const { args, options } = state.spawns[0];
  assert.deepEqual(args.slice(1, 6), ['--host', '127.0.0.1', '--port', '0', '--cpu']);
  assert.match(options.env.ZONOS3_ACCESS_TOKEN, /^[a-f0-9]{48}$/);
  assert.equal(options.env.ZONOS3_EXIT_WITH_STDIN, '1', 'il server muore con il processo padre');
  assert.equal(options.env.NEXUS_VOICE_ENGINE, undefined);
  assert.equal(state.unauthorized, 0);
  assert.ok(Math.abs(seconds(result.audio, 44_100) - 2.34) < .01);
  assert.ok(chunks.length >= 2 && chunks.every((chunk, index) => chunk.seq === index));
  assert.ok(Math.abs(chunks.reduce((sum, chunk) => sum + seconds(chunk.audio, 44_100), 0) - 2.34) < .01, 'nessun campione perso o ripetuto');
  assert.equal(voice.shutdown(), true);
  assert.equal(voice.capabilities().available, false);
});

test('lo stop chiude la richiesta, tiene caldo il server e non ricade sulla riserva', async (t) => {
  const { state, spawnProcess } = fakeServer(t, { hang: true });
  const primary = new ZonosSpeechService({ runtimeDirectory: runtime(t), spawnProcess });
  let spare = 0;
  const voice = new FallbackSpeechService({ primary, fallback: { capabilities: () => ({ available: true, backend: 'kokoro-onnx', languages: ['it'] }), synthesize: async () => { spare += 1; } } });
  const pending = voice.synthesize({ text: 'Frase da fermare.', onChunk: () => voice.stop() });
  await assert.rejects(pending, { code: 'VOICE_CANCELLED' });
  assert.equal(spare, 0);
  for (let tries = 0; tries < 200 && !state.closed; tries += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(state.closed, 1);
  assert.ok(primary.server, 'il server resta pronto');
  primary.shutdown();
});

test('senza runtime o con errore di avvio parla la riserva', async (t) => {
  const missing = new ZonosSpeechService({ runtimeDirectory: path.join(os.tmpdir(), 'assente') });
  assert.equal(missing.capabilities().available, false);
  assert.equal(missing.warmUp(), false);
  const broken = new ZonosSpeechService({ runtimeDirectory: runtime(t), spawnProcess: () => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stderr: new PassThrough(), kill() {} });
    setImmediate(() => child.emit('error', new Error('ENOENT'))); return child;
  } });
  const voice = new FallbackSpeechService({ primary: broken, fallback: { capabilities: () => ({ available: true, backend: 'kokoro-onnx', languages: ['it'] }), synthesize: async () => ({ backend: 'kokoro-onnx' }) } });
  assert.equal((await voice.synthesize({ text: 'Ciao' })).backend, 'kokoro-onnx');
  assert.equal(broken.server, null, 'un avvio fallito non resta appeso');
  broken.shutdown();
});

test('dopo l’inattività il server si chiude e libera la memoria', async (t) => {
  const { spawnProcess } = fakeServer(t);
  const voice = new ZonosSpeechService({ runtimeDirectory: runtime(t), spawnProcess, idleMs: 20 });
  await voice.synthesize({ text: 'Ciao.' });
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(voice.server, null);
  voice.shutdown();
});

test('AI spenta: la voce lascia subito la memoria e riparte alla frase dopo', async (t) => {
  const { spawnProcess } = fakeServer(t);
  const voice = new ZonosSpeechService({ runtimeDirectory: runtime(t), spawnProcess });
  const pair = new FallbackSpeechService({ primary: voice, fallback: null });
  await voice.synthesize({ text: 'Ciao.' });
  assert.equal(pair.release(), true);
  assert.equal(voice.server, null);
  assert.equal(pair.release(), false, 'già spenta');
  assert.equal((await voice.synthesize({ text: 'Eccomi.' })).backend, 'zonos3');
  voice.shutdown();
  const bootstrap = fs.readFileSync(path.join(__dirname, '..', 'src', 'application', 'bootstrap.js'), 'utf8');
  assert.match(bootstrap, /const pauseAi = [^\n]+remoteNeuralSpeech\.release\(\)/);
  assert.match(bootstrap, /if \(headlessMode && managedRuntimeEnabled && managedRuntime\.paused\) return;/, 'ad AI spenta la voce non si prepara');
});

test('nomi di file letti a parole, indirizzi e versioni intatti', () => {
  assert.equal(spokenText('Apri  package.json e dati_finali.xlsx'), 'Apri package punto json e dati finali punto xlsx');
  assert.equal(spokenText('Versione 1.64.0 alle 9:30'), 'Versione 1.64.0 alle 9:30');
  assert.equal(spokenText('Open package.json', 'en'), 'Open package.json');
});

test('il ricampionamento conserva durata e tono, anche a blocchi', () => {
  const input = Float32Array.from({ length: 44_100 }, (_, index) => Math.sin((2 * Math.PI * 440 * index) / 44_100) * .5);
  const whole = new PcmResampler(44_100, 24_000).push(input, true);
  const split = new PcmResampler(44_100, 24_000); const parts = [];
  for (let at = 0; at < input.length; at += 1_777) parts.push(...split.push(input.subarray(at, at + 1_777)));
  parts.push(...split.push(new Float32Array(0), true));
  assert.ok(Math.abs(whole.length - 24_000) <= 1);
  assert.equal(parts.length, whole.length);
  let error = 0;
  for (let index = 200; index < 23_800; index += 1) error = Math.max(error, Math.abs(whole[index] - parts[index]), Math.abs(whole[index] - Math.sin((2 * Math.PI * 440 * index) / 24_000) * .5));
  assert.ok(error < .005, `errore ${error}`);
});

test('una risposta lunga dal web resta nei limiti di segmenti, in ordine e senza perdite', async () => {
  const wave = (length) => waveFromPcm(Buffer.alloc(Math.round(length * 24_000) * 2, 1), 24_000);
  let spoken = 0;
  const neural = { capabilities: () => ({ available: true, streaming: true, languages: ['it'] }), stop() {}, shutdown() {},
    async synthesize({ text, onChunk }) { for (let left = text.length / 13; left > .001; left -= 1) { const part = Math.min(1, left); spoken += part; onChunk({ mimeType: 'audio/wav', audio: wave(part) }); } return { audio: wave(1) }; } };
  const queue = new RemoteSpeechQueue({ neural });
  const received = [];
  const result = await queue.synthesize({ owner: 'a', text: 'Una frase di prova abbastanza lunga da leggere. '.repeat(83).trim(), onChunk: async (chunk, index) => { received.push([index, chunk]); } });
  assert.equal(result.streamed, true);
  assert.ok(spoken > 290 && received.length <= 32, `${received.length} segmenti per ${Math.round(spoken)} s`);
  assert.deepEqual(received.map(([index]) => index), received.map((_, index) => index));
  assert.ok(Math.abs(received.reduce((sum, [, chunk]) => sum + seconds(chunk.audio, 24_000), 0) - spoken) < .1);
  assert.ok(received.every(([, chunk]) => chunk.audio.length < 3 * 1024 * 1024 - 1024));
  queue.shutdown();
});

test('un client che rifiuta un blocco interrompe la lettura', async () => {
  const chunker = new SpeechChunker({ emit: () => { throw new Error('client chiuso'); } });
  chunker.push({ audio: waveFromPcm(Buffer.alloc(48_000), 24_000) });
  await assert.rejects(chunker.flush(), /client chiuso/);
});

test('una frase non finisce mai a bocca aperta: si spegne e lascia un filo d’aria', () => {
  const loud = Float32Array.from({ length: 1_000 }, () => .5), tail = new TailSoftener(1_000);
  const first = tail.push(loud);
  assert.equal(first.length, 965, 'trattiene solo gli ultimi istanti');
  const closed = tail.push(new Float32Array(0), true);
  assert.equal(closed.length, 195);
  assert.ok(closed[0] > .49 && closed[17] < .3 && Math.abs(closed[34]) < 1e-6);
  assert.ok(closed.slice(35).every((value) => value === 0));
  assert.equal(new TailSoftener(1_000).push(new Float32Array(0), true).length, 0, 'nessun suono, nessuna aria');
});

test('l’attacco è sempre uguale: resta un respiro di silenzio, qualunque cosa faccia il motore', () => {
  const voice = Float32Array.from({ length: 500 }, () => .5), quiet = (size) => new Float32Array(size);
  const slow = new LeadTrimmer(1_000);
  assert.equal(slow.push(quiet(150)).length, 0, 'il silenzio si trattiene');
  assert.equal(slow.push(Float32Array.from([...quiet(100), ...voice])).length, 600);
  assert.equal(slow.push(quiet(80)).length, 80, 'le pause dopo restano com’erano');
  assert.equal(new LeadTrimmer(1_000).push(voice).length, 600, 'chi comincia subito prende fiato');
  assert.equal(new LeadTrimmer(1_000).push(quiet(40), true).length, 40, 'un silenzio intero non sparisce');
});
