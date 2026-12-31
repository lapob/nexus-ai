const test = require('node:test');
const assert = require('node:assert/strict');
const { NexusServiceProvider, publicActivityText, publicServiceUrl } = require('../src/ai/providers/nexus-service-provider');

test('il client pubblico accetta soltanto origini HTTPS pulite', () => {
  assert.equal(publicServiceUrl('https://ai.example.com/'), 'https://ai.example.com');
  assert.throws(() => publicServiceUrl('http://ai.example.com'), /HTTPS/);
  assert.throws(() => publicServiceUrl('https://user:pass@ai.example.com'), /HTTPS/);
  assert.equal(publicServiceUrl(''), '');
});

test('il provider pubblico non offre download o creazione di modelli', async () => {
  const provider = new NexusServiceProvider({ service: { baseUrl: '' } });
  assert.equal(provider.getCapabilities().remoteInference, true);
  assert.equal(provider.getCapabilities().modelManagement, false);
  assert.equal(provider.getCapabilities().voiceTranscription, true);
  await assert.rejects(provider.pullModel('model'), /gestiti dal servizio/);
  await assert.rejects(provider.createModel({}), /sviluppatore/);
});

test('il client desktop pubblico trascrive il WAV tramite il servizio NexusNXS', async (t) => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/api/guest/bootstrap')) return new Response(JSON.stringify({ token: 'voice-token', expiresAt: Date.now() + 86_400_000 }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ text: 'Ciao Nexus', language: 'it' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com' } });
  const wav = Buffer.alloc(48); wav.write('RIFF', 0, 'ascii'); wav.write('WAVE', 8, 'ascii');

  const result = await provider.transcribeAudio(wav, { language: 'it' });

  assert.equal(result.text, 'Ciao Nexus');
  assert.equal(result.backend, 'nexus-service');
  assert.equal(result.local, false);
  assert.equal(calls.at(-1).url, 'https://ai.example.com/api/guest/voice/transcribe');
  assert.equal(calls.at(-1).options.headers.Authorization, 'Bearer voice-token');
  assert.equal(calls.at(-1).options.headers['Content-Type'], 'audio/wav');
  assert.ok(Buffer.isBuffer(calls.at(-1).options.body));
});

test('la voce del servizio arriva a blocchi in ordine e si accetta solo se finisce', async (t) => {
  const originalFetch = global.fetch, calls = [];
  const frame = (value) => JSON.stringify(value) + '\n';
  let lines = [frame({ type: 'audio', index: 0, audio: Buffer.from('uno').toString('base64') }) + '{"type":"aud', 'io","index":1,"audio":"' + Buffer.from('due').toString('base64') + '"}\n' + frame({ type: 'done', segments: 2 })];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/api/guest/bootstrap')) return new Response(JSON.stringify({ token: 'voice-token', expiresAt: Date.now() + 86_400_000 }), { status: 201 });
    return new Response(new ReadableStream({ start(controller) { for (const line of lines) controller.enqueue(new TextEncoder().encode(line)); controller.close(); } }), { status: 200 });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com' } });
  const heard = [], onChunk = (chunk) => heard.push(chunk.audio.toString());
  assert.deepEqual(await provider.synthesizeSpeech({ text: 'Ciao', onChunk }), { backend: 'nexus-service', streamed: true, segments: 2 });
  assert.deepEqual(heard, ['uno', 'due']);
  assert.equal(calls.at(-1).options.headers.Accept, 'application/x-ndjson');
  assert.deepEqual(JSON.parse(calls.at(-1).options.body), { text: 'Ciao', language: 'it', gender: 'male', delivery: 'warm' });
  lines = [frame({ type: 'audio', index: 0, audio: '' })];
  await assert.rejects(provider.synthesizeSpeech({ text: 'Ciao', onChunk }), /Voce NexusNXS non disponibile/);
});

test('il servizio vocale pubblico rifiuta payload che non sono WAV', async () => {
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com' } });
  await assert.rejects(provider.transcribeAudio(Buffer.alloc(48)), /Registrazione vocale non valida/);
});

test('il provider pubblico inoltra la chat e ricompone lo stream NexusNXS', async (t) => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/api/guest/bootstrap')) return new Response(JSON.stringify({ token: 'guest-token', expiresAt: Date.now() + 86_400_000 }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    return new Response(`${JSON.stringify({ type: 'phase', activity: { text: '  In attesa   · posizione 1  ' } })}\n${JSON.stringify({ type: 'phase', activity: { text: 'In attesa · posizione 1' } })}\n${JSON.stringify({ type: 'token', token: 'Ciao ' })}\n${JSON.stringify({ type: 'complete', message: 'Ciao mondo' })}\n`, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com' } });
  const tokens = [];
  const activities = [];
  await provider.setModel('nexus-balanced');
  const result = await provider.streamChat({ requestId: 'turn-1', model: 'nexus-balanced', mode: 'quick', messages: [{ role: 'user', content: 'Ciao' }] }, {
    onToken: (token) => tokens.push(token),
    onActivity: (activity) => activities.push(activity.text)
  });
  assert.equal(result.message.content, 'Ciao mondo');
  assert.deepEqual(tokens, ['Ciao ']);
  assert.deepEqual(activities, ['In attesa · posizione 1']);
  const sent = JSON.parse(calls.at(-1).options.body);
  assert.equal(sent.text, 'Ciao');
  assert.equal(sent.model, 'nexus-balanced');
  assert.match(sent.clientMessageId, /^[a-f0-9]{40}$/);
  assert.equal(calls.at(-1).options.headers.Authorization, 'Bearer guest-token');
});

test('la chat non-stream aggrega lo stream e tollera heartbeat durante risposte lunghe', async (t) => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).endsWith('/api/guest/bootstrap')) {
      return new Response(JSON.stringify({ token: 'guest-token', expiresAt: Date.now() + 86_400_000 }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    const frames = [
      { type: 'heartbeat' },
      { type: 'phase', activity: { text: 'Ragiono sulla richiesta' } },
      { type: 'heartbeat' },
      { type: 'token', token: 'Risposta ' },
      { type: 'heartbeat' },
      { type: 'complete', message: 'Risposta completa' }
    ];
    return new Response(`${frames.map((frame) => JSON.stringify(frame)).join('\n')}\n`, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com' } });

  const result = await provider.chat({ requestId: 'long-non-stream', messages: [{ role: 'user', content: 'Analizza in profondità' }] });

  assert.equal(result.message.content, 'Risposta completa');
  assert.equal(result.requestId, 'long-non-stream');
  assert.equal(calls.at(-1).url, 'https://ai.example.com/api/guest/messages/stream');
  assert.equal(calls.some((call) => call.url.endsWith('/api/guest/messages')), false);
});

test('le attività pubbliche sono brevi e prive di caratteri di controllo', () => {
  assert.equal(publicActivityText({ activity: { text: `  Analizzo\u0000   la richiesta ${'x'.repeat(200)}` } }).length, 160);
  assert.equal(publicActivityText({ activity: { text: '  Analizzo\nla richiesta  ' } }), 'Analizzo la richiesta');
  assert.equal(publicActivityText({ activity: { text: '' } }), '');
});

test('il provider passa automaticamente a un endpoint HTTPS di riserva per i controlli sicuri', async (t) => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (String(url).startsWith('https://primary.example.com')) throw new TypeError('offline');
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://primary.example.com', fallbackUrls: ['https://backup.example.com'] } });
  const health = await provider.health();
  assert.equal(health.ok, true);
  assert.equal(provider.activeBaseUrl, 'https://backup.example.com');
  assert.deepEqual(calls.map((call) => call.url), ['https://primary.example.com/readyz', 'https://backup.example.com/readyz']);
  assert.equal(Object.hasOwn(calls.at(-1).options, 'health'), false);
});

test('AI spenta sul server: il desktop lo dice e non sospende un servizio sano', async (t) => {
  const originalFetch = global.fetch;
  let status = 'paused';
  global.fetch = async () => (status === 'ready' ? Response.json({ status }) : Response.json({ status }, { status: 503 }));
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://owner.example.com' } });
  for (let turn = 0; turn < 12; turn += 1) assert.equal((await provider.health()).status, 'paused');
  status = 'warming';
  assert.equal((await provider.health()).status, 'warming');
  status = 'ready';
  assert.equal((await provider.health()).ok, true, 'appena accesa risponde subito');
  status = 'not_ready';
  assert.equal((await provider.health()).status, 'offline');
});

for (const legacyReadyStatus of [401, 404]) {
  test(`health usa liveness per gateway legacy con readiness HTTP ${legacyReadyStatus}`, async (t) => {
    const originalFetch = global.fetch;
    const calls = [];
    global.fetch = async (url) => {
      calls.push(String(url));
      return String(url).endsWith('/readyz')
        ? new Response('', { status: legacyReadyStatus })
        : new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    };
    t.after(() => { global.fetch = originalFetch; });
    const provider = new NexusServiceProvider({ service: { baseUrl: 'https://legacy.example.com' } });
    assert.equal((await provider.health()).ok, true);
    assert.deepEqual(calls, ['https://legacy.example.com/readyz', 'https://legacy.example.com/healthz']);
  });
}

test('health non maschera errori readiness diversi da 401 e 404', async (t) => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    return new Response('', { status: 403 });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://blocked.example.com' } });
  assert.equal((await provider.health()).ok, false);
  assert.deepEqual(calls, ['https://blocked.example.com/readyz']);
});

test('segmenti e continuazioni producono chiavi idempotenti distinte', () => {
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com' } });
  const messages = [{ role: 'user', content: 'Continua' }];
  const initial = provider.payload({ requestId: 'turn-123', messages });
  const continuation = provider.payload({ requestId: 'turn-123-continuation-1', messages });
  assert.notEqual(initial.clientMessageId, continuation.clientMessageId);
  assert.match(initial.clientMessageId, /^[a-f0-9]{40}$/);
  assert.match(continuation.clientMessageId, /^[a-f0-9]{40}$/);
});

test('il client invia soltanto contributi esplicitamente approvati alla coda di revisione', () => {
  const source = require('node:fs').readFileSync(require.resolve('../src/ai/providers/nexus-service-provider'), 'utf8');
  assert.match(source, /consent:\s*true/);
  assert.match(source, /\/api\/guest\/feedback/);
  assert.match(source, /Authorization:\s*`Bearer \$\{token\}`/);
});

test('shutdown interrompe i controlli HTTPS ancora attivi', async (t) => {
  const originalFetch = global.fetch;
  global.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
  });
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com', timeoutMs: 10_000 } });
  const pending = provider.listModels();
  await new Promise((resolve) => setImmediate(resolve));

  await provider.shutdown();
  await assert.rejects(pending);
  assert.equal(provider.token, '');
});

test('bootstrap e preload remoto sono singleflight anche con più richieste contemporanee', async (t) => {
  const originalFetch = global.fetch;
  let bootstrapCalls = 0;
  let releaseBootstrap;
  const bootstrapReady = new Promise((resolve) => { releaseBootstrap = resolve; });
  global.fetch = async (url) => {
    assert.match(String(url), /\/api\/guest\/bootstrap$/);
    bootstrapCalls += 1;
    await bootstrapReady;
    return new Response(JSON.stringify({ token: 'single-token', expiresAt: Date.now() + 86_400_000 }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com' } });
  const pending = Array.from({ length: 7 }, () => provider.ensureToken());
  const preload = provider.preloadModel();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(bootstrapCalls, 1);
  releaseBootstrap();
  assert.deepEqual(await Promise.all(pending), Array(7).fill('single-token'));
  assert.deepEqual(await preload, { status: 'ready', remote: true, warmed: true, endpoint: 'https://ai.example.com' });
});

test('lo stream cambia endpoint soltanto prima del primo token', async (t) => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    const target = String(url); calls.push(target);
    if (target.endsWith('/api/guest/bootstrap')) {
      return new Response(JSON.stringify({ token: 'guest-token', expiresAt: Date.now() + 86_400_000 }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    if (target.startsWith('https://primary.example.com')) {
      return new Response(new ReadableStream({ start(controller) { controller.error(new TypeError('transport reset')); } }), { status: 200 });
    }
    return new Response(`${JSON.stringify({ type: 'token', token: 'Riserva' })}\n${JSON.stringify({ type: 'complete', message: 'Riserva' })}\n`, { status: 200 });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://primary.example.com', fallbackUrls: ['https://backup.example.com'] } });
  const tokens = [];
  const result = await provider.streamChat({ requestId: 'pre-token', messages: [{ role: 'user', content: 'Ciao' }] }, { onToken: (token) => tokens.push(token) });
  assert.equal(result.message.content, 'Riserva');
  assert.deepEqual(tokens, ['Riserva']);
  assert.ok(calls.some((url) => url === 'https://backup.example.com/api/guest/messages/stream'));
});

test('lo stream non cambia endpoint dopo avere consegnato il primo token', async (t) => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    const target = String(url); calls.push(target);
    if (target.endsWith('/api/guest/bootstrap')) {
      return new Response(JSON.stringify({ token: 'guest-token', expiresAt: Date.now() + 86_400_000 }), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(`${JSON.stringify({ type: 'token', token: 'Già visibile' })}\n{frame-non-valido}\n`, { status: 200 });
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://primary.example.com', fallbackUrls: ['https://backup.example.com'] } });
  const tokens = [];
  await assert.rejects(
    provider.streamChat({ requestId: 'post-token', messages: [{ role: 'user', content: 'Ciao' }] }, { onToken: (token) => tokens.push(token) })
  );
  assert.deepEqual(tokens, ['Già visibile']);
  assert.equal(calls.some((url) => url === 'https://backup.example.com/api/guest/messages/stream'), false);
});

test('l’app desktop crea immagini dal servizio e legge dal vivo pensiero e ricerca', async (t) => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ path: new URL(String(url)).pathname, options });
    if (String(url).endsWith('/api/guest/bootstrap')) return new Response(JSON.stringify({ token: 'k', expiresAt: Date.now() + 86_400_000 }), { status: 201 });
    if (String(url).endsWith('/api/capabilities')) return new Response(JSON.stringify({ capabilities: [{ id: 'image-generation', state: 'available', mode: 'edit' }] }));
    if (String(url).endsWith('/images/generate')) return new Response(Buffer.from('png'), { headers: { 'Content-Type': 'image/png', 'X-Nexus-Image-Prompt': encodeURIComponent('a red cat') } });
    return new Response([{ type: 'research', stage: 'search', queries: ['x'] }, { type: 'thought', text: '2 + 2 = 4\n' }, { type: 'token', token: 'Quattro' }, { type: 'complete', message: 'Quattro' }].map((event) => JSON.stringify(event)).join('\n') + '\n');
  };
  t.after(() => { global.fetch = originalFetch; });
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://ai.example.com' } });
  assert.deepEqual(await provider.imageCapability(), { available: true, edit: true });
  const made = await provider.createImage({ prompt: 'un gatto rosso', size: '1024x1024', mode: 'edit', base: 'gatto', image: new Uint8Array([1, 2, 3]) });
  assert.deepEqual([Buffer.from(made.bytes).toString(), made.mime, made.prompt], ['png', 'image/png', 'a red cat']);
  assert.equal(JSON.parse(calls.at(-1).options.body).image, 'AQID');
  const seen = [];
  await provider.streamChat({ requestId: 't', canDraw: true, messages: [{ role: 'user', content: 'Quanto fa 2 + 2?' }] }, { onThinking: (text) => seen.push(text), onResearch: (event) => seen.push(event.stage) });
  assert.deepEqual(seen, ['search', '2 + 2 = 4\n']);
  assert.equal(JSON.parse(calls.at(-1).options.body).canDraw, true);
});