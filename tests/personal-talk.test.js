const test = require('node:test');
const assert = require('node:assert/strict');
const { continuedQuestion, webResearchPolicy } = require('../src/research/research-policy');

test('chi racconta di sé non viene scambiato per una ricerca', () => {
  for (const question of ['Oggi ho avuto una giornata pesantissima, il capo mi ha sgridato davanti a tutti.', 'Adesso sono stanco morto', 'Ok, adesso puoi parlare normalmente.', 'Ieri ho vinto la partita e oggi mi fa male tutto', 'Oggi mi sento un po’ giù', 'Cosa mi consigli di cucinare oggi?', 'L’ultimo libro che ho letto era noioso', 'Oggi sono andato al mare con i miei'])
    assert.equal(webResearchPolicy({ question }).level, 'none', question);
  for (const question of ['Che tempo fa domani a Milano?', 'Che tempo fa, domani a Milano!', 'Domani pioverà a Roma?', 'Mi dici il prezzo attuale del gas?', 'Dimmi il meteo di oggi', 'Voglio sapere le ultime notizie', 'Chi è l’attuale presidente della Francia?', 'Cosa è successo oggi nel mondo?', 'Mi racconti che cosa è successo oggi?', 'Cercami sul web un regalo per mia sorella'])
    assert.notEqual(webResearchPolicy({ question }).level, 'none', question);
});
test('un saluto non fa partire una ricerca, una notizia sì', () => {
  for (const question of ['Buongiorno Nexus, come va oggi?', 'Come stai oggi?', 'Che si dice oggi?', 'Cosa facciamo oggi?', 'Sei pronto oggi?', 'Ti senti bene adesso?', 'E adesso?'])
    assert.equal(webResearchPolicy({ question }).level, 'none', question);
  for (const question of ['Come sta il Milan oggi?', 'Quanto costa oggi la benzina?', 'Che è successo oggi?'])
    assert.equal(webResearchPolicy({ question }).level, 'required', question);
});

test('«e a Roma?» continua la domanda sul meteo; il resto resta com’è', () => {
  const history = [{ role: 'user', content: '[lunedì 28 dicembre]\nChe tempo fa domani a Bologna?' }, { role: 'assistant', content: 'Sole.' }];
  assert.equal(continuedQuestion('E a Reggio Emilia?', history), 'Che tempo fa domani a Reggio Emilia?');
  assert.equal(continuedQuestion('E dopodomani?', history), 'Che tempo fa dopodomani a Bologna?');
  assert.equal(continuedQuestion('E a Napoli sabato?', history), 'Che tempo fa sabato a Napoli?');
  for (const question of ['E poi?', 'E mio fratello?', 'Grazie']) assert.equal(continuedQuestion(question, history), question);
  assert.equal(continuedQuestion('E a Roma?', [{ role: 'user', content: 'Sono stato a Bologna' }]), 'E a Roma?');
});
