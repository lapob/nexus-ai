const test = require('node:test');
const assert = require('node:assert/strict');
const { webResearchPolicy } = require('../src/research/research-policy');

test('chi racconta di sé non viene scambiato per una ricerca', () => {
  for (const question of ['Oggi ho avuto una giornata pesantissima, il capo mi ha sgridato davanti a tutti.', 'Adesso sono stanco morto', 'Ok, adesso puoi parlare normalmente.', 'Ieri ho vinto la partita e oggi mi fa male tutto', 'Oggi mi sento un po’ giù', 'Cosa mi consigli di cucinare oggi?', 'L’ultimo libro che ho letto era noioso', 'Oggi sono andato al mare con i miei'])
    assert.equal(webResearchPolicy({ question }).level, 'none', question);
  for (const question of ['Che tempo fa domani a Milano?', 'Che tempo fa, domani a Milano!', 'Domani pioverà a Roma?', 'Mi dici il prezzo attuale del gas?', 'Dimmi il meteo di oggi', 'Voglio sapere le ultime notizie', 'Chi è l’attuale presidente della Francia?', 'Cosa è successo oggi nel mondo?', 'Mi racconti che cosa è successo oggi?', 'Cercami sul web un regalo per mia sorella'])
    assert.notEqual(webResearchPolicy({ question }).level, 'none', question);
});