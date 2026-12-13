/**
 * @module tests/ollama-pull-resume
 * @description Download dei modelli: dopo un'interruzione di rete il server riprende da solo (Ollama conserva le
 * parti già scaricate), con attese crescenti; nessun nuovo tentativo dopo un annullamento o un errore definitivo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { OllamaProvider } = require('../src/ai/providers/ollama-provider');

const stream = (lines, { breakAfter = false } = {}) => new ReadableStream({
  start(controller) {
    for (const line of lines) controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
    if (breakAfter) controller.error(new TypeError('terminated'));
    else controller.close();
  }
});

function provider(responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(JSON.parse(init.body));
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return new Response(next, { status: 200 });
  };
  const instance = new OllamaProvider({}, { fetch });
  return { instance, calls };
}

test('un download interrotto riprende da solo e arriva in fondo', async () => {
  const { instance, calls } = provider([
    stream([{ status: 'pulling', total: 100, completed: 40 }], { breakAfter: true }),
    new TypeError('fetch failed'),
    stream([{ status: 'pulling', total: 100, completed: 100 }, { status: 'success' }])
  ]);
  const events = [];
  const waits = [];
  const result = await instance.pullModel('qwen3:8b', { onProgress: (event) => events.push(event), retryDelaysMs: [10, 20, 30], sleep: async (ms) => { waits.push(ms); } });
  assert.equal(result.status, 'success');
  assert.equal(calls.length, 3, 'stessa richiesta ripetuta: Ollama continua dalle parti già scaricate');
  assert.ok(calls.every((body) => body.model === 'qwen3:8b'));
  assert.deepEqual(waits, [10, 20]);
  assert.deepEqual(events.filter((event) => event.status === 'retrying').map((event) => [event.attempt, event.waitMs]), [[1, 10], [2, 20]]);
});

test('dopo l ultimo tentativo l errore arriva a chi ha chiesto il download', async () => {
  const { instance, calls } = provider([new TypeError('fetch failed'), new TypeError('fetch failed')]);
  await assert.rejects(instance.pullModel('qwen3:8b', { retryDelaysMs: [1], sleep: async () => {} }), (error) => error.retryable === true);
  assert.equal(calls.length, 2);
});

test('annullato o non valido: nessun nuovo tentativo', async () => {
  const controller = new AbortController();
  controller.abort();
  const cancelled = provider([new TypeError('fetch failed'), stream([{ status: 'success' }])]);
  await assert.rejects(cancelled.instance.pullModel('qwen3:8b', { signal: controller.signal, retryDelaysMs: [1, 1], sleep: async () => {} }));
  assert.ok(cancelled.calls.length <= 1);
  const missing = provider([new Response('{}', { status: 404 })]);
  missing.instance.fetch = async () => new Response('{}', { status: 404 });
  await assert.rejects(missing.instance.pullModel('inesistente:1b', { retryDelaysMs: [1, 1], sleep: async () => { throw new Error('non deve attendere'); } }), (error) => error.retryable !== true);
});
