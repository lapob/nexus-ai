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
    ['Cerca sul web come scrivere una lettera', 'come scrivere una lettera']
  ]) assert.equal(publicQuerySeed(question), seed);
});
