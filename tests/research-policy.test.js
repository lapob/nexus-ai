const test = require('node:test');
const assert = require('node:assert/strict');
const { researchIntent, webResearchPolicy } = require('../src/research/research-policy');

test('la ricerca parte da sola quando il web risponde meglio della memoria', () => {
  for (const question of ['Chi è Ada Lovelace?', 'Cos’è Home Assistant?', 'Parlami di Matera', 'Chi ha fondato Olivetti?', 'Quanto costa un biglietto per gli Uffizi?', 'Conviene comprare una RX 9070 XT?', 'Quali sono i migliori smartphone sotto i 400 euro?',
    'A che ora apre il Colosseo?', 'Recensioni della Fiat Grande Panda', 'Quando esce il prossimo film di Nolan?', 'Quanti abitanti ha Prato?', 'Chi ha vinto il Festival di Sanremo 2026?', 'Dove posso vedere Dune in streaming?', 'Who is Grace Hopper?', 'How much is a ticket to the Louvre?', 'Vorrei sapere quanto costa una Vespa']) {
    const policy = webResearchPolicy({ question });
    assert.notEqual(policy.level, 'none', question);
  }
  // Senza fonti risponde comunque il modello.
  assert.equal(webResearchPolicy({ question: 'Chi è Ada Lovelace?' }).level, 'preferred');
  for (const question of ['Spiegami la fotosintesi', 'Cos’è una derivata?', 'Che cos’è l’amore?', 'Scrivi una poesia su Roma', 'Traduci: chi è Mario?', 'Come stai?', 'Se una maglia costa 40 euro con lo sconto del 25%, quanto costa?', 'Quanto costa in tutto se compro 3 mele da 2 euro?',
    'Inventa una storia ambientata nel 2030', 'Che giorno della settimana sarà il 17 ottobre 2031?', 'Come si cuoce il riso?', 'Mio zio si chiama Mario, chi è Mario per me?', 'Correggi questa frase: quando esce il sole', 'Dammi tre idee per una cena', 'Scrivi una funzione che ordina una lista', 'Quante lettere ha la parola nave?', 'Mi sento giù, cosa faccio?', 'Quanto fa 2027 per 3?',
    'Qual è la differenza tra tcp e udp?', 'Come si dice cane in francese?']) assert.equal(webResearchPolicy({ question }).level, 'none', question);
});

test('richiede il web per richieste esplicite e informazioni temporali', () => {
  assert.equal(webResearchPolicy({ question: 'Cerca sul web le ultime novità sui modelli', mode: 'deep' }).level, 'required');
  assert.equal(webResearchPolicy({ question: 'Chi è il CEO attuale della società?', mode: 'fast' }).reason, 'time-sensitive');
  assert.equal(webResearchPolicy({ question: 'Qual è il risultato sportivo della partita di oggi?' }).reason, 'time-sensitive');
  assert.equal(researchIntent('Verifica le fonti online').explicit, true);
  assert.equal(webResearchPolicy({ question: 'Spiegalo con una fonte web affidabile' }).level, 'required');
});

test('non rallenta domande stabili o operazioni locali', () => {
  assert.equal(webResearchPolicy({ question: 'Spiegami il teorema di Pitagora' }).level, 'none');
  assert.equal(webResearchPolicy({ question: 'Rispondi soltanto con il risultato numerico di 17 per 19.' }).level, 'none');
  assert.equal(webResearchPolicy({ question: 'Modifica questo file del progetto', workspaceActive: true }).reason, 'local-context');
  assert.equal(webResearchPolicy({ question: 'Spiega come organizzare un piccolo progetto software. Concludi con FINE VERIFICA.' }).level, 'none');
  assert.equal(webResearchPolicy({ question: 'Verifica il risultato di 17 per 19' }).level, 'none');
  assert.equal(webResearchPolicy({ question: 'Controlla questo ragionamento matematico' }).level, 'none');
  assert.equal(webResearchPolicy({ question: 'Verifica online questa informazione' }).level, 'required');
});

test('non invia sul web richieste che contengono segreti o percorsi locali', () => {
  assert.equal(webResearchPolicy({ question: 'Cerca C:\\Users\\utente\\segreto.txt sul web' }).reason, 'privacy-boundary');
  assert.equal(webResearchPolicy({ question: 'Verifica api_key=supersegreto123456 online' }).reason, 'privacy-boundary');
});

test('le priorità personali di oggi non richiedono una ricerca pubblica', () => {
  for (const question of [
    'Ho poco tempo: aiutami a organizzare tre priorità per oggi. Prima fammi una sola domanda utile.',
    'Help me plan my priorities today. Ask me one question first.',
    'Organizza la mia agenda di oggi'
  ]) assert.equal(webResearchPolicy({ question }).level, 'none', question);
  for (const question of [
    'Organizza la giornata considerando il meteo di oggi a Roma',
    'Plan my day around the latest weather forecast',
    'Cerca online come organizzare le priorità di oggi',
    'Pianifica il viaggio considerando gli scioperi di oggi'
  ]) assert.equal(webResearchPolicy({ question }).level, 'required', question);
});

test('unire due rami non chiede il web, nemmeno se le parti parlano di oggi o di citazioni', () => {
  const question = 'Unisci in una risposta sola le parti qui sotto, scelte da due risposte alla stessa domanda.\n\nLascia identiche le citazioni come [1].\n\nDomanda: che prezzo ha oggi?';
  assert.deepEqual([webResearchPolicy({ question, mode: 'deep' }).level, webResearchPolicy({ question }).reason], ['none', 'provided-text']);
});
