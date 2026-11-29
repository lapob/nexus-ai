/**
 * @module tests/web-stream-retry
 * @description La risposta sopravvive a un calo di rete e al motore in preparazione: politica dei tentativi e
 * ripresa dallo stesso cursore con lo stesso clientMessageId.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerHooks } = require('node:module');

// Vite risolve gli import relativi senza estensione; Node no. Solo dentro web/src si aggiunge .ts.
registerHooks({
  resolve(specifier, context, next) {
    if (/^\.\.?\//.test(specifier) && !/\.[a-z]+$/i.test(specifier) && String(context.parentURL || '').includes('/web/src/')) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  }
});

const load = (file) => import(pathToFileURL(path.join(__dirname, '..', 'web', 'src', file)).href);

// #region Politica

test('i cali di rete ritentano con pause crescenti e poi si arrendono', async () => {
  const { retryDelay, NETWORK_DELAYS_MS } = await load('stream-retry.ts');
  const delays = NETWORK_DELAYS_MS.map((_, index) => retryDelay('network', index, 0));
  assert.deepEqual(delays, [...NETWORK_DELAYS_MS]);
  for (let index = 1; index < delays.length; index += 1) assert.ok(delays[index] >= delays[index - 1]);
  assert.equal(retryDelay('network', NETWORK_DELAYS_MS.length, 0), null);
  const total = NETWORK_DELAYS_MS.reduce((sum, value) => sum + value, 0);
  assert.ok(total >= 60_000 && total <= 120_000, `finestra totale ${total} ms`);
});

test('con il motore in preparazione si aspetta a ritmo fisso fino al limite', async () => {
  const { retryDelay, WARMING_RETRY_MS, WARMING_LIMIT_MS } = await load('stream-retry.ts');
  assert.equal(retryDelay('warming', 0, 0), WARMING_RETRY_MS);
  assert.equal(retryDelay('warming', 9, WARMING_LIMIT_MS - WARMING_RETRY_MS), WARMING_RETRY_MS);
  assert.equal(retryDelay('warming', 0, WARMING_LIMIT_MS), null);
});

// #endregion

// #region Client con rete simulata

function ndjson(lines, { breakAfter = Infinity } = {}) {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index >= breakAfter) { controller.error(new TypeError('network error')); return; }
      if (index >= lines.length) { controller.close(); return; }
      controller.enqueue(encoder.encode(`${JSON.stringify(lines[index++])}\n`));
    }
  });
}

function installBrowser(responses) {
  const calls = [];
  const storage = new Map();
  const memory = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)), removeItem: (key) => storage.delete(key) };
  globalThis.window = { localStorage: memory, sessionStorage: memory, addEventListener() {}, removeEventListener() {} };
  globalThis.setTimeout = ((original) => (fn, _ms) => original(fn, 0))(globalThis.setTimeout);
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/bootstrap')) return new Response(JSON.stringify({ token: 't', expiresAt: Date.now() + 3_600_000 }), { status: 201 });
    calls.push(JSON.parse(init.body));
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return calls;
}

test('un calo di rete a metà risposta riprende dal cursore senza duplicare il testo', async () => {
  const realTimeout = globalThis.setTimeout;
  try {
    const calls = installBrowser([
      new Response(ndjson([{ type: 'token', token: 'Ciao ', cursor: 5 }], { breakAfter: 1 }), { status: 200 }),
      new TypeError('Failed to fetch'),
      new Response(ndjson([{ type: 'token', token: 'mondo', cursor: 10 }, { type: 'complete', message: 'Ciao mondo', sources: [] }]), { status: 200 })
    ]);
    const { streamMessage } = await load('api.ts');
    const events = [];
    await streamMessage({ text: 'saluta', history: [], mode: 'fast', clientMessageId: 'm-1', conversationPreferences: {}, signal: new AbortController().signal, onEvent: (event) => events.push(event) });
    assert.deepEqual(calls.map((body) => [body.clientMessageId, body.cursor]), [['m-1', 0], ['m-1', 5], ['m-1', 5]]);
    assert.equal(events.filter((event) => event.type === 'token').map((event) => event.token).join(''), 'Ciao mondo');
    assert.equal(events.at(-1).type, 'complete');
    assert.ok(events.some((event) => event.type === 'phase' && /ricollego|riprendo/i.test(event.label)));
  } finally { globalThis.setTimeout = realTimeout; }
});

test('con il motore in preparazione il messaggio aspetta e parte appena è pronto', async () => {
  const realTimeout = globalThis.setTimeout;
  try {
    const warming = () => new Response(JSON.stringify({ error: 'Il servizio AI si sta preparando.', status: 'not_ready' }), { status: 503 });
    const calls = installBrowser([warming(), warming(),
      new Response(ndjson([{ type: 'token', token: 'Pronto', cursor: 6 }, { type: 'complete', message: 'Pronto', sources: [] }]), { status: 200 })]);
    const { streamMessage } = await load('api.ts');
    const events = [];
    await streamMessage({ text: 'ciao', history: [], mode: 'fast', clientMessageId: 'm-2', conversationPreferences: {}, signal: new AbortController().signal, onEvent: (event) => events.push(event) });
    assert.equal(calls.length, 3);
    assert.ok(events.some((event) => event.type === 'phase' && /preparando/.test(event.label)));
    assert.equal(events.at(-1).type, 'complete');
  } finally { globalThis.setTimeout = realTimeout; }
});

test('un errore definitivo non viene ritentato', async () => {
  const realTimeout = globalThis.setTimeout;
  try {
    const calls = installBrowser([new Response(JSON.stringify({ error: 'Limite raggiunto.' }), { status: 429 })]);
    const { streamMessage } = await load('api.ts');
    await assert.rejects(streamMessage({ text: 'x', history: [], mode: 'fast', clientMessageId: 'm-3', conversationPreferences: {}, signal: new AbortController().signal, onEvent() {} }), /Limite raggiunto/);
    assert.equal(calls.length, 1);
  } finally { globalThis.setTimeout = realTimeout; }
});

// #endregion
