const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { RemoteSessionGateway } = require('../src/remote/remote-session-gateway');
const { describe, interpretOrder, questionAbout } = require('../src/remote/assistant-orders');
const { checkedOrders, speakable } = require('../src/remote/assistant-desk');
const { createAssistantDays } = require('../src/remote/assistant-days');
const { companionDirective, companionMemories, companionMoment } = require('../src/application/companion');
const { MemoryConsolidator } = require('../src/application/memory-consolidation');
const { normalizePresenceAction } = require('../src/remote/desktop-presence-contract');
const { pageUrl } = require('../src/remote/desktop-pages');
const { orderMessages, orderSchema } = require('../src/application/spoken-orders');

const applications = [['nexusnxs', 'NexusNXS'], ['claude', 'Claude'], ['brave', 'Brave'], ['spotify', 'Spotify'], ['vscode', 'Visual Studio Code'], ['notepad', 'Blocco note'], ['app:steam', 'Steam']].map(([id, label]) => ({ id, label }));
const world = { applications, sound: { available: true, volume: 40, muted: false, playing: { title: 'Aria', artist: 'Bach', active: true } } };
const does = (text, extra = {}) => interpretOrder(text, { ...world, ...extra })?.commands ?? null;

test('Nexus: gli ordini detti in italiano diventano i comandi giusti', () => {
  const open = (id, label) => ({ do: 'open', id, label });
  assert.deepEqual(does('Nexus, apri Brave.'), [open('brave', 'Brave')]);
  assert.deepEqual(does('Mi puoi aprire Breiv per favore?'), [open('brave', 'Brave')]);
  assert.deepEqual(does('apri spotifai'), [open('spotify', 'Spotify')]);
  assert.deepEqual(does('Apri Brave e Spotify, poi metti il volume al 30%'), [open('brave', 'Brave'), open('spotify', 'Spotify'), { do: 'media', op: 'volume', value: 30 }]);
  assert.deepEqual(does('Chiudi Steam e apri VS Code'), [{ do: 'close', id: 'app:steam', label: 'Steam' }, open('vscode', 'Visual Studio Code')]);
  assert.deepEqual(does('Avvia il blocco note'), [open('notepad', 'Blocco note')]);
  for (const [text, value] of [['alza il volume', 50], ['abbassa un po’ il volume', 35], ['alza il volume di 20', 60], ['volume a metà', 50], ['volume al massimo', 100], ['metti il volume al cinquanta', 50]]) assert.deepEqual(does(text), [{ do: 'media', op: 'volume', value }], text);
  assert.deepEqual(does('Muto'), [{ do: 'media', op: 'mute', value: true }]);
  assert.deepEqual(does('Metti in pausa la musica'), [{ do: 'media', op: 'toggle' }]);
  assert.deepEqual(does('metti in pausa', { sound: { volume: 40, playing: { active: false } } }), []);
  assert.deepEqual(does('Prossima canzone'), [{ do: 'media', op: 'next' }]);
  assert.deepEqual(does('Spegni il PC'), [{ do: 'power', action: 'shutdown' }]);
  assert.deepEqual(does('Spegni il picci'), [{ do: 'power', action: 'shutdown' }]);
  assert.deepEqual(does('Riavvia il computer'), [{ do: 'power', action: 'restart' }]);
  assert.deepEqual(does('Accendi l’AI'), [{ do: 'service', action: 'ai-start' }]);
  assert.equal(interpretOrder('Apri Brave e chiudi Steam', world).say, 'Apro Brave. Chiudo Steam.');
});

test('Nexus: pagine, ricerche e strade restano come sono state dette', () => {
  const page = (site, query, label) => [{ do: 'page', site, query, label }];
  assert.deepEqual(does('Apri YouTube'), page('youtube', '', 'YouTube'));
  assert.deepEqual(does('Nexus, mettimi un video di cucina su YouTube per favore'), page('youtube', 'cucina', 'YouTube'));
  assert.deepEqual(does('Cerca su Wikipedia Caffè e tè'), page('wikipedia', 'Caffè e tè', 'Wikipedia'));
  assert.deepEqual(does('Cerca voli per Lisbona su internet'), page('google', 'voli per Lisbona', 'Google'));
  assert.deepEqual(does('apri amazon', { applications: [{ id: 'app:amazon', label: 'Amazon' }] }), [{ do: 'open', id: 'app:amazon', label: 'Amazon' }], 'il programma installato viene prima del sito');
  assert.deepEqual(does('Come arrivo a Piazza Navona?'), [{ do: 'route', place: 'Piazza Navona' }]);
  assert.deepEqual(does('Accendi la torcia'), [{ do: 'torch', on: true }]);
  for (const text of ['Cerca il file delle tasse', 'Come vado bene a scuola?', 'Raccontami di Netflix', 'cerca su Gmail la fattura']) assert.equal(does(text), null, text);
  // L'indirizzo lo compone il PC: dal telefono non può arrivarne uno.
  assert.equal(pageUrl('google', 'a&b=c d'), 'https://www.google.com/search?q=a%26b%3Dc%20d');
  assert.equal(pageUrl('https://male.it', ''), '');
  assert.deepEqual(normalizePresenceAction({ action: 'open-page', site: 'youtube', query: ' gatti\n ' }), { version: 1, action: 'open-page', site: 'youtube', query: 'gatti' });
  for (const bad of [{ action: 'open-page' }, { action: 'open-page', site: 'file:///c:/' }, { action: 'open-page', site: 'constructor' }, { action: 'open-page', site: 'gmail', query: 'x' }, { action: 'open-claude', site: 'google' }]) assert.throws(() => normalizePresenceAction(bad));
});

test('Nexus: un programma, un’uscita, una finestra o lo spegnimento a tempo', () => {
  const sound = { ...world.sound, programs: [{ id: 'p1', name: 'Spotify', volume: 60 }, { id: 'p2', name: 'Discord', volume: 80 }], outputs: [{ id: 'o1', name: 'Cuffie (G733)' }, { id: 'o2', name: 'Altoparlanti (Realtek)' }] };
  const now = new Date(2026, 11, 27, 18, 10).getTime(), first = (text) => does(text, { sound, now })?.[0] ?? null;
  assert.deepEqual(first('Abbassa Spotify al 20'), { do: 'media', op: 'program', value: { id: 'p1', volume: 20 }, label: 'Spotify' });
  assert.deepEqual(first('Alza il volume di Spotify'), { do: 'media', op: 'program', value: { id: 'p1', volume: 80 }, label: 'Spotify' });
  assert.deepEqual(first('Muta Discord'), { do: 'media', op: 'program', value: { id: 'p2', muted: true }, label: 'Discord' });
  assert.deepEqual(first('Alza il volume di 20'), { do: 'media', op: 'volume', value: 60 });
  assert.deepEqual(first('Passa alle cuffie'), { do: 'media', op: 'output', value: 'o1', label: 'Cuffie' });
  assert.deepEqual(first('Sposta Brave sull’altro monitor'), { do: 'move', id: 'brave', label: 'Brave' });
  for (const words of ['Riduci Brave a icona', 'Minimizza Brave']) assert.deepEqual(first(words), { do: 'tuck', id: 'brave', label: 'Brave' });
  for (const words of ['Riduci tutto', 'Riduci tutte le finestre', 'Mostrami il desktop', 'Libera la scrivania', 'Minimizza tutte le finestre']) assert.deepEqual(first(words), { do: 'sweep' }, words);
  for (const words of ['Riporta su le finestre', 'Rimetti le finestre al loro posto', 'Ridammi le finestre']) assert.deepEqual(first(words), { do: 'unsweep' }, words);
  assert.equal(does('Riporta su le finestre', { swept: false })?.[0], undefined);
  assert.deepEqual(first('Affianca Brave e Steam'), { do: 'pair', id: 'brave', label: 'Brave', besideId: 'app:steam', beside: 'Steam' });
  assert.deepEqual(first('Spegni il PC tra mezz’ora'), { do: 'power', action: 'shutdown', minutes: 30 });
  assert.deepEqual(first('Spegni il PC alle 23'), { do: 'power', action: 'shutdown', minutes: 290 });
  assert.equal(first('Spegni il PC tra due minuti'), null);
  assert.deepEqual(first('Annulla lo spegnimento'), { do: 'keep-on' });
  assert.deepEqual(first('Canzone successiva'), { do: 'media', op: 'next' });
  assert.equal(describe(questionAbout('Che ore sono?'), { now }), 'Sono le 18 e 10.');
  assert.equal(describe(questionAbout('Che giorno è oggi?'), { now }), 'Oggi è domenica 27 dicembre.');
  assert.deepEqual(checkedOrders({ orders: [{ do: 'search', site: 'gmail', query: 'gatti' }, { do: 'program', program: 'Spotify', value: 10 }] }, applications, sound), [{ do: 'page', site: 'google', query: 'gatti', label: 'Google' }, { do: 'media', op: 'program', value: { id: 'p1', volume: 10 }, label: 'Spotify' }]);
});

test('Nexus: «dove eravamo?» riapre ciò che manca, e «chiudi tutto» prima dice che cosa', () => {
  const open = applications.map((entry) => ({ ...entry, open: entry.id === 'vscode' || entry.id === 'app:steam', canClose: entry.id !== 'app:steam' }));
  const asked = (text, before = ['vscode', 'brave', 'spotify', 'disinstallato']) => interpretOrder(text, { ...world, applications: open, before });
  for (const text of ['Dove eravamo?', 'Nexus, dov’eravamo rimasti?', 'Riprendi da dove eravamo', 'Riapri tutto come prima', 'Ripristina la sessione']) {
    assert.deepEqual(asked(text), { commands: [{ do: 'open', id: 'brave', label: 'Brave', back: true }, { do: 'open', id: 'spotify', label: 'Spotify', back: true }], say: 'Riprendiamo. Riapro Brave e Spotify.' }, text);
  }
  assert.deepEqual(asked('dove eravamo', []), { commands: [], say: 'Non ho un’ultima volta da riprendere.' });
  assert.deepEqual(asked('dove eravamo', ['vscode']).commands, []);
  assert.equal(asked('dove eravamo ieri sera a cena?'), null);
  assert.deepEqual(asked('metti in pausa la musica').commands, [{ do: 'media', op: 'toggle' }]);
  assert.deepEqual(asked('chiudi tutto'), { commands: [], say: 'Chiudo Visual Studio Code?', asks: [{ do: 'close', id: 'vscode', label: 'Visual Studio Code' }] });
  assert.deepEqual(asked('Copia sul PC: Comprare il Latte').commands, [{ do: 'copy', text: 'Comprare il Latte' }]);
  assert.deepEqual(asked('fai il backup').commands, [{ do: 'backup' }]);
  assert.deepEqual(asked('accendi la ricerca').commands, [{ do: 'service', action: 'search-start' }]);
  assert.equal(normalizePresenceAction({ action: 'open-application', applicationId: 'brave', restore: true }).restore, true);
  for (const bad of [{ action: 'close-application', applicationId: 'brave', restore: true }, { action: 'open-application', applicationId: 'brave', restore: '--flag' }]) assert.throws(() => normalizePresenceAction(bad), { code: 'PRESENCE_RESTORE_INVALID' });
});

test('Nexus: domande, discorsi e ordini a metà non toccano il PC', () => {
  for (const text of ['Come si apre un file zip?', 'Raccontami una storia', 'apri il cancello', 'apri Brave e balla', 'spegni il pc e apri Brave', 'spegni la luce', 'Scrivi una poesia sul volume del mare', 'alza il volume di Spotify', 'Perché il mio pc si spegne?', '', 'apri'])
    assert.equal(does(text), null, text);
  assert.equal(interpretOrder(`apri brave ${'molto '.repeat(40)}`, world), null);
});

test('Nexus: lo stato del PC si dice con i valori veri', () => {
  const telemetry = { cpu: { percent: 12 }, memory: { percent: 48 }, uptimeSeconds: 7_500, energy: { watts: 211.6 }, activity: { gpuPercent: 3, cpuTemperatureC: 51, gpuTemperatureC: 44 } };
  assert.equal(describe(questionAbout('Come sta il PC?'), { telemetry }), 'Processore al 12 per cento, scheda grafica al 3 per cento, memoria al 48 per cento.');
  assert.equal(describe(questionAbout('Che temperatura ha la GPU?'), { telemetry }), 'Processore 51 gradi, scheda grafica 44 gradi.');
  assert.equal(describe(questionAbout('Quanto consuma il pc?'), { telemetry }), 'Il PC consuma 212 watt.');
  assert.equal(describe(questionAbout('Da quanto è acceso il pc?'), { telemetry }), 'Il PC è acceso da 2 ore e 5 minuti.');
  assert.equal(describe(questionAbout('Cosa sta suonando?'), { sound: world.sound }), 'Aria, di Bach.');
  assert.equal(describe(questionAbout('Quali programmi sono aperti?'), { presence: { available: true, fullApp: 'open', applications: [{ label: 'Brave', state: 'open' }, { label: 'Steam', state: 'open', background: true }] } }), 'Sono aperti NexusNXS e Brave.');
  const drives = [{ name: 'C:', freeBytes: 120 * 1024 ** 3 }, { name: 'Z:', freeBytes: 1.5 * 1024 ** 4 }];
  assert.equal(describe(questionAbout('Quanto spazio c’è sul disco?'), { drives }), 'Liberi 120 giga su C e 1,5 tera su Z.');
  assert.equal(describe(questionAbout('Quanto ho speso oggi?'), { telemetry: { energy: { todayWh: 2_340, cents: 25 } } }), 'Oggi il PC ha usato 2,3 chilowattora, circa 59 centesimi.');
  assert.equal(describe(questionAbout('Che cosa occupa più memoria?'), { presence: { applications: [{ label: 'Note', memoryMb: 90 }, { label: 'Brave', memoryMb: 3_277 }] } }), 'Brave 3,2 giga, Note 0,1 giga.');
  for (const text of ['Quanto ho speso oggi al supermercato?', 'Quanto spazio serve in casa?', 'Che temperatura fa a Roma?', 'Come sta tua nonna?', 'Quanta corrente consuma un frigorifero?', 'Come funziona una GPU?']) assert.equal(questionAbout(text), '', text);
});

test('Nexus: al modello resta solo l’elenco chiuso, e la voce non legge i segni', () => {
  assert.deepEqual(orderSchema(applications).properties.orders.items.properties.app.enum.includes('Steam'), true);
  assert.match(orderMessages('fammi sentire qualcosa', world)[0].content, /Volume 40; musica in riproduzione/);
  assert.deepEqual(checkedOrders({ orders: [{ do: 'open', app: 'Steam' }, { do: 'volume', value: 20 }] }, applications), [{ do: 'open', id: 'app:steam', label: 'Steam' }, { do: 'media', op: 'volume', value: 20 }]);
  assert.deepEqual(checkedOrders({ orders: [{ do: 'timer', minutes: 30, note: 'Uscire' }, { do: 'alarm', time: '07:05' }] }, applications), [{ do: 'timer', seconds: 1_800, label: 'Uscire' }, { do: 'alarm', hour: 7, minute: 5, label: '' }]);
  for (const bad of [{ do: 'shutdown' }, { do: 'alarm', time: '29:00' }, { do: 'timer', minutes: 9_000 }, { do: 'open', app: 'cmd.exe' }, { do: 'volume', value: 900 }]) assert.deepEqual(checkedOrders({ orders: [{ do: 'next' }, bad] }, applications), []);
  assert.equal(speakable('## Ciao\n- **uno** e [due](https://a.it)\n```js\nx()\n```\nfine https://b.it'), 'Ciao uno e due fine');
});

function wave(seconds) {
  const data = Buffer.alloc(Math.round(seconds * 32_000)), head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(16_000, 24); head.writeUInt32LE(32_000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

test('Nexus: si apre solo con la firma, e un ordine e una risposta stanno nello stesso filo', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-assistant-')), records = new Map();
  const state = { ready: true, seen: null, spoken: '' };
  const probe = http.createServer(); await new Promise((resolve) => { probe.listen(0, '127.0.0.1', resolve); }); const port = probe.address().port; await new Promise((resolve) => { probe.close(resolve); });
  const gateway = new RemoteSessionGateway({
    statePath: path.join(root, 'remote-access.json'), logger: { info() {}, warn() {} },
    conversationStore: { list: () => [...records.values()], get: (id) => records.get(id) || null, save: (record) => { records.set(record.id, record); return record; } },
    readinessProvider: () => (state.ready ? true : { ready: false, status: 'paused' }), voiceCapabilityProvider: () => true, voiceInputCapabilityProvider: () => true,
    voiceTranscriber: async ({ audio, hint }) => (state.hint = hint, audio.length > 100_000 ? { text: state.heard || 'apri Breiv', confidence: state.sure ?? .9 } : { text: '' }), voiceSynthesizer: async ({ text, delivery, onChunk }) => { state.spoken = text; state.tone = delivery; if (state.busy-- > 0) throw Object.assign(new Error('Voce occupata.'), { code: 'VOICE_BUSY' }); if (onChunk) for (const seconds of [.1, .2]) onChunk({ audio: wave(seconds) }); return { audio: wave(1), mimeType: 'audio/wav' }; },
    onMessage: async (input) => { state.seen = input; if (state.answer) { input.onToken(state.answer); return { ...input.conversation, turns: [{ role: 'assistant', content: state.answer }] }; } input.onToken('Ci'); input.onToken('ao'); const next = { ...input.conversation, turns: [...input.conversation.turns, { role: 'user', content: input.text }, { role: 'assistant', content: 'Ciao' }] }; return next; },
    presenceStatusProvider: async () => ({ available: true, applications: [{ id: 'brave', label: 'Brave', state: state.browser || 'closed', open: state.browser === 'open', canClose: true, available: true }], before: ['brave'] })
  });
  gateway.onTalkAhead = async (input) => { state.ahead = input; };
  gateway.onOrder = async () => { state.orders = (state.orders || 0) + 1; return { orders: [{ do: 'toggle' }] }; };
  t.after(async () => { await gateway.stop?.(); fs.rmSync(root, { recursive: true, force: true }); });
  await gateway.configure({ enabled: true, port });
  const base = `http://127.0.0.1:${port}`, keys = crypto.generateKeyPairSync('ed25519');
  const pair = async (extra) => (await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${base}/console` }, body: JSON.stringify({ code: gateway.createPairingCode({ scope: 'console' }).code, scope: 'console', deviceName: 'Telefono', ...extra }) })).json();
  const phone = await pair({ deviceIdentity: { algorithm: 'ed25519', publicKey: keys.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') } }), bare = await pair({});
  const call = (route, body, { pass = '', token = phone.token, method = 'POST', type = 'application/json' } = {}) => fetch(`${base}/api/console/assistant/${route}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': type, ...(pass ? { 'X-Nexus-Assistant': pass } : {}) }, ...(method === 'GET' ? {} : { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }) });
  const signed = async (purpose) => {
    const challenge = await (await fetch(`${base}/api/device/challenge`, { method: 'POST', headers: { Authorization: `Bearer ${phone.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose }) })).json();
    return { deviceProof: { challengeId: challenge.challengeId, signature: crypto.sign(null, Buffer.from(challenge.payload, 'base64url'), keys.privateKey).toString('base64url') } };
  };

  assert.equal((await call('understand', { text: 'apri Brave' })).status, 403);
  assert.equal((await call('open', {})).status >= 400, true, 'senza firma non si apre');
  assert.equal((await call('open', await signed('clipboard'))).status >= 400, true, 'una firma data per altro non vale');
  assert.equal((await call('open', {}, { token: bare.token })).status, 403, 'senza chiave protetta niente');
  const opened = await call('open', await signed('assistant'));
  assert.equal(opened.status, 201);
  const { pass, hears, speaks } = await opened.json();
  assert.deepEqual([hears, speaks], [true, true]);
  assert.equal((await call('understand', { text: 'apri Brave' }, { pass: 'inventato' })).status, 403);
  assert.equal((await call('conversations', {}, { pass })).status, 404, 'le conversazioni non si leggono da qui');

  assert.deepEqual(await (await call('hear', wave(20), { pass, type: 'audio/wav' })).json(), { text: 'apri Brave' });
  state.sure = .4;
  assert.equal((await call('hear', wave(20), { pass, type: 'audio/wav' })).status, 422, 'se non ha capito bene non inventa');
  state.sure = .9;
  assert.match(state.hint, /^Nexus, apri Brave, NexusNXS\./);
  assert.equal((await call('hear', wave(1), { pass, type: 'audio/wav' })).status, 422);
  assert.equal((await call('hear', wave(31), { pass, type: 'audio/wav' })).status, 413);

  assert.deepEqual((await (await call('understand', { text: 'apri Brave' }, { pass })).json()).commands, [{ do: 'open', id: 'brave', label: 'Brave' }]);
  assert.deepEqual((await (await call('understand', { text: 'Nexus, chiudilo' }, { pass })).json()).commands, [{ do: 'close', id: 'brave', label: 'Brave' }]);
  // Un attacco di cortesia non copre l'ordine, e un programma che non c'è non ne apre un altro.
  gateway.mediaExecutor = async () => ({ available: true, volume: 50, programs: [], outputs: [] });
  const told = async (text) => (await call('understand', { text }, { pass })).json();
  assert.deepEqual((await told('No, un po’ più basso.')).commands, [{ do: 'media', op: 'volume', value: 45 }]);
  assert.deepEqual((await told('Va bene, alza la musica')).commands, [{ do: 'media', op: 'volume', value: 60 }]);
  assert.deepEqual(await told('Apri Photoshop e alza il volume.'), { commands: [{ do: 'media', op: 'volume', value: 60 }], say: 'Non trovo Photoshop tra i programmi del PC. Volume al 60 per cento.' });
  assert.deepEqual(await told('Va bene, grazie'), { commands: [], say: '' });
  [...records.values()][0].turns.splice(-6);
  gateway.mediaExecutor = null;
  assert.deepEqual((await (await call('understand', { text: 'Spegni il PC' }, { pass })).json()).commands, [{ do: 'power', action: 'shutdown' }]);
  assert.deepEqual(await (await call('understand', { text: 'Raccontami una storia' }, { pass })).json(), { commands: [], say: '' });

  const frames = (await (await call('ask', { text: 'Nexus, ricordati che amo il mare' }, { pass })).text()).trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(frames.filter((entry) => entry.type === 'token').map((entry) => entry.token), ['Ci', 'ao']);
  assert.equal(frames.at(-1).message, 'Ciao');
  assert.equal(state.seen.conversationPreferences.responseStyle, 'concise');
  assert.equal(state.seen.text, 'ricordati che amo il mare', 'il nome non copre la richiesta');
  assert.deepEqual(state.seen.conversation.turns.map((turn) => turn.content.replace(/^\[.+\]\n/, '')), ['apri Brave', 'Apro Brave.', 'Nexus, chiudilo'.slice(7), 'Chiudo Brave.'], 'gli ordini fanno parte del discorso, uno spegnimento non confermato no');
  assert.match(state.seen.conversation.turns[0].content, /^\[.+\]\n/, 'ogni giornata porta la sua data');
  assert.ok(state.seen.companion.lastAt > 0);
  assert.equal(records.size, 1);
  assert.equal([...records.values()][0].turns.length, 6);
  assert.deepEqual(state.ahead.conversationPreferences, state.seen.conversationPreferences, 'aprendo, il discorso si rilegge con le stesse parole della risposta');

  // Il tono si toglie dal testo e arriva alla voce.
  state.answer = '[gioia] Ma è fantastico!';
  const felt = (await (await call('ask', { text: 'Ho vinto' }, { pass })).text()).trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual([felt.find((entry) => entry.type === 'token').token, felt.at(-1).message], ['Ma è fantastico!', 'Ma è fantastico!']);
  await (await call('say', { text: 'Ma è fantastico!' }, { pass })).arrayBuffer();
  assert.equal(state.tone, 'joyful');
  await (await call('say', { text: 'Apro Brave.' }, { pass })).arrayBuffer();
  assert.equal(state.tone, 'calm');
  assert.deepEqual((await (await call('understand', { text: 'Parla più piano, che dormono tutti.' }, { pass })).json()), { commands: [], say: 'Va bene, parlo piano.' }, 'è la sua voce, non il volume del PC');
  await (await call('say', { text: 'Ma è fantastico!' }, { pass })).arrayBuffer();
  assert.equal(state.tone, 'whisper');
  await call('understand', { text: 'Ok, adesso parla pure normale' }, { pass });
  await (await call('say', { text: 'Apro Brave.' }, { pass })).arrayBuffer();
  assert.equal(state.tone, 'calm');
  state.answer = '';
  [...records.values()][0].turns.splice(-6);

  // L’ordine detto a modo suo si chiede una volta sola, già mentre la frase torna al telefono.
  state.heard = 'fammi sentire qualcosa di bello';
  await call('hear', wave(20), { pass, type: 'audio/wav' });
  await new Promise((resolve) => { setTimeout(resolve, 60); });
  assert.equal(state.orders, 1);
  assert.deepEqual((await (await call('understand', { text: 'fammi sentire qualcosa di bello' }, { pass })).json()).commands, [{ do: 'media', op: 'toggle' }]);
  assert.equal(state.orders, 1, 'non si chiede due volte');
  await call('understand', { text: 'fammi sentire qualcosa di bello' }, { pass });
  assert.equal(state.orders, 2, 'e la risposta in anticipo vale una volta sola');
  [...records.values()][0].turns.splice(-4);
  gateway.onOrder = null;
  assert.equal((await call('afresh', {}, { pass })).status, 200);
  await (await call('ask', { text: 'E poi?' }, { pass })).text();
  assert.deepEqual(state.seen.conversation.turns, [], 'da capo: ciò che c’era prima non si trascina');
  assert.equal([...records.values()][0].turns.length, 8, 'ma la giornata resta intera');
  const voice = await call('say', { text: '**Ciao**' }, { pass });
  assert.deepEqual([voice.status, voice.headers.get('content-type'), state.spoken], [200, 'audio/wav', 'Ciao']);

  state.busy = 2;
  const flowing = await call('say', { text: 'Ciao', flow: true }, { pass });
  assert.deepEqual([flowing.status, flowing.headers.get('content-type')], [200, 'audio/pcm;rate=16000;channels=1']);
  assert.equal((await flowing.arrayBuffer()).byteLength, 9_600, 'solo campioni, senza intestazioni in mezzo');
  state.busy = 99;
  assert.equal((await call('say', { text: 'Ciao', flow: true }, { pass })).status, 503);
  state.busy = 0;

  const tell = async (text) => (await call('understand', { text }, { pass })).json();
  assert.deepEqual((await tell('Dove eravamo?')).commands, [{ do: 'open', id: 'brave', label: 'Brave', back: true }]);
  state.browser = 'open';
  assert.deepEqual(await tell('Chiudi tutto'), { commands: [], say: 'Chiudo Brave?' });
  assert.deepEqual((await tell('Sì')).commands, [{ do: 'close', id: 'brave', label: 'Brave' }]);
  await tell('Chiudi tutto'); await tell('muto');
  assert.deepEqual((await tell('Sì')).commands, [], 'il sì vale solo per la domanda appena fatta');
  state.browser = '';

  state.ready = false;
  gateway.readinessCache = { expiresAt: 0, ready: false };
  assert.equal((await call('ask', { text: 'Ciao' }, { pass })).status, 503, 'AI spenta: lo dice, non la accende');
  assert.equal((await call('understand', { text: 'apri Brave' }, { pass })).status, 200, 'gli ordini valgono anche ad AI spenta');
  const second = (await (await call('open', await signed('assistant'))).json()).pass;
  assert.equal((await call('understand', { text: 'muto' }, { pass })).status, 403, 'il permesso di prima non vale più');
  assert.equal((await call('understand', { text: 'muto' }, { pass: second })).status, 200);
});

test('Nexus: sveglie, timer e promemoria finiscono all’ora giusta', () => {
  const now = new Date(2026, 11, 27, 15, 0).getTime();
  const asked = (text) => interpretOrder(text, { ...world, now })?.commands[0] ?? null;
  assert.deepEqual(asked('Nexus, metti un timer di dieci minuti'), { do: 'timer', seconds: 600, label: '' });
  assert.deepEqual(asked('ricordami tra un’ora e mezza di uscire'), { do: 'timer', seconds: 5_400, label: 'Uscire' });
  assert.deepEqual(asked('Avvisami tra mezz’ora'), { do: 'timer', seconds: 1_800, label: '' });
  assert.deepEqual(asked('Ricordami di chiamare Niccolò alle 18:30'), { do: 'alarm', hour: 18, minute: 30, label: 'Chiamare Niccolò' });
  assert.deepEqual(asked('svegliami domani alle sette e mezza'), { do: 'alarm', hour: 7, minute: 30, label: '' });
  assert.deepEqual(asked('Ricordami di chiamare mamma domani, alle otto.'), { do: 'alarm', hour: 8, minute: 0, label: 'Chiamare mamma' });
  assert.match(interpretOrder('ricordami domani alle 20 di pagare', { ...world, now }).say, /ventiquattro ore/, 'non suona il giorno sbagliato');
  assert.deepEqual(interpretOrder('svegliami domani alle otto', { ...world, now: new Date(2026, 11, 27, 1, 0).getTime() }).commands[0], { do: 'alarm', hour: 8, minute: 0, label: '' });
  assert.deepEqual(asked('ricordami alle sei di uscire'), { do: 'alarm', hour: 18, minute: 0, label: 'Uscire' });
  assert.deepEqual(asked('svegliami alle sei'), { do: 'alarm', hour: 6, minute: 0, label: '' });
  for (const text of ['svegliami alle 25', 'ricordami domani alle 20 di pagare', 'timer di 90 ore', 'che ore sono a Tokyo?']) assert.equal(asked(text), null, text);
});

test('Nexus: il discorso di ieri continua oggi e le giornate lontane lasciano il posto', () => {
  const records = new Map(), store = { list: () => [...records.values()], get: (id) => records.get(id) || null, save: (record) => { records.set(record.id, record); return record; }, remove: (id) => records.delete(id) };
  let at = new Date(2026, 11, 1, 23, 50).getTime();
  const days = createAssistantDays({ store, now: () => at });
  records.set('altra', { id: 'altra', turns: [] });
  days.said('Come mi chiamo?', 'Non me l’hai ancora detto.');
  at += 20 * 60_000;
  days.said('E adesso?', 'Nemmeno.');
  assert.deepEqual(days.recent().map((turn) => turn.content), ['Come mi chiamo?', 'Non me l’hai ancora detto.', 'E adesso?', 'Nemmeno.']);
  assert.deepEqual([...records.keys()], ['altra', 'nexus-2026-12-01', 'nexus-2026-12-02']);
  at = new Date(2026, 11, 20, 9).getTime();
  days.said('Ciao', 'Ciao.');
  assert.deepEqual([...records.keys()], ['altra', 'nexus-2026-12-20'], 'le altre conversazioni non si toccano');
});

test('Nexus: parla da persona e porta con sé ciò che sa di lui', async () => {
  const now = new Date(2026, 11, 27, 9).getTime(), told = companionMoment({ lastAt: now - 14 * 3_600_000, memory: { action: 'remember', count: 1 }, now });
  assert.match(companionDirective(), /assistente personale/); assert.equal(companionDirective(), companionDirective(), 'la parte fissa non cambia mai: il modello non la rilegge'); assert.match(told, /sabato 26 dicembre/); assert.match(told, /già stato salvato/);
  assert.doesNotMatch(companionMoment({ lastAt: now - 60_000, now }), /L'ultima volta/);
  assert.match(companionMoment({ memory: { action: 'forget', count: 0, many: 90 }, now }), /90 momenti.*più preciso/);
  const all = [{ id: 'a', type: 'semantic' }, { id: 'b', type: 'episodic' }, { id: 'c', type: 'semantic' }];
  assert.deepEqual(companionMemories([all[2]], { list: () => all }).map((entry) => entry.id), ['c', 'a', 'b']);
  const consolidator = new MemoryConsolidator({ aiRuntime: {}, memoryStore: {}, conversationStore: { get: () => null }, getSettings: () => ({ memoryMode: 'explicit' }) });
  assert.equal(consolidator.schedule('chat'), false, 'per le altre conversazioni vale la scelta fatta');
  assert.equal(consolidator.schedule('nexus-2026-12-27', { always: true }), true);
  await consolidator.shutdown();
});

test('Nexus: ciò che si dice a voce si ricorda anche per significato, qualunque sia la scelta per le chat', async () => {
  const turns = Array.from({ length: 6 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `Parliamo della vacanza in Sardegna con il traghetto da Livorno, parte ${index + 1}.`, createdAt: index + 1 }));
  const stored = [], embedded = [];
  const memoryStore = {
    consolidationRevision: () => null, rememberDerived: (entry) => { stored.push({ id: stored.length + 1, content: entry.content }); return true; }, markConsolidated() {},
    missingEmbeddings: () => stored.filter((row) => !embedded.includes(row.id)), setEmbedding: (id, vector, model) => { assert.equal(model, 'significato'); embedded.push(id); return 1; }
  };
  const consolidator = new MemoryConsolidator({
    aiRuntime: { chat: async () => ({ message: { content: JSON.stringify({ title: 'Vacanza', summary: 'Ha organizzato una vacanza in Sardegna con il traghetto da Livorno.', topics: ['vacanza'], facts: [] }) } }), embed: async (texts) => ({ vectors: texts.map(() => [1, 0]) }) },
    memoryStore, conversationStore: { get: (id) => ({ id, title: 'A voce', updatedAt: 10, createdAt: 1, incomplete: false, turns }) },
    getSettings: () => ({ memoryMode: 'explicit', chatModel: 'chat', embeddingModel: 'significato' })
  });
  consolidator.kept.add('nexus-2026-12-28');
  assert.equal((await consolidator.consolidate('nexus-2026-12-28')).status, 'consolidated');
  assert.equal(stored.length, 1);
  assert.deepEqual(embedded, [1]);
  await consolidator.shutdown();
});

test('mentre lavora dice che cosa sta facendo, e tace sui passaggi che non interessano', () => {
  const { aloud, speakable } = require('../src/remote/assistant-desk');
  assert.equal(aloud('Cerco sul web: «meteo Roma domani»…'), 'Lo cerco sul web.');
  assert.equal(aloud('Leggo 1 pagina: example.com'), 'Ho trovato una pagina, la leggo.');
  assert.equal(aloud('Leggo 4 pagine: a.it, b.it, c.it…'), 'Ho trovato quattro pagine, le leggo.');
  assert.equal(aloud('Leggo 23 pagine: a.it…'), 'Ho trovato diverse pagine, le leggo.');
  assert.equal(aloud('Ragiono e collego i dettagli…'), 'Ci sto ragionando.');
  for (const quiet of ['Genero la risposta…', 'Risposta pronta', 'Preparo l’intelligenza più adatta…', '', undefined]) assert.equal(aloud(quiet), '');
  assert.equal(speakable('Domani piove [1], poi migliora [2, 3].'), 'Domani piove, poi migliora.');
});

test('la risposta dal web arriva mentre nasce, a voce e per iscritto', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'application', 'register-ipc.js'), 'utf8');
  assert.match(source, /const checkedStream = !bufferModelOutput && !companion && prepared\.publicSources\.length > 0 \? createSafeAnswerStream/);
});
