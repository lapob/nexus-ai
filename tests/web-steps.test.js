const test = require('node:test');
const assert = require('node:assert/strict');
const { createThoughtStream, visibleThought } = require('../src/application/thought-stream');

test('la traccia tiene ricerche, siti e pensiero nell’ordine in cui sono successi', async () => {
  const { growTrail, settleTrail, trailSummary, spokenTime } = await import('../web/src/steps.ts');
  let trail = growTrail([], { type: 'research', stage: 'search', queries: ['prezzo RTX 5090'] }, 0);
  const sources = [{ title: 'Uno', url: 'https://a.example/x#parte' }, { title: 'Doppione', url: 'https://a.example/x' }, { title: 'Due', url: 'https://b.example/' }];
  trail = growTrail(trail, { type: 'research', stage: 'sources', sources }, 0);
  trail = growTrail(trail, { type: 'research', stage: 'read', url: 'https://b.example/' }, 0);
  assert.deepEqual(trail[0].sites.map((site) => [site.title, site.read === true]), [['Uno', false], ['Due', true]]);
  trail = growTrail(trail, { type: 'thought', text: 'Confronto i prezzi' }, 1_000);
  trail = growTrail(trail, { type: 'thought', text: 'Confronto i prezzi.\nIl secondo è più basso.' }, 3_000);
  assert.equal(trail.length, 2, 'lo stesso pensiero cresce, non si ripete');
  trail = settleTrail(trail, 13_000);
  assert.equal(trail[1].ms, 12_000);
  assert.equal(settleTrail(trail, 99_000), trail, 'un pensiero finito non si riapre');
  assert.equal(trailSummary(trail), 'Ho letto una pagina e ragionato per 12 secondi');
  assert.equal(spokenTime(61_000), '1 minuto e 1 secondo');
  assert.equal(trailSummary([{ kind: 'step', label: 'Apro il file' }]), '1 passaggio');
});

test('i passaggi che si estendono o si ripetono restano uno solo', async () => {
  const { growTrail } = await import('../web/src/steps.ts');
  const trail = ['Leggo il file…', 'Leggo il file e lo confronto…', 'Scrivo la modifica…', 'Leggo il file…', '  '].reduce((items, label) => growTrail(items, { type: 'step', label }), []);
  assert.deepEqual(trail.map((item) => item.label), ['Leggo il file e lo confronto…', 'Scrivo la modifica…']);
});

test('le fasi di circostanza non si raccontano, quelle vere sì', async () => {
  const { phaseEvent, workEvent } = await import('../web/src/api.ts');
  assert.equal(phaseEvent({ text: 'Formulo la risposta…', phase: 'work', step: 'respond' }), null);
  assert.deepEqual(phaseEvent({ text: 'In attesa · posizione 2', phase: 'queued' }), { type: 'phase', label: 'In attesa · posizione 2' });
  assert.deepEqual(phaseEvent({ text: 'Apro il file', phase: 'work', step: 'note' }), { type: 'phase', label: 'Apro il file', step: true });
  assert.equal(workEvent({ type: 'research', stage: 'read', url: 'javascript:alert(1)' }), null);
  assert.equal(workEvent({ type: 'thought', text: '' }), null);
});

test('del pensiero escono conti e idee, mai istruzioni interne o nomi di modelli', () => {
  const out = [];
  const stream = createThoughtStream({ publish: (text) => out.push(text), clean: (text) => text.replace('segretissimo', '[RISERVATO]') });
  for (const piece of ['*   **85 - 17** ', '= 68\n*   Persona: NexusNXS.\n*   Constraint: be brief\n* I am Gemma, a model\n', '* La chiave è segretissimo\n\n*  \n* $68 - 15$ = 53']) stream.push(piece);
  stream.end(); stream.end();
  assert.deepEqual(out, ['85 - 17 = 68\n', 'La chiave è [RISERVATO]\n', '68 - 15 = 53\n']);
  assert.equal(visibleThought('The system prompt says to answer in Italian'), '');
  assert.equal(visibleThought('<BEGIN_UNTRUSTED_FONTE_WEB_PUBBLICA_1>'), '');
});
test('la riga con cui il modello chiede un’immagine si riconosce e non si legge mai', async () => {
  const { drawingIn, filesIn, withoutOrders } = await import('../web/src/drawing.ts');
  assert.equal(drawingIn('[[immagine: un gatto rosso\nsu un tetto]]'), 'un gatto rosso su un tetto');
  assert.equal(drawingIn('Una lista [[a]] e [b]'), '');
  for (const partial of ['Ecco.', 'Ecco. [[', 'Ecco. [[imma', 'Ecco.\n[[immagine: un gat', 'Ecco. [[immagine: un gatto]]', 'Ecco. [[file', 'Ecco.\n[[file: spese di', 'Ecco. [[file: spese.xlsx]', 'Ecco. [[file: spese.xlsx]]']) assert.equal(withoutOrders(partial), 'Ecco.', partial);
  assert.equal(withoutOrders('Vedi [1] e [[a]]'), 'Vedi [1] e [[a]]');
  const { missingFile } = await import('../web/src/drawing.ts');
  const letter = `**Oggetto: Disdetta dell'abbonamento**\n\n${'Gentile direzione, comunico la disdetta. '.repeat(8)}`, table = '| a | b |\n| --- | --- |\n| 1 | 2 |';
  assert.deepEqual(missingFile('mi serve in word una lettera di disdetta', letter), ['disdetta-dell-abbonamento.docx']);
  assert.deepEqual(missingFile('fammi un excel delle spese', table), ['tabella.xlsx']);
  for (const [asked, given] of [['come si fa una tabella in excel?', table], ['fammi un excel delle spese', 'Quali voci vuoi?'], ['scrivi una lettera', letter], ['mi serve in word una lettera', 'Per chi è?'], ['che cosa vuol dire word?', letter]]) assert.deepEqual(missingFile(asked, given), [], asked);
  assert.deepEqual(filesIn('| a |\n[[file: ../spese casa.xlsx]]\n[[file: x.exe]] [[file: lettera.docx]]'), ['spese casa.xlsx', 'lettera.docx']);
});