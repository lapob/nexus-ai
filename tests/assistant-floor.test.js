const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createAssistantFloor } = require('../src/remote/assistant-floor');
const { RemoteSessionGateway } = require('../src/remote/remote-session-gateway');
const { voicedShare, whispered } = require('../src/voice/whispered');

/** Un suono mono a 16 kHz, campione per campione. */
function wave(seconds, at = () => 0) {
  const count = Math.round(seconds * 16_000), file = Buffer.alloc(44 + count * 2);
  file.write('RIFF', 0); file.writeUInt32LE(36 + count * 2, 4); file.write('WAVEfmt ', 8); file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
  file.writeUInt32LE(16_000, 24); file.writeUInt32LE(32_000, 28); file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34); file.write('data', 36); file.writeUInt32LE(count * 2, 40);
  for (let index = 0; index < count; index += 1) file.writeInt16LE(Math.round(at(index)), 44 + index * 2);
  return file;
}
let grain = 5;
const breath = () => { grain = (grain * 16_807) % 2_147_483_647; return grain / 2_147_483_647 * 2 - 1; };
/** Sillabe: mezzo secondo di suono, un quarto di silenzio. */
const syllables = (sound, strength) => (index) => (index % 12_000 < 8_000 ? sound(index) * strength : 0) + breath() * 12;
const VOICED = (index) => [1, 2, 3, 4, 5].reduce((sum, step) => sum + Math.sin(index * step * 2 * Math.PI * 130 / 16_000) / step, 0) / 2;

test('un sussurro si riconosce dal suono, non dal volume', () => {
  assert.equal(whispered(wave(2, syllables(VOICED, 5_000))), false);
  assert.equal(whispered(wave(2, syllables(VOICED, 250))), false, 'una voce debole resta una voce');
  assert.equal(whispered(wave(2, syllables(breath, 900))), true);
  assert.equal(whispered(wave(2, syllables(breath, 7_000))), true, 'un sussurro vicino al microfono resta un sussurro');
  assert.equal(whispered(wave(2)), null, 'dal silenzio non si capisce nulla');
  assert.equal(whispered(wave(.15, breath)), null);
  assert.ok(voicedShare(wave(2, syllables(VOICED, 5_000))) > .8);
});

test('la parola è di un dispositivo solo, e chi la perde lo sa subito', async () => {
  let at = 1_000_000;
  const floor = createAssistantFloor({ now: () => at });
  assert.deepEqual(floor.open('polso'), { same: false, answer: false });
  const waits = floor.wait('polso');
  at += 5_000;
  assert.deepEqual(floor.open('telefono'), { same: true, answer: false });
  assert.equal(await waits, true);
  assert.equal(await floor.wait('polso'), true, 'chi torna davanti mentre altrove si parla si ritira');
  // Una frase partita un attimo prima del passaggio non riprende la parola.
  const phone = floor.wait('telefono');
  floor.use('polso');
  assert.equal(await Promise.race([phone, new Promise((resolve) => { setTimeout(() => resolve('ancora sua'), 20); })]), 'ancora sua');
  at += 10_000;
  floor.use('polso');
  assert.equal(await phone, true, 'parlando di nuovo dal polso il discorso torna lì');
  at += 10 * 60_000;
  assert.deepEqual(floor.open('telefono'), { same: false, answer: false }, 'dopo tanto silenzio si ricomincia ascoltando');
  floor.forget('telefono');
});

test('la risposta riprende dalla frase che si stava ascoltando', () => {
  let at = 1_000_000;
  const floor = createAssistantFloor({ now: () => at }), heard = [];
  floor.open('polso');
  const talk = floor.begin('polso');
  talk.token('Era una notte di **luna**. '); talk.token('Il mare era calmo. Poi arrivò il vento');
  floor.voice('Era una notte di luna.')(2_000);
  floor.voice('Il mare era calmo.')(2_000);
  at += 2_500;
  assert.deepEqual(floor.open('telefono'), { same: true, answer: true });
  talk.left('polso');
  assert.equal(talk.signal.aborted, false, 'chi ha lasciato il discorso non ferma la risposta');
  assert.equal(floor.follow('altro', () => {}), false);
  const leave = floor.follow('telefono', (event) => heard.push(event.token || event.type));
  assert.deepEqual(heard, ['Il mare era calmo. Poi arrivò il vento']);
  talk.token(' da nord.');
  talk.end('intera');
  assert.deepEqual(heard.slice(1), [' da nord.', 'complete']);
  leave();
  assert.equal(talk.signal.aborted, false);
  // Finita da un pezzo: non si ridice.
  at += 60_000;
  assert.deepEqual(floor.open('polso'), { same: true, answer: false });

  const cut = floor.begin('polso');
  cut.token('Uno due tre. ');
  at += 100;
  assert.equal(floor.open('telefono').answer, true, 'non ancora detta: si dice tutta qui');
  floor.follow('telefono', () => {})();
  assert.equal(cut.signal.aborted, true, 'se si ferma chi la segue, si ferma anche la risposta');
});

test('dal polso al telefono: stessa domanda, stessa risposta, stesso tono', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-floor-')), records = new Map();
  const probe = http.createServer(); await new Promise((resolve) => { probe.listen(0, '127.0.0.1', resolve); }); const port = probe.address().port; await new Promise((resolve) => { probe.close(resolve); });
  const state = { tone: '', release: null, signal: null };
  const gateway = new RemoteSessionGateway({
    statePath: path.join(root, 'remote-access.json'), logger: { info() {}, warn() {} },
    conversationStore: { list: () => [...records.values()], get: (id) => records.get(id) || null, save: (record) => { records.set(record.id, record); return record; } },
    readinessProvider: () => true, voiceCapabilityProvider: () => true, voiceInputCapabilityProvider: () => true,
    voiceTranscriber: async () => ({ text: 'raccontami una storia', confidence: .9 }),
    voiceSynthesizer: async ({ delivery, onChunk }) => { state.tone = delivery; onChunk({ audio: wave(3) }); return {}; },
    onMessage: async (input) => {
      state.signal = input.signal;
      input.onToken('Prima frase. ');
      await new Promise((resolve) => { state.release = resolve; });
      input.onToken('Seconda frase.');
      return { ...input.conversation, turns: [{ role: 'assistant', content: 'Prima frase. Seconda frase.' }] };
    },
    presenceStatusProvider: async () => ({ available: true, applications: [{ id: 'brave', label: 'Brave', state: 'open', open: true, canClose: true, available: true }] })
  });
  t.after(async () => { await gateway.stop?.(); fs.rmSync(root, { recursive: true, force: true }); });
  await gateway.configure({ enabled: true, port });
  const base = `http://127.0.0.1:${port}`, json = { 'Content-Type': 'application/json' };
  async function device(name) {
    const keys = crypto.generateKeyPairSync('ed25519'), identity = { algorithm: 'ed25519', publicKey: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') };
    const { token } = await (await fetch(`${base}/api/pair`, { method: 'POST', headers: { ...json, Referer: `${base}/console` }, body: JSON.stringify({ code: gateway.createPairingCode({ scope: 'console' }).code, scope: 'console', deviceName: name, deviceIdentity: identity }) })).json();
    const auth = { Authorization: `Bearer ${token}` };
    let pass = '';
    const call = (route, body = {}, { signal, type = 'application/json' } = {}) => fetch(`${base}/api/console/assistant/${route}`, { method: 'POST', signal, headers: { ...auth, 'Content-Type': type, 'X-Nexus-Assistant': pass }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    return { call, async open() {
      const challenge = await (await fetch(`${base}/api/device/challenge`, { method: 'POST', headers: { ...auth, ...json }, body: JSON.stringify({ purpose: 'assistant' }) })).json();
      const opened = await (await call('open', { deviceProof: { challengeId: challenge.challengeId, signature: crypto.sign(null, Buffer.from(challenge.payload, 'base64url'), keys.privateKey).toString('base64url') } })).json();
      pass = opened.pass;
      return opened;
    } };
  }
  const watch = await device('Orologio'), phone = await device('Telefono');
  const first = await watch.open();
  assert.equal(first.carries || first.last, undefined);

  // Sussurrata: si risponde allo stesso modo, finché non si torna a parlare.
  const whispering = { type: 'audio/wav' };
  assert.deepEqual(await (await watch.call('hear', wave(2, syllables(breath, 900)), whispering)).json(), { text: 'raccontami una storia', soft: true });
  await (await watch.call('say', { text: 'Eccomi.', flow: true })).arrayBuffer();
  assert.equal(state.tone, 'whisper');
  await watch.call('understand', { text: 'Parla normale' });
  assert.deepEqual(await (await watch.call('hear', wave(2, syllables(breath, 900)), whispering)).json(), { text: 'raccontami una storia' }, 'chi chiede di parlare normale viene ascoltato');
  await watch.call('understand', { text: 'Parla piano' });
  assert.equal((await (await watch.call('hear', wave(2, syllables(VOICED, 4_000)), whispering)).json()).soft, true);

  const moved = watch.call('floor').then((response) => response.json()), line = new AbortController();
  const answer = await watch.call('ask', { text: 'Raccontami una storia' }, { signal: line.signal });
  while (!state.release) await new Promise((resolve) => { setTimeout(resolve, 5); });
  await (await watch.call('say', { text: 'Prima frase.', flow: true })).arrayBuffer();
  assert.equal((await phone.open()).carries, true);
  assert.deepEqual(await moved, { moved: true });
  line.abort();
  await answer.text().catch(() => {});
  await new Promise((resolve) => { setTimeout(resolve, 40); });
  assert.equal(state.signal.aborted, false);
  const rest = phone.call('follow').then((response) => response.text());
  await new Promise((resolve) => { setTimeout(resolve, 40); });
  state.release();
  const events = (await rest).trim().split('\n').map((entry) => JSON.parse(entry));
  assert.deepEqual(events.map((event) => event.token || event.type), ['start', 'Prima frase. ', 'Seconda frase.', 'complete']);
  assert.equal([...records.values()][0].turns.at(-1).content, 'Prima frase. Seconda frase.', 'nel discorso resta intera');

  // Una domanda aperta al polso aspetta il sì del telefono; tornando al polso si rivede l'ultima cosa detta.
  assert.equal((await (await phone.call('understand', { text: 'Chiudi tutto' })).json()).say, 'Chiudo Brave?');
  assert.equal((await watch.open()).last, 'Chiudo Brave?');
  assert.deepEqual((await (await watch.call('understand', { text: 'Sì' })).json()).commands, [{ do: 'close', id: 'brave', label: 'Brave' }]);
  assert.equal((await phone.open()).last, 'Chiudo Brave.');
});