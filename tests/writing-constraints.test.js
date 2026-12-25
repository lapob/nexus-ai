/**
 * @module tests/writing-constraints
 * @description Vincoli di scrittura misurati sul testo finito e nuovi tentativi guidati dal difetto.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { writingConstraints, brokenConstraints, tidyStrictOutput, satisfyConstraints } = require('../src/application/writing-constraints');

const broken = (question, answer) => brokenConstraints(writingConstraints(question), answer);

test('ogni vincolo si riconosce, si misura e dice che cosa non torna', () => {
  for (const [question, good, bad, reason] of [
    ['Scrivi una frase di esattamente 6 parole sul mare', 'Il mare d’inverno respira molto piano.', 'Il mare respira.', /parole sono 3/],
    ['Spiega cos’è un buco nero in non più di 5 parole', 'Una stella crollata, invisibile.', 'Una stella crollata su sé stessa.', /parole sono 6/],
    ['Scrivi tre frasi sul caffè; ogni frase deve iniziare con la lettera S.', 'Sale il profumo. Scende la tazza. Sorrido.', 'Sale il profumo. La tazza scende. Sorrido.', /La tazza/],
    ['Scrivi una frase senza mai usare la lettera «e», almeno 4 parole', 'Il gatto dorm\u00ec tranquillo.', 'Il cane dorme qui.', /cane, dorme/],
    ['Descrivi la luna in esattamente due frasi, senza usare la parola «notte».', 'Brilla alta. Guida le maree.', 'Brilla di notte. Guida le maree.', /notte/],
    ['Scrivi un messaggio di scuse, massimo 10 parole, con la parola «rimborso».', 'Ci scusiamo: il rimborso arriva oggi.', 'Ci scusiamo del ritardo.', /manca «rimborso»/],
    ['Scrivi un acrostico della parola SOLE', 'Splende\nOgni\nLume\nEterno', 'Splende\nLume\nOgni\nEterno', /SLOE/],
    ['Rispondi solo con un oggetto JSON con il titolo', '{"titolo":"Roma"}', 'Ecco: {"titolo":"Roma"}', /JSON/]
  ]) { assert.deepEqual(broken(question, good), [], question); assert.match(broken(question, bad).join(), reason, question); }
});

test('domande normali e documenti incollati non hanno vincoli', () => {
  for (const question of ['Come si scrive una frase?', 'Traduci: «scrivi tre»', 'Scrivi una funzione che restituisce JSON', 'Spiegami il caffè', `Riassumi:\n${'esattamente 5 parole '.repeat(120)}`]) assert.deepEqual(writingConstraints(question), [], question);
});

test('il JSON in un blocco di codice si libera senza richiamare il modello', () => {
  const fenced = '```json\n{"a":1}\n```';
  assert.equal(tidyStrictOutput('Rispondi solo con JSON', fenced), '{"a":1}');
  assert.equal(tidyStrictOutput('Mostrami un esempio di JSON', fenced), fenced);
});

test('riprova con il difetto misurato, si ferma appena torna e non inventa un successo', async () => {
  const question = 'Scrivi una frase di esattamente 4 parole';
  const seen = [];
  const answers = ['Due parole', 'Adesso sono quattro parole'];
  const result = await satisfyConstraints({ question, answer: 'Una', messages: [], generate: async (messages) => { seen.push(messages.at(-1).content); return answers[seen.length - 1]; } });
  assert.equal(result, 'Adesso sono quattro parole');
  assert.equal(seen.length, 2);
  assert.match(seen[1], /le parole sono 2/);
  assert.equal(await satisfyConstraints({ question, answer: 'Una', messages: [], generate: async () => 'Mai giusta' }), '');
  assert.equal(await satisfyConstraints({ question: 'Ciao', answer: 'Ciao!', messages: [], generate: () => assert.fail('nessuna chiamata inutile') }), 'Ciao!');
});
