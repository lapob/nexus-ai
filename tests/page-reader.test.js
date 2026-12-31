const test = require('node:test');
const assert = require('node:assert/strict');
const { isPublicAddress, pageUrl, readSources, relevantPassages } = require('../src/research/page-reader');
const { ensurePublicCitation, researchQuestion } = require('../src/research/research-orchestrator');
const { webResearchPolicy } = require('../src/research/research-policy');

test('si aprono solo pagine https di Internet, mai indirizzi di casa o del PC', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.100.1.1', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '2002:a00:1::', '2001::1', 'x']) assert.equal(isPublicAddress(address), false, address);
  for (const address of ['93.184.216.34', '2606:4700::1111', '2001:4860:4860::8888']) assert.equal(isPublicAddress(address), true, address);
  for (const url of ['http://example.com/', 'https://user:x@example.com/', 'https://example.com:8443/', 'https://127.0.0.1/', 'https://[::1]/', 'https://localhost/', 'https://nas.local/', ['https://pc.rete', 'ts', 'net/'].join('.'), 'https://router/', 'file:///c:/x']) assert.equal(pageUrl(url), null, url);
  assert.equal(pageUrl('https://example.com/a#b').href, 'https://example.com/a');
});

test('dalla pagina escono i brani che rispondono, non codice né menu', () => {
  const html = '<title>Orari | Museo</title><nav>Home Biglietti orari</nav><script>var prezzo="99 €"</script><div data-x="a > b">Il museo è aperto dalle 8.30 alle 19.15</div><p>Chiuso: tutti i luned&igrave;</p><p>Iscriviti</p><script type="application/ld+json">{"@type":"Museum","openingHours":"Tu-Su 08:30-19:15"}</script>';
  const passage = relevantPassages(html, 'A che ora apre il museo domani?');
  assert.match(passage, /dalle 8\.30 alle 19\.15/);
  assert.match(passage, /tutti i lunedì/);
  assert.match(passage, /Orari: Tu-Su 08:30-19:15/);
  assert.doesNotMatch(passage, /99 €|Biglietti|Iscriviti|a > b/);
  assert.match(relevantPassages('<script type="application/ld+json">{"offers":{"lowPrice":1489,"priceCurrency":"EUR"}}</script>', 'Quanto costa il telefono?'), /Prezzo da: 1489 EUR/);
});

test('una pagina rotta apposta si legge in fretta', () => {
  const started = Date.now();
  for (const piece of ['<form>', '<script>', '<a b="', '<!--', '<', '<svg ', '<script type=application/ld+json>']) relevantPassages(piece.repeat(Math.floor(1_500_000 / piece.length)), 'prezzo');
  assert.ok(Date.now() - started < 4_000);
});

test('per gli altri si aprono solo siti noti; una pagina che non risponde lascia il suo estratto', async () => {
  const opened = [];
  const read = async (url) => { opened.push(url); if (url.includes('ansa')) throw new Error('lenta'); return '<p>Matera ha 59.368 abitanti</p>'; };
  const sources = [{ url: 'https://it.wikipedia.org/wiki/Matera', text: 'a' }, { url: 'https://sconosciuto.example.com/', text: 'b' }, { url: 'https://www.ansa.it/', text: 'c' }];
  const guest = await readSources(sources, { question: 'Quanti abitanti ha Matera?', read });
  assert.deepEqual(opened, ['https://it.wikipedia.org/wiki/Matera', 'https://www.ansa.it/']);
  assert.match(guest[0].passage, /59\.368/);
  assert.match(guest[0].text, /Dalla pagina:/);
  assert.equal(guest[1], sources[1]);
  assert.equal(guest[2], sources[2]);
  opened.length = 0;
  await readSources(sources, { question: 'Quanti abitanti ha Matera?', anywhere: true, read });
  assert.equal(opened.length, 3);
});

test('la fonte si aggiunge solo se contiene davvero i dati della risposta', () => {
  const citations = [{ title: 'Matera', url: 'https://it.wikipedia.org/wiki/Matera' }, { title: 'Altro', url: 'https://example.com/' }];
  const sources = [{ ...citations[0], text: 'Matera conta 59.368 abitanti in Basilicata' }, { ...citations[1], text: 'niente' }];
  const question = 'Quanti abitanti ha Matera?';
  const right = ensurePublicCitation('Matera ha 59.368 abitanti.', citations, { sources, question });
  assert.match(right.text, /59\.368[\s\S]*Fonte: \[Matera\]\(https:\/\/it\.wikipedia/);
  assert.doesNotMatch(right.text, /example/);
  const wrong = ensurePublicCitation('Matera ha 71.000 abitanti.', citations, { sources, question });
  assert.equal(wrong.fallback, true);
  assert.doesNotMatch(wrong.text, /71\.000/);
  const read = ensurePublicCitation('Domani il museo resta chiuso.', citations, { sources: [{ ...sources[0], passage: 'Chiuso il 1° gennaio' }], question: 'A che ora apre?' });
  assert.equal(read.unconfirmed, true);
  assert.match(read.text, /resta chiuso[\s\S]*Da ricontrollare qui:/);
});

test('le cariche si cercano e le pagine trovate vengono lette', async () => {
  assert.equal(webResearchPolicy({ question: 'Chi è il sindaco di Bologna?' }).level, 'preferred');
  assert.equal(webResearchPolicy({ question: 'Chi è il più alto tra noi?' }).level, 'none');
  let asked = null;
  const service = { search: async () => ({ provider: 'searxng', results: [{ title: 'Bologna', url: 'https://example.com/', snippet: 's', sourceKind: 'web' }] }), readPages: async (sources, options) => { asked = options; return sources.map((source) => ({ ...source, passage: 'letta' })); } };
  const result = await researchQuestion({ question: 'Chi è il sindaco di Bologna?', service });
  assert.equal(result.sources[0].passage, 'letta');
  assert.equal(result.citations[0].passage, undefined);
  assert.equal(asked.anywhere, false);
});
