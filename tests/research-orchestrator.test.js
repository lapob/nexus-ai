const test = require('node:test');
const assert = require('node:assert/strict');
const { deduplicateSources, deriveResearchQueries, enforcePublicCitationUrls, ensurePublicCitation, publicQuerySeed, researchLanguage, researchTimeRange, researchQuestion } = require('../src/research/research-orchestrator');

test('deduplica le fonti e pubblica solo riferimenti esterni', () => {
  const merged = deduplicateSources([[{
    title: 'A', url: 'https://example.com/a#one', snippet: 'Uno', sourceKind: 'web', status: 'external'
  }, {
    title: 'A duplicato', url: 'https://example.com/a#two', snippet: 'Due', sourceKind: 'web', status: 'external'
  }]], 5);
  assert.equal(merged.length, 1);
  assert.match(merged[0].text, /URL pubblico/);
});

test('orchestra query limitate e segnala il fallback indisponibile', async () => {
  const options = [];
  const service = { search: async (query, settings) => { options.push(settings); return { provider: 'test', results: [{ title: query, url: `https://example.com/${encodeURIComponent(query)}`, snippet: 'Fonte', sourceKind: 'web', status: 'external' }] }; } };
  const result = await researchQuestion({ question: 'Approfondisci e cerca sul web i transformer', mode: 'deep', service });
  assert.equal(result.searched, true);
  assert.ok(result.sources.length >= 1 && result.sources.length <= 6);
  assert.equal(result.citations[0].sourceKind, 'web');
  assert.equal(options[0].freshOnly, false);

  let freshOnly = false;
  const unavailable = await researchQuestion({ question: 'Cerca sul web un dato attuale', service: { search: async (_query, settings) => { freshOnly = settings.freshOnly; throw new Error('offline'); } } });
  assert.equal(unavailable.unavailable, true);
  assert.equal(unavailable.provider, 'unavailable');
  assert.equal(freshOnly, true);
});

test('mantiene query e lingua deterministiche', () => {
  assert.ok(deriveResearchQueries('Cerca sul web la versione attuale', 2).length <= 2);
  assert.equal(publicQuerySeed('Modifica il progetto e poi cerca la versione corrente di Node'), 'la versione corrente di Node');
  assert.equal(publicQuerySeed('Cerca sul web e spiegami che cosa significa intelligenza artificiale, citando la fonte.'), 'intelligenza artificiale');
  assert.equal(publicQuerySeed('Cerca sul web e spiegami in una sola frase che cosa significa intelligenza artificiale, citando la fonte.'), 'intelligenza artificiale');
  assert.equal(publicQuerySeed('Cerca sul web le ultime informazioni stabili su Node.js, spiegale in breve e cita le fonti.'), 'Node.js');
  assert.equal(researchLanguage('Qual è la versione attuale?'), 'it');
  assert.equal(researchLanguage('Prezzo e novità di Node.js 26'), 'it');
  assert.equal(researchLanguage('price of a flight to Rome'), 'en');
  assert.deepEqual(deriveResearchQueries('Qual è l’ultima versione stabile di Node.js? Cita la fonte.', 1), ['Node.js latest stable release official']);
  assert.equal(researchLanguage('What is the current version?'), 'en');
});

test('separa le istruzioni per link e fonti dai termini di ricerca', async () => {
  const question = 'Cerca sul web la documentazione ufficiale di JavaScript Promise.allSettled e indicami un link verificato.';
  assert.deepEqual(deriveResearchQueries(question, 1), ['JavaScript Promise.allSettled official documentation']);
  assert.deepEqual(deriveResearchQueries('Search Promise.allSettled documentation and give me a verified link.', 1), ['Promise.allSettled documentation']);
  assert.equal(publicQuerySeed('Cerca fonti di diritto e citazioni giudiziarie'), 'fonti di diritto e citazioni giudiziarie');
  assert.equal(publicQuerySeed('Search stars and show sources of light'), 'stars and show sources of light');
  assert.equal(publicQuerySeed('Cerca Promise.allSettled e indicami un link sulla gestione errori'), 'Promise.allSettled e indicami un link sulla gestione errori');
  const calls = [];
  const result = await researchQuestion({ question, service: { search: async query => {
    calls.push(query);
    return { provider: 'searxng', results: [{ title: 'Documentazione', url: 'https://example.com/docs', snippet: 'Fonte verificata dal provider', sourceKind: 'web' }] };
  } } });
  assert.deepEqual(calls, ['JavaScript Promise.allSettled official documentation']);
  assert.equal(result.unavailable, false);
  assert.equal(result.citations.length, 1);
});

test('normalizza la richiesta di documentazione senza perdere prodotto, versione o lingua', () => {
  assert.deepEqual(deriveResearchQueries('Cerca la documentazione ufficiale di Blender 4.5 in italiano', 1), ['Blender 4.5 in italiano official documentation']);
  assert.deepEqual(deriveResearchQueries('Search official documentation for SQLite WAL.', 1), ['SQLite WAL official documentation']);
  assert.deepEqual(deriveResearchQueries('Cerca documentazione storica di SQLite', 1), ['documentazione storica di SQLite']);
  assert.deepEqual(deriveResearchQueries('Cerca la documentazione ufficiale e le critiche a SQLite', 1), ['la documentazione ufficiale e le critiche a SQLite']);
});

test('distingue nessun risultato da un provider guasto senza inventare fonti', async () => {
  const question = 'Cerca sul web un dato attuale';
  const empty = await researchQuestion({ question, service: { search: async () => ({ provider: 'searxng', results: [] }) } });
  assert.equal(empty.unavailable, true);
  assert.equal(empty.emptyResults, true);
  assert.equal(empty.provider, 'searxng');
  assert.deepEqual(empty.citations, []);
  const failed = await researchQuestion({ question, service: { search: async () => { throw new Error('offline'); } } });
  assert.equal(failed.unavailable, true);
  assert.equal(failed.emptyResults, false);
  assert.equal(failed.provider, 'unavailable');
});

test('le release stabili usano una query breve senza perdere il nome del prodotto', async () => {
  const question = 'Cerca sul web la versione stabile attuale di Nebula Engine e cita la pagina ufficiale con il suo indirizzo.';
  assert.deepEqual(deriveResearchQueries(question, 1), ['Nebula Engine latest stable release official']);
  assert.deepEqual(deriveResearchQueries('Qual è la versione stabile di Lumen?', 1), ['Lumen latest stable release official']);
  assert.deepEqual(deriveResearchQueries('What is the latest stable release of Cedar?', 1), ['Cedar latest stable release official']);
  const calls = [];
  await researchQuestion({ question, language: 'it', service: { search: async (query, options) => {
    calls.push({ query, options }); return { provider: 'searxng', results: [] };
  } } });
  assert.equal(calls.length, 1); assert.equal(calls[0].options.language, 'en');
  assert.equal(calls[0].options.freshOnly, true);
});

test('ricerca approfondita esegue due query e conserva data e filtro delle citazioni', async () => {
  const calls = [];
  const result = await researchQuestion({ question: 'Cerca le notizie delle ultime 24 ore', mode: 'deep', service: { search: async (query, options) => {
    calls.push({ query, options });
    return { provider: 'searxng', results: [{ title: query, url: `https://example.com/${calls.length}`, snippet: 'Dato', sourceKind: 'web', retrievedAt: '2026-10-01T12:00:00.000Z', timeRange: options.timeRange }] };
  } } });
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].query, calls[1].query);
  assert.equal(calls[0].options.timeRange, 'day');
  assert.equal(result.citations[0].retrievedAt, '2026-10-01T12:00:00.000Z');
  assert.equal(result.citations[0].timeRange, 'day');
  assert.equal(researchTimeRange('versione corrente oggi'), '');
  assert.equal(researchTimeRange('past month'), 'month');
  assert.equal(researchTimeRange('ultimo anno'), 'year');
});

test('ricerca deep conserva le fonti riuscite se una query fallisce anche sincronicamente', async () => {
  for (const failedQuery of [1, 2]) {
    let calls = 0;
    const result = await researchQuestion({ question: 'Cerca informazioni sul telescopio Webb', mode: 'deep', service: { search(query) {
      calls += 1;
      if (calls === failedQuery) throw new Error('Provider temporaneamente offline');
      return Promise.resolve({ provider: 'searxng', results: [{ title: 'Webb', url: 'https://example.com/webb', snippet: 'Risultato recuperato', sourceKind: 'web' }] });
    } } });
    assert.equal(calls, 2);
    assert.equal(result.partial, true);
    assert.equal(result.unavailable, false);
    assert.equal(result.provider, 'searxng');
    assert.deepEqual(result.citations.map(source => source.url), ['https://example.com/webb']);
  }
});

test('ricerca deep distingue il guasto totale da una risposta vuota', async () => {
  const failed = await researchQuestion({ question: 'Cerca informazioni sul telescopio Webb', mode: 'deep', service: { search: async () => { throw new Error('offline'); } } });
  assert.equal(failed.unavailable, true);
  assert.equal(failed.emptyResults, false);
  assert.deepEqual(failed.citations, []);
  let calls = 0;
  const empty = await researchQuestion({ question: 'Cerca informazioni sul telescopio Webb', mode: 'deep', service: { search: async () => {
    if (++calls === 1) throw new Error('offline');
    return { provider: 'searxng', results: [] };
  } } });
  assert.equal(empty.partial, true);
  assert.equal(empty.unavailable, true);
  assert.equal(empty.emptyResults, true);
});

test('lo stop invalida anche le fonti completate durante una ricerca deep parziale', async () => {
  const controller = new AbortController();
  const reason = new Error('stop utente');
  let calls = 0;
  await assert.rejects(researchQuestion({ question: 'Cerca informazioni sul telescopio Webb', mode: 'deep', signal: controller.signal, service: { search: async () => {
    if (++calls === 2) { controller.abort(reason); throw reason; }
    return { provider: 'searxng', results: [{ title: 'Webb', url: 'https://example.com/webb', snippet: 'Dato', sourceKind: 'web' }] };
  } } }), error => error === reason);
});

test('mantiene soltanto URL realmente restituiti dal provider', () => {
  const result = enforcePublicCitationUrls(
    'Vedi [fonte valida](https://example.com/a#section) e [fonte inventata](https://evil.example/x).',
    [{ url: 'https://example.com/a', title: 'A' }]
  );
  assert.match(result.text, /\[fonte valida\]\(https:\/\/example\.com\/a#section\)/);
  assert.doesNotMatch(result.text, /evil\.example/);
  assert.equal(result.rejected, 1);
});

test('non pubblica URL inventati quando la ricerca non restituisce fonti', () => {
  const result = enforcePublicCitationUrls(
    'Consulta [questa guida](https://invented.example/guide) oppure https://invented.example/raw.'
  );
  assert.doesNotMatch(result.text, /https:\/\//);
  assert.match(result.text, /questa guida/);
  assert.equal(result.rejected, 2);
});

test('un elenco di fonti non certifica una risposta che il modello non riesce a citare', () => {
  const result = ensurePublicCitation('Risposta verificata.', [{ title: 'Documento', url: 'https://example.com/docs' }]);
  assert.equal(result.added, true);
  assert.equal(result.fallback, true);
  assert.match(result.text, /- \[Documento\]\(https:\/\/example\.com\/docs\)/);
  assert.doesNotMatch(result.text, /Risposta verificata/);
  assert.equal(ensurePublicCitation('[Documento](https://example.com/docs)', [{ title: 'Documento', url: 'https://example.com/docs' }]).added, false);
  assert.doesNotMatch(ensurePublicCitation('Una definizione, come definito da IBM (2023).', [{ title: 'Documento', url: 'https://example.com/docs' }]).text, /IBM/);
});

test('il ripiego non attribuisce un editore nominato dal modello alla prima fonte', () => {
  const result = ensurePublicCitation('La documentazione è disponibile sul sito Atlas. Ecco il link verificato:', [
    { title: 'Una guida indipendente', url: 'https://example.com/tutorial' },
    { title: 'Riferimento generale', url: 'https://reference.example/api' },
    { title: 'Duplicato', url: 'https://example.com/tutorial#anchor' },
    { title: 'Non valida', url: 'http://insecure.example/' }
  ]);
  assert.doesNotMatch(result.text, /Atlas|link verificato|Duplicato|insecure/);
  assert.match(result.text, /non posso confermare/);
  assert.match(result.text, /reference\.example\/api/);
  assert.equal((result.text.match(/^- /gm) || []).length, 2);
});

test('normalizza le citazioni testuali senza duplicare la fonte', () => {
  const result = ensurePublicCitation('Risposta. [Wikipedia, https://it.wikipedia.org/wiki/Intelligenza_artificiale]', [{ title: 'Intelligenza artificiale', url: 'https://it.wikipedia.org/wiki/Intelligenza_artificiale' }]);
  assert.equal(result.added, false);
  assert.equal(result.accepted, 1);
  assert.match(result.text, /\[Wikipedia\]\(https:\/\/it\.wikipedia\.org\/wiki\/Intelligenza_artificiale\)/);
  assert.doesNotMatch(result.text, /Fonte:/);
  const parenthetical = ensurePublicCitation('Risposta secondo Wikipedia (https://it.wikipedia.org/wiki/Intelligenza_artificiale).', [{ title: 'Intelligenza artificiale', url: 'https://it.wikipedia.org/wiki/Intelligenza_artificiale' }]);
  assert.equal(parenthetical.added, false);
  assert.match(parenthetical.text, /\[Intelligenza artificiale\]\(https:\/\/it\.wikipedia\.org\/wiki\/Intelligenza_artificiale\)/);
  assert.doesNotMatch(parenthetical.text, /Fonte:/);
});
