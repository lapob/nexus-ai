const test = require('node:test');
const assert = require('node:assert/strict');
const { webResearchPolicy } = require('../src/research/research-policy');
const { researchQuestion, publicQuerySeed } = require('../src/research/research-orchestrator');

test('ricerca forzata dal compositore: sempre attiva, più fonti, mai con dati privati nel testo', () => {
  const plain = webResearchPolicy({ question: 'Spiegami la fotosintesi', force: true });
  assert.equal(plain.reason, 'user-web');
  assert.equal(plain.level, 'preferred');
  assert.ok(plain.maxResults >= 6);
  assert.equal(webResearchPolicy({ question: 'Che tempo fa oggi a Roma?', force: true }).level, 'required');
  assert.equal(webResearchPolicy({ question: 'Spiegami la fotosintesi' }).level === 'none', true);
  assert.equal(webResearchPolicy({ question: 'Cerca questo errore: password=hunter2abc in C:\\Users\\x', force: true }).maxQueries, 0);
});

test('query pulite: dalla richiesta colloquiale resta l argomento', () => {
  assert.equal(publicQuerySeed("Spiegami in breve cos'è il Model Context Protocol"), 'il Model Context Protocol');
  assert.equal(publicQuerySeed('Parlami della fusione nucleare'), 'fusione nucleare');
  assert.equal(publicQuerySeed('Chi è il presidente della Francia?'), 'il presidente della Francia');
});

test('la ricerca racconta le fasi: prima le query, poi le fonti trovate', async () => {
  const events = [];
  const service = { search: async ({ query }) => ({ provider: 'test', results: [{ title: `Pagina su ${query}`, url: 'https://example.org/a', snippet: 'testo' }] }) };
  await researchQuestion({ question: 'Spiegami la fotosintesi', force: true, service, onProgress: (event) => events.push(event.stage) });
  assert.deepEqual(events.slice(0, 2), ['search', 'sources']);
});

test('/fonti: la query pubblica contiene solo l’argomento, non le istruzioni del comando', () => {
  assert.equal(publicQuerySeed('Cerca sul web e confronta cosa dicono fonti diverse, indicando dove concordano e dove no, su il caffè fa bene alla salute'), 'il caffè fa bene alla salute');
  assert.equal(publicQuerySeed('Cerca sul web i prezzi dei voli per Tokyo'), 'i prezzi dei voli per Tokyo');
  // Il comando in coda non è l'argomento: si cerca la domanda che lo precede.
  for (const [question, seed] of [
    ['Quali sono le notizie principali di oggi in Italia? Cerca sul web e rispondi in tre punti.', 'le notizie principali di oggi in Italia'],
    ['Ho un dubbio. Chi ha vinto il Giro? Cerca online.', 'Chi ha vinto il Giro'],
    ['Chi ha vinto il Giro, cerca sul web', 'Chi ha vinto il Giro'],
    ['Who won the Tour? Search the web and answer in one line', 'Who won the Tour'],
    ['Cerca le notizie di oggi e rispondi in tre punti', 'le notizie di oggi'],
    ['Ultime notizie sull’intelligenza artificiale in tre punti', 'Ultime notizie sull’intelligenza artificiale'],
    ['Cerca sul web come scrivere una lettera', 'come scrivere una lettera']
  ]) assert.equal(publicQuerySeed(question), seed);
});

test('le notizie di oggi arrivano dalle testate; un tema preciso passa dalla sezione notizie', async () => {
  const { WebResearchService, newsTopic } = require('../src/research/web-research-service');
  assert.equal(newsTopic('le notizie principali di oggi in Italia'), '');
  assert.equal(newsTopic('ultime notizie sulla Ferrari'), 'Ferrari');
  assert.equal(newsTopic('today’s top news'), '');
  assert.equal(newsTopic('ricetta della carbonara'), null);
  const at = Date.parse('2026-12-25T20:00:00Z'), asked = [];
  const item = (host, title, date) => `<item><title><![CDATA[${title}]]></title><description>&lt;p&gt;Testo &#39;vero&#39; &amp; breve&lt;/p&gt;</description><link>https://${host}/a</link><pubDate>${date}</pubDate></item>`;
  const fetchImpl = async (input) => {
    const url = new URL(input); asked.push(url);
    const reply = (body, type) => new Response(body, { status: 200, headers: { 'content-type': type } });
    if (url.hostname === 'www.ansa.it') return reply(`<rss>${item('www.ansa.it', 'Vecchia', 'Wed, 23 Dec 2026 08:00:00 +0100')}${item('www.ansa.it', 'Fresca', 'Fri, 25 Dec 2026 19:00:00 +0100')}${item('altrove.example', 'Estranea', 'Fri, 25 Dec 2026 19:00:00 +0100')}</rss>`, 'text/xml');
    if (url.hostname === 'www.rainews.it') return reply(`<rss>${item('www.rainews.it', 'Altra', 'Fri, 25 Dec 2026 18:00:00 +0100')}</rss>`, 'application/xml');
    if (url.hostname === '127.0.0.1') return reply(JSON.stringify({ results: [{ title: 'vecchia', url: 'https://it.wikinews.org/x', content: 'testo', publishedDate: '2024-09-18T10:00:00' }, ...['a', 'b', 'c'].map((name) => ({ title: name, url: `https://example.com/${name}`, content: 'testo' }))] }), 'application/json');
    return new Response('', { status: 503 });
  };
  const service = new WebResearchService({ searxngEndpoint: 'http://127.0.0.1:8080', fetchImpl, now: () => at });
  const today = await researchQuestion({ question: 'Quali sono le notizie di oggi?', service });
  assert.deepEqual(today.sources.map((source) => source.title), ['Altra', 'Fresca']);
  assert.match(today.sources[1].snippet, /^Testo 'vero' & breve \(pubblicato: 2026-12-25T18:00:00\.000Z\)$/);
  assert.ok(!asked.some((url) => url.hostname === '127.0.0.1'), 'nessun bisogno del motore di ricerca');
  const topic = await service.search('ultime notizie sulla Ferrari', { limit: 4 });
  assert.deepEqual(topic.results.map((source) => source.title), ['a', 'b', 'c'], 'gli articoli vecchi non sono notizie');
  assert.deepEqual([asked.at(-1).searchParams.get('q'), asked.at(-1).searchParams.get('categories')], ['Ferrari', 'news']);
});
