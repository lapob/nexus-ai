const assert = require('node:assert/strict');
const test = require('node:test');
const { webResearchPolicy } = require('../src/research/research-policy');
const { visibleThought } = require('../src/application/thought-stream');

test('ciò che succede nel mondo si cerca anche senza dire «cerca»', () => {
  for (const question of [
    'Che partite di Serie A ci sono nella prossima giornata?',
    'Quando è la prossima partita della Juventus?',
    'Com’è finita Inter-Milan?',
    'Come ha fatto la Ferrari ieri?',
    'Chi ha vinto Sanremo?',
    'chi ha vinto il gran premio',
    'Che film ci sono al cinema?',
    'Cosa c’è stasera in tv?',
    'ci sono concerti a Milano questo weekend?',
    'eventi a Bologna sabato',
    'C’è sciopero dei treni domani?',
    'quando inizia la champions league',
    'a quanto sta il bitcoin?',
    'quanto sta l’euro dollaro',
    'è morto qualcuno di famoso?',
    'c’è stato un terremoto?',
    'che ristoranti ci sono vicino a Pisa',
    'mi consigli un hotel a Firenze',
    'quando sono i saldi?',
    'quando scade il 730?',
    'qual è il telefono migliore da comprare?',
    'chi gioca stasera?',
    'il treno per Roma delle 9 è in ritardo?',
    'quanto è alto il debito italiano',
    'quando esce GTA 6?',
    'prossimo concerto dei Coldplay',
    'a che ora gioca la Roma?',
    'dove vedere la partita',
    'next Champions League match?',
    'who won the super bowl?'
  ]) assert.notEqual(webResearchPolicy({ question }).level, 'none', question);
});

test('chiacchiere, conti e testi da scrivere non aprono il web', () => {
  for (const question of [
    'ciao',
    'quanto fa 17 per 23?',
    'raccontami una barzelletta',
    'ho vinto la partita con gli amici',
    'come si cucina la carbonara?',
    'la prossima volta scrivi più corto',
    'scrivi una poesia sul mare',
    'come funziona un frigorifero?',
    'ho un concerto domani e sono agitato',
    'nella prossima risposta usa una tabella',
    'spiegami le frazioni',
    'come finisce I promessi sposi?',
    'chi ha ragione tra noi due?',
    'mi consigli un film?',
    'voglio imparare a suonare',
    'quale gioco di carte mi insegni?',
    'il gatto è in ritardo sul vaccino, che faccio?',
    'nel prossimo paragrafo parla di cani',
    'ti va di giocare?',
    'chi ha vinto la nostra partita a tris?'
  ]) assert.equal(webResearchPolicy({ question }).level, 'none', question);
});

test('il pensiero mostrato non parla delle quinte', () => {
  for (const line of ['However, usually, in these types of prompts, I must state it', 'Internal thought process must be in Italian']) assert.equal(visibleThought(line), '');
  assert.equal(visibleThought('- 36 uova meno 7 fa 29'), '36 uova meno 7 fa 29');
});
