const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PREFERRED, meaningScale, preferredMeaningModel } = require('../src/ai/meaning-models');
const { PersonalMemoryStore } = require('../src/infrastructure/storage/personal-memory-store');
const { TalkArchive } = require('../src/infrastructure/storage/talk-archive');

const model = (id, embeddings = true) => ({ id, capabilities: { embeddings } });
/** Due direzioni con la somiglianza voluta. */
const tilted = (closeness, size = 512) => Array.from({ length: size }, (_, at) => (at === 0 ? closeness : at === 1 ? Math.sqrt(1 - closeness ** 2) : 0));

test('si usa il migliore installato, senza lasciare quello scelto per uno qualunque', () => {
  const qwen = model('qwen3-embedding:0.6b'), best = model(PREFERRED), chat = model('gemma4:26b-a4b-it-qat', false);
  assert.equal(preferredMeaningModel([chat, qwen, best], qwen.id), PREFERRED);
  assert.equal(preferredMeaningModel([chat, model('altro-embed'), qwen], qwen.id), qwen.id);
  assert.equal(preferredMeaningModel([chat, qwen], null), qwen.id);
  assert.equal(preferredMeaningModel([chat]), null);
});

test('la stessa somiglianza conta in modo diverso per ogni modello', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-meaning-'));
  const memory = new PersonalMemoryStore({ filePath: path.join(root, 'memory.sqlite3') }), talk = new TalkArchive({ filePath: path.join(root, 'talk.sqlite3') });
  t.after(() => { memory.close(); talk.close(); fs.rmSync(root, { recursive: true, force: true }); });
  memory.remember({ content: 'Il gatto si chiama Pixel', type: 'semantic' });
  const id = talk.add('Parliamo del gatto', 'Va bene');
  for (const [name, found] of [['qwen3-embedding:0.6b', true], [PREFERRED, false]]) {
    memory.setEmbedding(memory.list()[0].id, tilted(1), name);
    talk.setVector(id, tilted(1), name);
    assert.equal(memory.findRelevant('zzz', { queryVector: tilted(0.48), embeddingModel: name }).length > 0, found, name);
    assert.equal(talk.recall('zzz', { vector: tilted(0.6), model: name }).length > 0, found, name);
  }
  assert.equal(talk.recall('zzz', { vector: tilted(0.7), model: PREFERRED }).length, 1);
  assert.ok(meaningScale(PREFERRED).dimensions > meaningScale('').dimensions);
});

test('il significato si calcola sul processore, accanto al modello che risponde', async () => {
  const { OllamaProvider } = require('../src/ai/providers/ollama-provider');
  const provider = new OllamaProvider({ baseUrl: 'http://127.0.0.1:1', embeddingModel: 'harrier-embedding:0.6b' });
  let sent = null;
  provider.request = async (route, { body }) => { sent = { route, ...body }; return { json: async () => ({ embeddings: [[1, 0]] }) }; };
  await provider.embed('Dove andiamo in vacanza?');
  assert.equal(sent.route, '/api/embed');
  assert.equal(sent.options.num_gpu, 0, 'la scheda video resta al modello che risponde');
});
