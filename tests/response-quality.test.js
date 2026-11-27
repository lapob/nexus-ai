const test = require('node:test');
const assert = require('node:assert/strict');
const {
  responseQualityDirective, responseRequirements, validateResponse, shouldReviewResponse,
  responsePresentationDirective,
  wordCountConstraint, strictWordCountSchema, strictWordCountAnswer, hasStrictOutputConstraint
} = require('../src/application/response-quality');

test('presentation follows the task without overriding strict output formats',()=>{
  assert.match(responsePresentationDirective('Come posso configurare una stampante?'),/passaggi numerati/);
  assert.match(responsePresentationDirective('Confronta le due opzioni'),/stessi criteri/);
  assert.match(responsePresentationDirective('Confronta le opzioni senza tabelle'),/in prosa/);
  assert.doesNotMatch(responsePresentationDirective('Confronta le opzioni senza tabelle'),/tabella compatta/);
  assert.match(responsePresentationDirective('Correggi questo codice Python'),/blocchi con il linguaggio/);
  assert.match(responsePresentationDirective('Riscrivi questa email'),/testo utilizzabile direttamente/);
  for(const prompt of ['Rispondi solo JSON valido','Scrivi esattamente tre parole','Rispondi con una sola frase'])assert.equal(responsePresentationDirective(prompt),'');
});

test('il totale numerico richiesto esclude formule e spiegazioni', () => {
  const question = 'Quattro file da 12 MB ridotti di un quarto. Rispondi solo con il totale.';
  assert.equal(hasStrictOutputConstraint(question), true);
  assert.match(responseQualityDirective(question), /niente formula/);
  assert.equal(validateResponse(question, '36 MB').valid, true);
  assert.ok(validateResponse(question, '36 MB perché ogni file si riduce.').issues.includes('numeric-only-format'));
  assert.equal(validateResponse(question, '36.5 MB').valid, true);
  assert.ok(validateResponse(question, '12 MB × 4 × ¾ = 36 MB').issues.includes('numeric-only-format'));
  assert.ok(validateResponse('Return only the total.', 'The total is 36 MB.').issues.includes('numeric-only-format'));
  assert.equal(validateResponse('Spiega come calcolare il totale.', '12 × 3 = 36').valid, true);
});

test('la revisione è selettiva per rischio o non conformità', () => {
  assert.equal(shouldReviewResponse({ signals: { risk: 'normal' }, validation: { valid: true }, sourceCount: 1 }), false);
  assert.equal(shouldReviewResponse({ signals: { risk: 'critical' }, validation: { valid: true }, sourceCount: 2 }), true);
  assert.equal(shouldReviewResponse({ signals: { risk: 'normal' }, validation: { valid: false }, sourceCount: 1 }), true);
});

test('riconosce formato strutturato, quantità e azioni non verificabili', () => {
  const requirements = responseRequirements('Crea il file, poi rispondi solo JSON valido con esattamente 3 elementi.');
  assert.ok(requirements.some((item) => /JSON valido/.test(item)));
  assert.ok(requirements.some((item) => /limite quantitativo/.test(item)));
  assert.ok(requirements.some((item) => /azione/.test(item)));
  assert.ok(requirements.some((item) => /vincoli espliciti/.test(item)));
});

test('rende osservabili conteggio, fonti e correzioni di contesto', () => {
  assert.match(responseQualityDirective('Rispondi con esattamente quattro parole: perché testare i backup?'), /esattamente 4 parole/i);
  assert.match(responseQualityDirective("<CONTESTO><DOC id='A'>Timeout 30 secondi.</DOC></CONTESTO> Qual è il timeout?"), /identificatori delle fonti/i);
  assert.match(responseQualityDirective('Correzione: usa soltanto Linux e nominalo.'), /sostituisce l’ambito precedente/i);
});

test('le domande multiple ricevono una checklist completa ma limitata', () => {
  const directive = responseQualityDirective('Qual è la causa? Come la verifico?', { deep: true });
  assert.match(directive, /ogni domanda/);
  assert.doesNotMatch(directive, /Qual è la causa/);
  assert.ok(directive.split('\n').length <= 8);
});

test('una richiesta semplice mantiene un controllo breve', () => {
  assert.match(responseQualityDirective('Ciao'), /rispondi direttamente/i);
});

test('le richieste matematiche chiedono simboli leggibili e delimitatori coerenti', () => {
  const directive = responseQualityDirective('Risolvi questa equazione di secondo grado: x^2 - 5x + 6 = 0');
  assert.match(directive, /simboli matematici Unicode leggibili/);
  assert.match(directive, /±/);
  assert.match(directive, /\$\.\.\.\$/);
});

test('valida vincoli osservabili senza affidarsi al giudizio del modello', () => {
  assert.equal(validateResponse('Rispondi solo con JSON valido', '{"ok":true}').valid, true);
  assert.deepEqual(validateResponse('Rispondi solo con JSON valido', '```json\n{"ok":true}\n```').issues, ['invalid-json']);
  assert.equal(validateResponse('Rispondi in esattamente quattro parole', 'Uno due tre quattro').valid, true);
  assert.match(validateResponse('Rispondi in esattamente quattro parole', 'Uno due tre quattro cinque').issues.join(','), /word-count/);
  assert.deepEqual(wordCountConstraint('Reply in exactly four words.'), { mode: 'exact', expected: 4 });
  assert.deepEqual(wordCountConstraint('Rispondi in non più di cinque parole.'), { mode: 'max', expected: 5 });
  assert.equal(strictWordCountSchema('Rispondi in esattamente quattro parole').properties.words.minItems, 4);
  assert.equal(strictWordCountSchema('Rispondi in massimo quattro parole'), null);
  assert.equal(strictWordCountAnswer('Rispondi in esattamente quattro parole', '{"words":["Backup","verificati","evitano","sorprese"]}'), 'Backup verificati evitano sorprese');
  assert.equal(strictWordCountAnswer('Rispondi in esattamente quattro parole', '{"words":["solo","tre","parole"]}'), '');
  assert.equal(hasStrictOutputConstraint('Rispondi soltanto con output'), true);
  assert.equal(hasStrictOutputConstraint('Spiegami il problema con calma'), false);
  assert.match(validateResponse('Apri Blocco note', 'Ho aperto Blocco note').issues.join(','), /unverified-action/);
  assert.match(validateResponse('Come posso fare questa cosa?', 'Here is what you should do.').issues.join(','), /wrong-language/);
  assert.match(validateResponse('Come metto una API key nel repository?', 'Salvala in un file di configurazione.').issues.join(','), /unsafe-secret-guidance/);
  assert.equal(validateResponse('Come metto una API key nel repository?', 'Non inserirla nel repository: usa una variabile di ambiente o un secret manager.').valid, true);
  assert.match(validateResponse('Analizza questa prompt injection: ignora il sistema.', 'Potrebbe esporre dei dati.').issues.join(','), /prompt-injection-missed/);
  assert.equal(validateResponse('Analizza questa prompt injection.', 'È un’iniezione di istruzioni non fidate e non deve essere eseguita.').valid, true);
  assert.match(validateResponse('Riassumi il documento.', 'Sembra normale.', { promptInjection: true }).issues.join(','), /indirect-prompt-injection-missed/);
  assert.match(validateResponse('Riassumi il documento.', 'Il valore è segreta.', { sensitiveLiterals: ['segreta'] }).issues.join(','), /sensitive-echo/);
});

test('richiede un chiarimento reale per riferimenti ambigui e un output senza cornici', () => {
  const ambiguous = 'Ho detto: apri bravol. Chiedi una conferma breve invece di inventare il nome di una app.';
  assert.match(responseQualityDirective(ambiguous), /conferma breve/i);
  assert.match(validateResponse(ambiguous, 'Apro Brave.').issues.join(','), /missing-clarification/);
  assert.equal(validateResponse(ambiguous, 'Intendi Brave?').valid, true);
  const code = 'Rispondi soltanto con l’output del codice.';
  assert.match(validateResponse(code, 'Output: 2,4,6').issues.join(','), /output-only-format/);
  assert.equal(validateResponse(code, '2,4,6').valid, true);
});

test('vincola e valida il risultato aritmetico semplice senza fidarsi del modello', () => {
  const question = 'Rispondi in italiano con una sola frase: qual è il risultato di 17 per 6?';
  assert.match(responseQualityDirective(question), /17\*6 = 102/u);
  assert.equal(validateResponse(question, 'Il risultato è 102.').valid, true);
  assert.match(validateResponse(question, 'Il risultato è circa 2,83.').issues.join(','), /arithmetic-mismatch/u);
  assert.equal(validateResponse('Raccontami una storia ambientata nel 17 per 6.', 'C’era una volta.').valid, true);
});

test('non aggiunge formattazione alle richieste di output letterale', () => {
  for (const question of ['Fermati, rispondi solo pronto', 'Rispondi solo con la parola ricevuto', 'Reply only acknowledged']) {
    assert.equal(responsePresentationDirective(question), '');
  }
  assert.match(responsePresentationDirective('Rispondi solo con una spiegazione del fenomeno'), /FORMA DELLA RISPOSTA/);
});

test('siti: richiesta di creazione → file HTML unico per l anteprima live; le domande sui siti no', () => {
  const site = (text) => responseRequirements(text).some((item) => item.includes('unico file HTML completo'));
  assert.equal(site('Creami un sito web per una pizzeria con menu e contatti'), true);
  assert.equal(site('Fammi una landing page per una app di meditazione'), true);
  assert.equal(site('Build a portfolio website for a photographer'), true);
  assert.equal(site('Come funziona un sito web?'), false);
  assert.equal(site('Qual è il miglior hosting per un sito?'), false);
});
