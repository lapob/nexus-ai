const test = require('node:test');
const assert = require('node:assert/strict');
const { webResearchPolicy, isClockQuestion } = require('../src/research/research-policy');
const { deterministicUtilityReply } = require('../src/application/instant-utility');

const NOW = new Date('2026-11-07T09:15:00+01:00');

test('domande sull’orologio non richiedono il web', () => {
  for (const question of [
    'Che giorno è oggi?', 'Rispondi in una frase: che giorno è oggi?', 'Che ore sono adesso?',
    'Quanti giorni mancano a Natale?', 'Che giorno della settimana è oggi?', 'What day is today?'
  ]) {
    assert.equal(isClockQuestion(question), true, question);
    assert.equal(webResearchPolicy({ question }).level, 'none', question);
  }
});

test('notizie, meteo e fatti pubblici di oggi richiedono ancora fonti aggiornate', () => {
  for (const question of ['Che tempo fa oggi a Roma?', 'Notizie di oggi sull’economia', 'Che giorno è oggi lo sciopero dei treni?', 'Qual è il prezzo attuale del bitcoin?', 'Cerca online che giorno è la finale']) {
    assert.equal(webResearchPolicy({ question }).level, 'required', question);
  }
});

test('risposta istantanea dall’orologio anche con una breve istruzione di forma', () => {
  assert.match(deterministicUtilityReply('Che giorno è oggi?', NOW), /^Oggi è sabato 7 novembre 2026\.$/);
  assert.match(deterministicUtilityReply('Rispondi in una frase: che giorno è oggi?', NOW), /sabato 7 novembre 2026/);
  assert.match(deterministicUtilityReply('Qual è la data di oggi?', NOW), /7 novembre 2026/);
  assert.match(deterministicUtilityReply('What day is today?', NOW), /Saturday, November 7, 2026/);
  assert.equal(deterministicUtilityReply('Rispondi in una frase: perché il cielo è blu?', NOW), null);
  assert.equal(deterministicUtilityReply('Che giorno è il tuo compleanno?', NOW), null);
});

test('conteggio dei giorni calcolato: festività, date esplicite, anno successivo e oggi', () => {
  // Caso reale dal vivo: il modello diceva 79 giorni a Capodanno il 7 novembre.
  assert.equal(deterministicUtilityReply('E quanti giorni mancano a Capodanno?', NOW), 'Mancano 55 giorni a Capodanno.');
  assert.equal(deterministicUtilityReply('Quanti giorni mancano a Natale?', NOW), 'Mancano 48 giorni a Natale.');
  assert.equal(deterministicUtilityReply('quanti giorni mancano al 15 marzo?', NOW), 'Mancano 128 giorni al 15 marzo.');
  assert.equal(deterministicUtilityReply("Quanti giorni mancano all'8 marzo?", NOW), "Mancano 121 giorni all'8 marzo.");
  assert.equal(deterministicUtilityReply('Quanti giorni mancano alla vigilia di Natale?', NOW), 'Mancano 47 giorni alla Vigilia di Natale.');
  assert.equal(deterministicUtilityReply("Quanti giorni mancano all'Epifania?", NOW), "Mancano 60 giorni all'Epifania.");
  assert.equal(deterministicUtilityReply('Quanti giorni mancano al 7 novembre?', NOW), 'Il 7 novembre è oggi.');
  assert.equal(deterministicUtilityReply('Quanti giorni mancano al 1 gennaio 2026?', NOW), 'Il 1 gennaio 2026 è già passato da 310 giorni.');
  assert.equal(deterministicUtilityReply('Tra quanti giorni è Ferragosto?', NOW), 'Mancano 281 giorni a Ferragosto.');
  assert.equal(deterministicUtilityReply('Quanti giorni mancano al 31 febbraio?', NOW), null);
  assert.equal(deterministicUtilityReply('Quanti giorni mancano al mio esame?', NOW), null);
});

test('le istruzioni di sistema contengono data e ora correnti', () => {
  const { currentDateDirective, buildSystemPrompt } = require('../src/application/register-ipc');
  assert.match(currentDateDirective(NOW), /DATA E ORA CORRENTI: .*2026/);
  assert.match(buildSystemPrompt({}, [], [], NOW), /DATA E ORA CORRENTI: .*novembre 2026/);
});

test('il calendario conta i giorni anche a cavallo dell’anno, del mese e dell’ora legale', () => {
  const { comingDays } = require('../src/shared/coming-days');
  const end = comingDays(new Date('2026-12-29T22:30:00+01:00'), 'Europe/Rome');
  assert.match(end, /domani mercoledì 30 dicembre 2026; dopodomani giovedì 31 dicembre 2026; tra 3 giorni venerdì 1 gennaio 2027; tra 4 giorni sabato 2 gennaio 2027/);
  assert.match(end, /tra 14 giorni martedì 12 gennaio 2027\. Passati: ieri lunedì 28 dicembre 2026; .*7 giorni fa martedì 22 dicembre 2026\.$/);
  // Poco dopo mezzanotte a Roma è ancora il giorno prima altrove; il 28 marzo 2027 dura 23 ore.
  assert.match(comingDays(new Date('2027-03-27T00:10:00+01:00'), 'Europe/Rome'), /domani domenica 28 marzo 2027; dopodomani lunedì 29 marzo 2027; tra 3 giorni martedì 30 marzo 2027/);
});

test('il calendario accompagna la domanda solo se parla di giorni, e una volta sola', () => {
  const { withCalendar } = require('../src/shared/coming-days');
  for (const said of ['Ricordami di chiamare Luca sabato prossimo', 'Tra una settimana parto', 'Che giorno era ieri?', 'Meet me on Friday']) {
    const dated = withCalendar(said);
    assert.ok(dated.startsWith(said + '\n\nCALENDARIO'), said);
    assert.equal(withCalendar(dated), dated);
  }
  for (const said of ['Scrivi una poesia sul mare', 'Il giornalista ha scritto un articolo', '']) assert.equal(withCalendar(said), said);
  assert.equal(withCalendar('testo lungo che parla di lunedì', { question: 'Riassumi' }), 'testo lungo che parla di lunedì');
});
