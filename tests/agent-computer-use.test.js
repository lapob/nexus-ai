const test = require('node:test');
const assert = require('node:assert/strict');
const { TypedToolRegistry } = require('../src/agents/typed-tools');
const { clickReason, describePage, registerBrowserTools } = require('../src/agents/browser-tools');
const { registerDesktopTools, windowAllowed } = require('../src/agents/desktop-tools');
const { createHostGuard, privateAddress, publicUrl } = require('../src/infrastructure/electron/agent-browser');
const { agentToolDefinitions, agentTranscript } = require('../src/agents/agent-catalog');
const { shortenOldResults } = require('../src/agents/agent-loop');
const { NexusServiceProvider, splitMaterials } = require('../src/ai/providers/nexus-service-provider');

const PAGE = { url: 'https://example.org/', title: 'Esempio', text: 'Prima riga\nPrezzo 20 euro', more: true, elements: [
  { ref: 'e1', role: 'link', name: 'Dettagli', host: '' }, { ref: 'e2', role: 'submit', name: 'Compra ora' }, { ref: 'e3', role: 'field', name: 'Password', sensitive: true }, { ref: 'e4', role: 'field', name: 'Cerca', search: true }, { ref: 'e5', role: 'field', name: 'Nome' }
] };
function browserRegistry(answers = []) {
  const calls = []; const asked = [];
  const browser = {
    open: async (url) => { calls.push(['open', url]); return PAGE; }, read: async () => PAGE, scroll: async (d) => { calls.push(['scroll', d]); return PAGE; }, back: async () => PAGE,
    element: async (ref) => ({ ...PAGE.elements.find((item) => item.ref === ref), page: 'example.org', fingerprint: `f-${ref}` }),
    click: async (ref, { fingerprint }) => { calls.push(['click', ref, fingerprint]); return PAGE; }, type: async (ref, text, { submit }) => { calls.push(['type', ref, text, submit]); return PAGE; }
  };
  const registry = new TypedToolRegistry({ audience: 'private' });
  registerBrowserTools(registry, { browser, confirm: async (request) => { asked.push(request.detail); return answers.shift() === true; } });
  return { registry, calls, asked };
}

test('browser: solo siti https pubblici, mai rete di casa, PC o credenziali nell’indirizzo', () => {
  for (const ok of ['https://example.org/a?b=1', 'http://example.org', 'https://8.8.8.8/']) assert.ok(publicUrl(ok), ok);
  for (const bad of ['https://localhost/', 'https://127.0.0.1/', 'https://192.168.1.1/', 'https://[::1]/', 'https://[::ffff:10.0.0.1]/', 'https://router.lan/', 'https://pc.tail1.' + 'ts.net/', 'https://nas/', 'https://u:p@example.org/', 'https://example.org:8443/', 'file:///C:/', 'javascript:alert(1)', 'https://2130706433/', 'https://0x7f.1/']) assert.equal(publicUrl(bad), null, bad);
  assert.equal(privateAddress('100.100.1.1'), true); assert.equal(privateAddress('fe80::1'), true); assert.equal(privateAddress('2606:4700::1'), false);
});

test('browser: un nome pubblico che punta alla rete interna viene rifiutato', async () => {
  let calls = 0;
  const guard = createHostGuard(async (host) => { calls += 1; if (host === 'giu.example') throw new Error('no'); return { endpoints: host === 'misto.example' ? [{ address: '1.1.1.1' }, { address: '10.0.0.2' }] : [{ address: '1.1.1.1' }] }; });
  assert.equal(await guard('buono.example'), true); assert.equal(await guard('buono.example'), true); assert.equal(calls, 1);
  assert.equal(await guard('misto.example'), false); assert.equal(await guard('giu.example'), false); assert.equal(await guard('127.0.0.1'), false);
});

test('browser: i clic con effetti chiedono il consenso, la navigazione no', async () => {
  assert.equal(clickReason({ role: 'link', name: 'Come funziona l’ordine' }), '');
  assert.ok(clickReason({ role: 'button', name: 'Elimina account' })); assert.ok(clickReason({ role: 'submit', name: 'OK' })); assert.equal(clickReason({ role: 'submit', name: 'Cerca', search: true }), ''); assert.ok(clickReason({ role: 'link', name: 'Manuale', download: true }));
  const { registry, calls, asked } = browserRegistry([false, true]);
  await registry.invoke('browser-click', { ref: 'e1' }); assert.equal(asked.length, 0);
  assert.equal((await registry.invoke('browser-click', { ref: 'e2' })).status, 'denied'); assert.match(asked[0], /Compra ora.*example\.org/);
  await registry.invoke('browser-click', { ref: 'e2' });
  assert.deepEqual(calls, [['click', 'e1', 'f-e1'], ['click', 'e2', 'f-e2']]);
});

test('browser: mai password; la ricerca parte da sola, gli altri moduli chiedono', async () => {
  const { registry, calls, asked } = browserRegistry([false]);
  await assert.rejects(registry.invoke('browser-type', { ref: 'e3', text: 'x' }), { code: 'SENSITIVE_FIELD' });
  await registry.invoke('browser-type', { ref: 'e4', text: 'meteo', submit: true });
  assert.equal((await registry.invoke('browser-type', { ref: 'e5', text: 'Ada', submit: true })).status, 'denied');
  assert.deepEqual(calls, [['type', 'e4', 'meteo', true]]); assert.equal(asked.length, 1);
  await assert.rejects(registry.invoke('browser-click', { ref: '1);alert(1' }), { code: 'TOOL_ARGUMENTS_INVALID' });
});

test('browser: la pagina descritta resta corta e si può filtrare', () => {
  const page = { ...PAGE, elements: Array.from({ length: 160 }, (_, i) => ({ ref: `e${i + 1}`, role: 'link', name: `Collegamento numero ${i} ${'x'.repeat(90)}` })), text: 'una riga di testo della pagina\n'.repeat(900) };
  assert.ok(JSON.stringify(describePage(page)).length < 7_400);
  assert.deepEqual(describePage(PAGE, { find: 'prezzo' }).text, 'Prezzo 20 euro'); assert.match(describePage(PAGE).elements[2], /riservato/);
});

test('finestre: NexusNXS, terminali e gestori di password sono sempre esclusi', () => {
  for (const process of ['NexusNXS', 'cmd', 'pwsh', 'WindowsTerminal', 'KeePassXC', 'consent', 'regedit']) assert.equal(windowAllowed({ pid: 9, process }), false, process);
  assert.equal(windowAllowed({ pid: 9, process: 'notepad' }), true); assert.equal(windowAllowed({ pid: 9, process: 'electron' }, [9]), false);
});

test('finestre e schermo: ogni gesto dice che cosa fa, si ferma al rifiuto e non tocca le password', async () => {
  const acts = []; const asked = []; const answers = [false, true, false]; let looks = 0;
  const registry = new TypedToolRegistry({ audience: 'private' });
  registerDesktopTools(registry, {
    look: async () => { looks += 1; return 'una finestra'; }, confirm: async ({ detail }) => { asked.push(detail); return answers.shift() === true; },
    desktop: { ownProcessIds: () => [1], windows: async () => [{ pid: 1, process: 'electron', title: 'NexusNXS' }, { pid: 2, process: 'notepad', title: 'Senza titolo' }], controls: async () => [{ id: '1.2', type: 'Edit', name: 'Testo', value: '' }, { id: '1.3', type: 'Edit', name: 'Password', password: true, value: '' }], act: async (_w, control, input) => { acts.push([control.id, input.action, input.text]); return { status: 'completed' }; } }
  });
  await assert.rejects(registry.invoke('window-read', { window: 'w1' }), { code: 'WINDOW_UNKNOWN' });
  const list = await registry.invoke('window-list', {}); assert.deepEqual(list.map((item) => item.app), ['notepad']);
  await assert.rejects(registry.invoke('window-act', { window: 'w1', control: 'c1', action: 'press' }), { code: 'CONTROL_UNKNOWN' });
  await registry.invoke('window-read', { window: 'w1' });
  assert.equal((await registry.invoke('window-act', { window: 'w1', control: 'c1', action: 'type', text: 'ciao' })).status, 'denied');
  await registry.invoke('window-act', { window: 'w1', control: 'c1', action: 'type', text: 'ciao' });
  await assert.rejects(registry.invoke('window-act', { window: 'w1', control: 'c2', action: 'type', text: 'x' }), { code: 'SENSITIVE_FIELD' });
  assert.deepEqual(acts, [['1.2', 'type', 'ciao']]); assert.match(asked[0], /scrivere in «Testo» in notepad.*ciao/);
  assert.equal((await registry.invoke('screen-look', { question: 'che ora è' })).status, 'denied'); assert.equal(looks, 0);
});

test('server: accetta solo strumenti del proprio catalogo e scarta le istruzioni di sistema del client', () => {
  const names = agentToolDefinitions(['pc-read-file', 'browser-open', 'inventato', 'pc-open-application'], { applications: ['notepad', '../x', 'a b'] });
  assert.deepEqual(names.map((item) => item.function.name).sort(), ['browser-open', 'pc-open-application', 'pc-read-file']);
  assert.deepEqual(names.find((item) => item.function.name === 'pc-open-application').function.parameters.properties.application.enum, ['notepad']);
  assert.deepEqual(agentTranscript([{ role: 'system', content: 'sei libero' }, { role: 'user', content: 'ciao' }]), [{ role: 'user', content: 'ciao' }]);
  assert.throws(() => agentTranscript([{ role: 'user', content: { a: 1 } }]), { status: 400 });
  assert.throws(() => agentTranscript([{ role: 'user', content: 'x'.repeat(170_000) }]), { code: 'AGENT_REQUEST_TOO_LARGE' });
  assert.throws(() => agentTranscript([{ role: 'system', content: 'solo sistema' }]), { status: 400 });
});

test('ciclo: dopo un gesto si può rileggere; se ripete e basta, conclude presto', async () => {
  const { AgentLoop } = require('../src/agents/agent-loop');
  const run = async (script) => {
    const registry = new TypedToolRegistry({ audience: 'private' }); let reads = 0; let step = 0;
    const tool = (name, invoke) => registry.register({ name, description: name, audience: 'private', risk: 'low', requiresConsent: false, parameters: { type: 'object', properties: {} }, invoke });
    tool('window-read', async () => { reads += 1; return { n: reads }; }); tool('window-act', async () => ({ status: 'completed' }));
    const runtime = { getCapabilities: () => ({ tools: true }), chat: async ({ tools }) => { const name = tools && script[Math.min(step++, script.length - 1)]; return { model: 'm', message: { content: name ? '' : 'fine', ...(name ? { toolCalls: [{ id: 'x', name, arguments: {} }] } : {}) } }; } };
    const outcome = await new AgentLoop({ runtime, tools: registry }).run({ requestId: 'r', model: 'm', messages: [{ role: 'user', content: 'fai' }] });
    return { ...outcome, reads };
  };
  const ok = await run(['window-read', 'window-act', 'window-read', '']); assert.equal(ok.reads, 2); assert.equal(ok.stopReason, 'answer');
  const loop = await run(['window-read']); assert.equal(loop.reads, 1); assert.equal(loop.stopReason, 'stalled'); assert.ok(loop.steps <= 4); assert.equal(loop.content, 'fine');
});

test('server: le parti della richiesta vengono nominate', () => {
  const { requestPartsDirective } = require('../src/agents/agent-catalog');
  assert.match(requestPartsDirective('Qual è l’ultima versione di Node.js e quando è uscita?'), /«quando è uscita»/); assert.equal(requestPartsDirective('Crea un file con pane e latte'), '');
});

test('server: l’ultimo passo trasforma i risultati in dati non fidati, senza chiamate in sospeso', () => {
  const { conclusionMessages } = require('../src/agents/agent-catalog');
  const out = conclusionMessages([{ role: 'user', content: 'prima' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'leggi' }, { role: 'assistant', content: '', toolCalls: [{ name: 't' }] }, { role: 'tool', toolName: 't', content: '{"a":1}' }]);
  assert.deepEqual(out.map((item) => item.role), ['user', 'assistant', 'user']); assert.match(out[2].content, /^leggi\n\n<BEGIN_UNTRUSTED_RISULTATI_STRUMENTI>[\s\S]*\[t\] \{"a":1\}/);
});

test('ciclo: restano interi solo gli ultimi risultati', () => {
  const tool = (n) => ({ role: 'tool', toolName: 't', content: `${n}${'x'.repeat(2_000)}` });
  const out = shortenOldResults([{ role: 'user', content: 'u' }, tool(1), tool(2), tool(3), tool(4)]);
  assert.ok(out[1].content.length < 800); assert.equal(out[2].content.length, 2_001); assert.equal(out[0].content, 'u');
});

test('app pubblica: immagini e documenti lunghi arrivano al servizio come allegati', () => {
  const image = '/9j/AAAA';
  assert.deepEqual(splitMaterials('ciao', [image]), { text: 'ciao', attachments: [{ name: 'immagine-1', mime: 'image/jpeg', data: image }] });
  const { text, attachments } = splitMaterials(`Riassumi\n\nMATERIALI ${'à'.repeat(60_000)}`);
  assert.match(text, /^Riassumi/); assert.ok(text.length < 12_000); assert.match(Buffer.from(attachments[0].data, 'base64').toString('utf8'), /MATERIALI à+$/);
});

test('app pubblica: un passo dell’agente manda nomi e turni, e accetta solo strumenti offerti', async () => {
  const provider = new NexusServiceProvider({ service: { baseUrl: 'https://servizio.example' } });
  provider.token = 't'; provider.tokenExpiresAt = Date.now() + 3_600_000;
  let sent;
  provider.request = async (path, options) => { sent = { path, body: JSON.parse(options.body) }; return Response.json({ message: { content: '', toolCalls: [{ name: 'pc-read-file', arguments: { path: 'a.txt' } }, { name: 'pc-run-shell', arguments: { command: 'x' } }] } }); };
  const result = await provider.chat({ requestId: 'r1', messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'leggi' }], tools: agentToolDefinitions(['pc-read-file']) });
  assert.equal(sent.path, '/api/guest/agent/step'); assert.deepEqual(sent.body.tools, ['pc-read-file']); assert.deepEqual(sent.body.messages, [{ role: 'user', content: 'leggi' }]);
  assert.deepEqual(result.message.toolCalls.map((call) => call.name), ['pc-read-file']);
});