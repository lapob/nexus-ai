const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { listLibraryModels, removeLibraryModel } = require('../src/ai/model-library');
const { createModelHousekeeper, recordModelUse, readLedger } = require('../src/ai/model-housekeeping');

const DAY = 86_400_000;
const digest = (seed) => `sha256:${seed.repeat(64).slice(0, 64)}`;
const blobFile = (seed) => `sha256-${seed.repeat(64).slice(0, 64)}`;

/** Libreria Ollama finta: manifest classici e v2, pesi condivisi, file nascosti come su Windows. */
function library(models) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-models-'));
  fs.mkdirSync(path.join(root, 'blobs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'metadata'), { recursive: true });
  for (const { kind = 'manifests', host = 'registry.ollama.ai', name, tag, layers } of models) {
    const file = path.join(root, kind, host, 'library', name, tag);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ config: { digest: digest('c'), size: 10 }, layers: layers.map(([seed, size]) => ({ digest: digest(seed), size })) }));
    for (const [seed, size] of [['c', 10], ...layers]) {
      fs.writeFileSync(path.join(root, 'blobs', blobFile(seed)), Buffer.alloc(size));
      fs.writeFileSync(path.join(root, 'metadata', `${blobFile(seed)}.json`), '{}');
    }
  }
  return root;
}

test('libreria: modelli nei due formati, pesi condivisi contati una volta sola', () => {
  const root = library([
    { name: 'gemma4', tag: '26b', layers: [['a', 1000]] },
    { kind: 'manifests-v2', host: 'ollama.com', name: 'gemma4', tag: '26b', layers: [['a', 1000]] },
    { name: 'qwen3', tag: '8b', layers: [['b', 500]] },
    { name: 'nexus-personal', tag: 'latest', layers: [['b', 500]] }
  ]);
  try {
    const models = Object.fromEntries(listLibraryModels(root).map((model) => [model.name, model]));
    assert.deepEqual(Object.keys(models).sort(), ['gemma4:26b', 'nexus-personal:latest', 'qwen3:8b']);
    assert.equal(models['gemma4:26b'].bytes, 1010);
    assert.equal(models['gemma4:26b'].freeableBytes, 1000, 'il config condiviso non si libera');
    assert.equal(models['qwen3:8b'].freeableBytes, 0, 'peso condiviso con un altro modello');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('libreria: la rimozione cancella manifest e soli pesi orfani; un manifest illeggibile blocca i pesi', () => {
  const root = library([
    { name: 'gemma4', tag: '26b', layers: [['a', 1000]] },
    { kind: 'manifests-v2', host: 'ollama.com', name: 'gemma4', tag: '26b', layers: [['a', 1000]] },
    { name: 'qwen3', tag: '8b', layers: [['b', 500]] },
    { name: 'nexus-personal', tag: 'latest', layers: [['b', 500]] },
    { name: 'qwen3', tag: '30b', layers: [['d', 3000]] }
  ]);
  try {
    // Manifest nascosto, come nelle librerie reali: deve contare comunque.
    if (process.platform === 'win32') require('node:child_process').spawnSync('attrib', ['+H', path.join(root, 'manifests', 'registry.ollama.ai', 'library', 'nexus-personal', 'latest')]);
    const shared = removeLibraryModel(root, 'qwen3:8b');
    assert.equal(shared.freedBytes, 0);
    assert.ok(fs.existsSync(path.join(root, 'blobs', blobFile('b'))), 'il peso resta: lo usa nexus-personal');
    const gemma = removeLibraryModel(root, 'gemma4:26b');
    assert.equal(gemma.freedBytes, 1000);
    assert.equal(fs.existsSync(path.join(root, 'blobs', blobFile('a'))), false);
    assert.equal(fs.existsSync(path.join(root, 'metadata', `${blobFile('a')}.json`)), false);
    assert.equal(fs.existsSync(path.join(root, 'manifests-v2', 'ollama.com')), false, 'cartelle vuote ripulite');
    assert.ok(fs.existsSync(path.join(root, 'manifests-v2')), 'la radice dei manifest resta per Ollama');
    assert.ok(fs.existsSync(path.join(root, 'blobs', blobFile('c'))), 'config ancora usato');
    const personal = path.join(root, 'manifests', 'registry.ollama.ai', 'library', 'nexus-personal', 'latest');
    fs.rmSync(personal);
    fs.writeFileSync(personal, 'non json');
    const blocked = removeLibraryModel(root, 'qwen3:30b');
    assert.deepEqual([blocked.removed, blocked.freedBytes, blocked.blobsKept], [true, 0, true]);
    assert.ok(fs.existsSync(path.join(root, 'blobs', blobFile('d'))), 'nel dubbio il peso resta');
    assert.deepEqual(removeLibraryModel(root, 'inesistente:1b'), { removed: false, freedBytes: 0 });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

function housekeeper({ inUse = ['gemma4:26b'], start = Date.UTC(2026, 11, 20) } = {}) {
  const active = library([
    { name: 'gemma4', tag: '26b', layers: [['a', 1000]] },
    { name: 'qwen3', tag: '14b', layers: [['e', 800]] }
  ]);
  const portable = library([
    { name: 'gemma4', tag: '26b', layers: [['a', 1000]] },
    { name: 'qwen3', tag: '14b', layers: [['e', 800]] },
    { name: 'qwen3', tag: '30b', layers: [['d', 3000]] }
  ]);
  const ledgerPath = path.join(active, 'state', 'model-usage.json');
  const clock = { now: start };
  const notices = [];
  let protectedModels = inUse;
  const keeper = createModelHousekeeper({
    libraries: [active, portable], ledgerPath, now: () => clock.now,
    modelsInUse: () => protectedModels, notify: (kind) => notices.push(kind)
  });
  return { keeper, active, portable, ledgerPath, clock, notices, setProtected: (value) => { protectedModels = value; },
    cleanup: () => { fs.rmSync(active, { recursive: true, force: true }); fs.rmSync(portable, { recursive: true, force: true }); } };
}

test('pulizia: 7 giorni senza uso → avviso, 24 ore dopo → eliminazione da tutte le copie', () => {
  const h = housekeeper();
  try {
    assert.deepEqual(h.keeper.sweep(), { warned: [], removed: [], freedBytes: 0 }, 'primo avvistamento: parte il conto, nessuna sorpresa');
    h.clock.now += 6 * DAY;
    assert.deepEqual(h.keeper.sweep().warned, []);
    h.clock.now += DAY;
    assert.deepEqual(h.keeper.sweep().warned.sort(), ['qwen3:14b', 'qwen3:30b']);
    assert.deepEqual(h.notices, ['models-expiring']);
    const listed = h.keeper.inventory().models;
    assert.equal(listed.find((model) => model.name === 'gemma4:26b').inUse, true);
    assert.equal(listed.find((model) => model.name === 'qwen3:14b').copies, 2);
    assert.equal(listed.find((model) => model.name === 'qwen3:14b').deleteAt, h.clock.now + DAY);
    // Usato durante l'attesa: l'avviso decade.
    h.keeper.noteUse('qwen3:14b');
    h.clock.now += DAY;
    const result = h.keeper.sweep();
    assert.deepEqual(result.removed, ['qwen3:30b']);
    assert.equal(result.freedBytes, 3000);
    assert.deepEqual(h.notices, ['models-expiring', 'models-removed']);
    assert.equal(listLibraryModels(h.portable).some((model) => model.name === 'qwen3:30b'), false);
    assert.equal(readLedger(h.ledgerPath).models['qwen3:14b'].warnedAt, 0);
    assert.ok(listLibraryModels(h.active).some((model) => model.name === 'gemma4:26b'), 'il modello in uso non si tocca mai');
  } finally { h.cleanup(); }
});

test('pulizia: Tieni esclude il modello; senza elenco dei protetti non si cancella nulla', () => {
  const h = housekeeper();
  try {
    h.keeper.sweep();
    assert.deepEqual(h.keeper.setKeep('qwen3:14b', true), { status: 'kept', model: 'qwen3:14b' });
    h.clock.now += 20 * DAY;
    h.keeper.sweep();
    h.clock.now += 2 * DAY;
    assert.deepEqual(h.keeper.sweep().removed, ['qwen3:30b']);
    assert.ok(h.keeper.inventory().models.find((model) => model.name === 'qwen3:14b').keep);
    h.setProtected(null);
    h.clock.now += 30 * DAY;
    assert.deepEqual(h.keeper.sweep(), { warned: [], removed: [], freedBytes: 0 });
    assert.throws(() => h.keeper.remove('qwen3:14b'), { code: 'MODELS_UNKNOWN' });
    h.setProtected(['gemma4:26b']);
    assert.throws(() => h.keeper.remove('gemma4:26b'), { code: 'MODEL_IN_USE' });
    assert.throws(() => h.keeper.remove('mai-visto:1b'), { code: 'MODEL_NOT_FOUND' });
    assert.equal(h.keeper.remove('qwen3:14b').freedBytes, 1600, 'due copie liberate');
  } finally { h.cleanup(); }
});

test('registro d’uso degli script: scrittura atomica, nomi canonici, mai errori', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-usage-'));
  try {
    const file = path.join(root, 'runtime', 'model-usage.json');
    recordModelUse(file, 'Qwen3:14B', 1234);
    assert.equal(readLedger(file).models['qwen3:14b'].lastUsedAt, 1234);
    recordModelUse(path.join(root, 'runtime', 'model-usage.json', 'non-una-cartella'), 'x', 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('stessa libreria vista da due percorsi (collegamento): una copia sola e nome leggibile', () => {
  const root = library([{ name: 'gemma4', tag: '26b-a4b-it-qat', layers: [['a', 1000]] }]);
  const alias = `${root}-alias`;
  fs.symlinkSync(root, alias, 'junction');
  try {
    const keeper = createModelHousekeeper({ libraries: [root, alias], ledgerPath: path.join(root, 'ledger.json'), modelsInUse: () => ['gemma4:26b-a4b-it-qat'] });
    const [model] = keeper.inventory().models;
    assert.equal(model.copies, 1);
    assert.equal(model.label, 'NexusNXS Apex');
  } finally { fs.rmSync(alias, { recursive: true, force: true }); fs.rmSync(root, { recursive: true, force: true }); }
});
