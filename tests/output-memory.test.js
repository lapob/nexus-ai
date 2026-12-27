/**
 * @module tests/output-memory
 * @description La curva di ogni uscita: si impara, torna con il suo dispositivo, e sul disco non lascia nomi.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createOutputMemory } = require('../src/infrastructure/windows/output-memory');
const { createMediaRemote } = require('../src/infrastructure/windows/media-remote');

// #region Prove

const flat = () => [0, 0, 0, 0, 0, 0];
const bus = (id, device, gains = flat(), more = {}) => ({ id, tag: `A${Number(id[1]) + 1}`, device, gain: 0, muted: false, eq: { on: true, gains }, ...more });

test('la curva segue il dispositivo, anche dopo un riavvio, e non si perde se il mixer tarda', () => {
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-curve-')), 'uscite.json');
  const warm = [6, 3, 0, 0, -2, -4];
  let memory = createOutputMemory({ filePath });
  assert.equal(memory.follow({ buses: [bus('b0', 'Cuffie', warm)] }), null);
  assert.equal(memory.follow({ buses: [bus('b0', 'Casse', warm)] }), null, 'un dispositivo nuovo parte da ciò che si sente');
  assert.equal(memory.follow({ buses: [bus('b0', 'Casse')] }), null);
  memory.save();
  assert.doesNotMatch(fs.readFileSync(filePath, 'utf8'), /Cuffie|Casse/);
  memory = createOutputMemory({ filePath });
  assert.deepEqual(memory.follow({ buses: [bus('b0', 'Cuffie')] }), { id: 'b0', level: 0, on: true, gains: warm });
  assert.deepEqual(memory.follow({ buses: [bus('b0', 'Cuffie')] })?.gains, warm, 'il mixer non l’ha ancora presa: non la si dimentica');
  assert.equal(memory.follow({ buses: [bus('b0', 'Cuffie', warm)] }), null);
  assert.deepEqual(memory.follow({ buses: [bus('b0', 'Casse', warm)] })?.gains, flat());
  fs.rmSync(path.dirname(filePath), { recursive: true, force: true });
});

test('anche il livello segue il dispositivo, pure senza equalizzatore', () => {
  const memory = createOutputMemory(), plain = (device, gain) => ({ buses: [{ id: 'b0', device, gain, muted: false }] });
  memory.follow(plain('Cuffie', -24));
  memory.follow(plain('Casse', -24));
  assert.equal(memory.follow(plain('Casse', -3)), null);
  assert.deepEqual(memory.follow(plain('Cuffie', -3)), { id: 'b0', level: -24 });
  assert.equal(memory.follow(plain('Cuffie', -24)), null);
  assert.deepEqual(memory.follow(plain('Casse', -24)), { id: 'b0', level: -3 });
});

test('il volume che si legge è quello dell’uscita che si ascolta', () => {
  const { publicState } = require('../src/infrastructure/windows/media-remote');
  const reply = { volume: 100, outputs: [], mixer: { master: true, top: 0, strips: [], buses: [bus('b0', 'Casse', flat(), { muted: true }), bus('b1', 'Cuffie', flat(), { gain: -30 })] } };
  assert.equal(publicState(reply, undefined, ['b1']).volume, 50, 'le casse, più forti ma mute, non contano');
  assert.equal(publicState(reply, undefined, ['b0', 'b1']).volume, 100);
  assert.equal(publicState(reply).volume, 100);
  assert.match(require('../src/infrastructure/windows/voicemeeter').MIXER_TYPE, /void Volume\(int percent, int\[\] on\) \{\s+var heard = Chosen\(Heard\(\), on\);/, 'e solo quella si muove');
});

test('un file rovinato o manomesso non arriva al mixer', () => {
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-curve-')), 'uscite.json');
  for (const text of ['{', '{"on":["b0;Command"],"slots":{"b0":"x"},"curves":{"aaaaaaaaaaaa":{"level":0,"on":true,"gains":["1;Command.Shutdown=1"]}}}']) {
    fs.writeFileSync(filePath, text);
    const memory = createOutputMemory({ filePath });
    assert.deepEqual(memory.listening(), []);
    assert.equal(memory.follow({ buses: [bus('b0', 'Cuffie')] }), null);
  }
  fs.rmSync(path.dirname(filePath), { recursive: true, force: true });
});

test('cuffie e casse del mixer: si passa dall’una all’altra senza scavalcarlo, e il muto ricorda quale', async () => {
  const seen = [], state = [bus('b0', 'Casse'), bus('b1', 'Cuffie')];
  const spawnImpl = () => {
    const child = new EventEmitter();
    child.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
    child.kill = () => {};
    child.stdin = Object.assign(new EventEmitter(), { write(line) {
      if (!line.startsWith('{')) return;
      const { id, op, value, on } = JSON.parse(line);
      if (op !== 'status') seen.push([op, value, on]);
      if (op === 'listen') state.forEach((one, index) => { one.muted = index !== value; });
      if (op === 'mute') state.forEach((one, index) => { one.muted = value || !on.includes(index); });
      const outputs = [['v', 'Voicemeeter Input', true], ['c', 'Casse', false], ['h', 'Cuffie', false], ['m', 'Monitor', false]].map(([key, name, current]) => ({ id: key, name, current }));
      setImmediate(() => child.stdout.emit('data', `${JSON.stringify({ id, ok: true, volume: 100, outputs, mixer: { master: true, top: 0, strips: [], buses: state } })}\n`));
    } });
    return child;
  };
  const media = createMediaRemote({ spawnImpl, platform: 'win32', replyMs: 400 });
  const current = (reply) => reply.outputs.filter((one) => one.current).map((one) => one.name);
  try {
    const first = await media.execute({ op: 'status' });
    assert.deepEqual(current(first), ['Casse', 'Cuffie'], 'si sentono tutte e due');
    const pick = (name) => media.execute({ op: 'output', value: first.outputs.find((one) => one.name === name).id });
    const phones = await pick('Cuffie');
    assert.deepEqual(current(phones), ['Cuffie']);
    assert.equal(phones.outputs.find((one) => one.current).bus, 'b1');
    assert.deepEqual(current(await media.execute({ op: 'mute', value: true })), ['Cuffie']);
    assert.deepEqual(current(await media.execute({ op: 'mute', value: false })), ['Cuffie'], 'le casse restano spente');
    await pick('Monitor');
    assert.deepEqual(seen, [['listen', 1, undefined], ['mute', true, [1]], ['mute', false, [1]], ['output', 'm', undefined]]);
  } finally { media.stop(); }
});

// #endregion
