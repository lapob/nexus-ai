const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { QwenSpeechService } = require('../src/voice/qwen-speech');
const { FallbackSpeechService } = require('../src/voice/fallback-speech');
const { createServiceFirstVoice } = require('../src/voice/speech-stream');

function runtime(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-qwen-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of ['bin/audiocpp_server.exe', 'gguf/qwen3-tts-customvoice-q8_0.gguf']) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), 'x');
  }
  return root;
}

/** Motore finto: due secondi di voce a 24 kHz, in blocchi spezzati a metà campione. */
function fakeEngine(t, { hang = false } = {}) {
  const state = { spawns: [], bodies: [], closed: 0, exits: 0 };
  const spawnProcess = (file, args, options) => {
    const server = http.createServer((request, response) => {
      if (request.url === '/health') { response.end('{"status":"ok"}'); return; }
      const parts = []; request.on('data', (part) => parts.push(part)); request.on('end', () => {
        state.bodies.push(JSON.parse(Buffer.concat(parts)));
        response.on('close', () => { if (!response.writableEnded) state.closed += 1; });
        const samples = Buffer.alloc(96_000);
        for (let index = 0; index < 48_000; index += 1) samples.writeInt16LE(Math.round(Math.sin(index / 12) * 12_000), index * 2);
        response.write(samples.subarray(0, 30_001));
        if (!hang) setTimeout(() => response.end(samples.subarray(30_001)), 10);
      });
    });
    const child = Object.assign(new EventEmitter(), { kill() { state.exits += 1; server.closeAllConnections(); server.close(); child.emit('exit', 0); } });
    t.after(() => { server.closeAllConnections(); server.close(); });
    state.spawns.push({ args, options });
    server.listen(Number(args[args.indexOf('--port') + 1]), '127.0.0.1');
    return child;
  };
  return { state, spawnProcess };
}

const seconds = (audio) => (audio.length - 44) / 2 / 24_000;
const until = async (ready) => { for (let tries = 0; tries < 200 && !ready(); tries += 1) await new Promise((resolve) => setTimeout(resolve, 10)); };

test('una persona sola, la lingua giusta e un motore raggiungibile solo da questo PC', async (t) => {
  const { state, spawnProcess } = fakeEngine(t);
  const voice = new QwenSpeechService({ runtimeDirectory: runtime(t), spawnProcess, place: () => 'gpu' });
  const chunks = [];
  const [result] = await Promise.all([voice.synthesize({ text: 'Ciao, sono NexusNXS.', gender: 'female', delivery: 'joyful', onChunk: (chunk) => chunks.push(chunk) }), voice.ensureServer()]);
  await voice.synthesize({ text: 'Hello.', language: 'en' });
  assert.equal(state.spawns.length, 1, 'un solo motore, anche con richieste durante l’avvio');
  const [first, second] = state.bodies;
  assert.deepEqual([first.voice, first.language, first.input], ['serena', 'Italian', 'Ciao, sono Nexus.']);
  assert.deepEqual([second.voice, second.language], ['aiden', 'English']);
  assert.match(first.options.instruct, /friend.+happy/);
  assert.doesNotMatch(second.options.instruct, /happy/);
  const { args, options } = state.spawns[0];
  assert.deepEqual(args.slice(0, 2), ['--host', '127.0.0.1']);
  assert.ok(args.includes('vulkan') && args.includes('--no-ui'));
  assert.equal(Object.keys(options.env).some((name) => /NEXUS|TOKEN|KEY/.test(name)), false, 'nessun segreto passa al motore');
  assert.ok(Math.abs(seconds(result.audio) - 2.26) < .02);
  assert.ok(Math.abs(chunks.reduce((sum, chunk) => sum + seconds(chunk.audio), 0) - seconds(result.audio)) < .001, 'nessun campione perso o ripetuto');
  assert.equal(voice.shutdown(), true);
  assert.equal(voice.capabilities().available, false);
});

test('se la scheda serve ad altro la stessa voce passa al processore, senza troncare la frase', async (t) => {
  const { state, spawnProcess } = fakeEngine(t);
  let place = 'gpu';
  const voice = new QwenSpeechService({ runtimeDirectory: runtime(t), spawnProcess, place: () => place });
  const pair = new FallbackSpeechService({ primary: voice, fallback: null });
  const speaking = voice.synthesize({ text: 'Una frase già cominciata.' });
  await until(() => state.bodies.length === 1);
  place = 'cpu';
  assert.equal(pair.leaveGpu(), true);
  assert.equal(state.exits, 0, 'finché parla resta');
  assert.ok(seconds((await speaking).audio) > 2);
  assert.equal(voice.server, null, 'finita la frase lascia la scheda');
  const next = await voice.synthesize({ text: 'E la prossima.' });
  assert.equal(next.metrics.place, 'cpu');
  assert.equal(state.bodies[1].voice, state.bodies[0].voice);
  assert.ok(state.spawns[1].args.includes('cpu'));
  assert.equal(pair.leaveGpu(), false);
  voice.shutdown();
});

test('non si prepara mentre l’AI si sta caricando e dopo il silenzio libera la memoria', async (t) => {
  const { state, spawnProcess } = fakeEngine(t);
  let place = 'cpu';
  const voice = new QwenSpeechService({ runtimeDirectory: runtime(t), spawnProcess, place: () => place, idleMs: 60 });
  assert.equal(voice.warmUp(), true);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(state.spawns.length, 0);
  place = 'gpu';
  voice.warmUp();
  await until(() => state.bodies.length === 1 && !voice.server);
  assert.equal(state.spawns.length, 1);
  assert.equal(voice.server, null);
  voice.shutdown();
});

test('lo stop è immediato e un motore che non parte lascia la parola alla riserva', async (t) => {
  const { state, spawnProcess } = fakeEngine(t, { hang: true });
  const voice = new QwenSpeechService({ runtimeDirectory: runtime(t), spawnProcess, place: () => 'gpu' });
  await assert.rejects(voice.synthesize({ text: 'Frase da fermare.', onChunk: () => voice.stop() }), { code: 'VOICE_CANCELLED' });
  await until(() => state.closed === 1);
  assert.equal(state.closed, 1);
  assert.ok(voice.server, 'il motore resta pronto');
  voice.shutdown();
  const broken = new QwenSpeechService({ runtimeDirectory: runtime(t), spawnProcess: () => { const child = Object.assign(new EventEmitter(), { kill() {} }); setImmediate(() => child.emit('error', new Error('ENOENT'))); return child; } });
  const heard = [];
  const spare = { capabilities: () => ({ available: true, streaming: true, backend: 'zonos3', languages: ['it', 'pl'] }), synthesize: async ({ onChunk }) => { onChunk({ audio: 'a' }); onChunk({ audio: 'b' }); return { backend: 'zonos3', audio: 'ab' }; } };
  const pair = new FallbackSpeechService({ primary: broken, fallback: spare });
  assert.equal((await pair.synthesize({ text: 'Ciao', onChunk: (chunk) => heard.push(chunk.audio) })).backend, 'zonos3');
  assert.deepEqual(heard, ['a', 'b'], 'la riserva parla mentre genera e non si ripete');
  assert.equal(pair.primaryUsable('pl'), false, 'le altre lingue vanno dritte alla riserva');
  broken.shutdown();
});

test('nell’app si sente la voce del servizio; quella del computer solo se l’altra non comincia', async () => {
  let clock = 0, mode = 'fine', asked = 0, spoken = 0;
  const service = async ({ onChunk, signal }) => {
    asked += 1;
    if (mode === 'none') throw new Error('occupata');
    await onChunk({ audio: 'uno' });
    if (mode === 'half') throw new Error('caduta');
    if (mode === 'wait') await new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('fermata')), { once: true }));
    return { streamed: true };
  };
  const voice = createServiceFirstVoice({ service, local: { synthesize: async () => { spoken += 1; return { backend: 'kokoro-onnx' }; } }, now: () => clock });
  const heard = [], say = () => voice.synthesize({ text: 'Ciao', onChunk: (chunk) => heard.push(chunk.audio) });
  assert.equal((await say()).streamed, true);
  assert.deepEqual([heard.length, spoken], [1, 0]);
  mode = 'wait';
  const pending = say(); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(voice.stop(), true);
  await assert.rejects(pending, { code: 'VOICE_CANCELLED' });
  assert.equal(spoken, 0, 'fermata vuol dire fermata');
  mode = 'none';
  assert.equal((await say()).backend, 'kokoro-onnx');
  await say();
  assert.deepEqual([asked, spoken], [3, 2], 'per un minuto non si riprova');
  clock = 61_000; mode = 'half';
  await assert.rejects(say(), /caduta/);
  assert.equal(spoken, 2, 'mai due volte la stessa frase');
});