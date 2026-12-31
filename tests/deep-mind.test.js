const assert = require('node:assert/strict');
const test = require('node:test');
const { setTimeout: wait } = require('node:timers/promises');
const { createDeepMind, deepModelOf } = require('../src/application/deep-mind');
const { MODEL_CATALOG, automaticChatCandidates, isUserSelectableModel } = require('../src/ai/model-manifest');
const { loadOptions } = require('../src/ai/providers/ollama-provider');

const GIB = 1024 ** 3;
const DEEP = Object.values(MODEL_CATALOG).find((entry) => entry.role === 'deep').id;
const DAILY = 'gemma4:26b-a4b-it-qat';
const settings = Object.freeze({ chatModel: DAILY, fastModel: DAILY });
const mind = (more = {}) => createDeepMind({ listModels: async () => [{ id: DAILY }, { id: DEEP }], comeBack: async () => {}, freeMemory: () => 20 * GIB, ...more });

test('chi sceglie «Zenit» riceve il modello profondo, gli altri quello di sempre', async () => {
  assert.deepEqual(await mind().settingsFor(settings, true), { chatModel: DEEP, fastModel: DEEP, deepMind: true });
  assert.equal(await mind().settingsFor(settings, false), settings);
});

test('senza il modello, senza memoria o senza elenco risponde quello di ogni giorno', async () => {
  assert.equal(deepModelOf([{ id: DAILY }], 64 * GIB), null);
  assert.equal(await mind({ freeMemory: () => GIB }).settingsFor(settings, true), settings);
  assert.equal(await mind({ listModels: async () => { throw new Error('spento'); } }).settingsFor(settings, true), settings);
});

test('il modello di ogni giorno torna dopo la quiete, una volta sola e mai durante un turno', async () => {
  let back = 0;
  const deep = mind({ comeBack: async () => { back += 1; }, stayMs: 20 });
  const on = await deep.settingsFor(settings, true);
  const first = deep.hold(on);
  const second = deep.hold(on);
  first(); first();
  await wait(50);
  assert.equal(back, 0);
  second();
  await wait(50);
  assert.equal(back, 1);
  deep.hold(on)();
  deep.daily();
  await wait(50);
  assert.equal(back, 1);
});

test('se è già in memoria la sua stessa RAM non conta come mancante', async () => {
  let free = 20 * GIB;
  const deep = mind({ freeMemory: () => free });
  const done = deep.hold(await deep.settingsFor(settings, true));
  free = GIB;
  assert.equal((await deep.settingsFor(settings, true)).chatModel, DEEP);
  done(); deep.daily();
});

test('il più grande arriva solo a chi lo chiama; se la RAM non basta risponde quello profondo', async () => {
  const PEAK = Object.values(MODEL_CATALOG).find((entry) => entry.role === 'peak').id, listModels = async () => [{ id: DAILY }, { id: DEEP }, { id: PEAK }];
  let free = 20 * GIB;
  const own = mind({ listModels, freeMemory: () => free });
  assert.equal((await own.settingsFor(settings, true)).chatModel, DEEP, '«Zenit» resta «Zenit»');
  const on = await own.settingsFor(settings, true, true);
  assert.equal(on.chatModel, PEAK);
  const done = own.hold(on);
  free = 3 * GIB;
  assert.equal((await own.settingsFor(settings, true, true)).chatModel, PEAK, 'la RAM che occupa è sua');
  assert.equal((await own.settingsFor(settings, true)).chatModel, DEEP, 'andandosene lascia il posto');
  done(); own.daily();
  assert.equal(await own.settingsFor(settings, true, true), settings);
  free = 10 * GIB;
  assert.equal((await own.settingsFor(settings, true, true)).chatModel, DEEP);
  assert.equal((await mind().settingsFor(settings, true, true)).chatModel, DEEP, 'non installato');
  assert.equal(isUserSelectableModel(PEAK), false);
  assert.equal(automaticChatCandidates().some((entry) => (entry.id || entry) === PEAK), false);
});

test('il modello profondo non entra da solo nelle scelte automatiche né nell’elenco', () => {
  assert.equal(automaticChatCandidates().some((entry) => (entry.id || entry) === DEEP), false);
  assert.equal(isUserSelectableModel(DEEP), false);
  assert.deepEqual(loadOptions({ numCtx: 32768, model: DEEP }, true), { num_ctx: 32768 });
});