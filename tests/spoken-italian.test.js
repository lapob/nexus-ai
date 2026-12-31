const test = require('node:test');
const assert = require('node:assert/strict');
const { integerWords, spokenItalian } = require('../src/voice/spoken-italian');

test('i numeri si dicono come in italiano', () => {
  for (const [value, words] of [[0, 'zero'], [21, 'ventuno'], [23, 'ventitré'], [28, 'ventotto'], [81, 'ottantuno'], [100, 'cento'], [108, 'centootto'], [360, 'trecentosessanta'], [1000, 'mille'], [1250, 'milleduecentocinquanta'],
    [2027, 'duemilaventisette'], [23000, 'ventitremila'], [1_000_000, 'un milione'], [2_500_000, 'due milioni cinquecentomila']]) assert.equal(integerWords(value), words);
});

test('orari, date, prezzi, misure e versioni diventano parole', () => {
  for (const [written, spoken] of [
    ['Sono le 9:30, ci sono 12,5 gradi e il processore è al 45%.', 'Sono le nove e trenta, ci sono dodici virgola cinque gradi e il processore è al quarantacinque per cento.'],
    ['Alle 18:05 o alle 7:00.', 'Alle diciotto e cinque o alle sette.'],
    ['Costa 1.250 € e lo sconto è del 20%, paghi 1.000 euro.', 'Costa milleduecentocinquanta euro e lo sconto è del venti per cento, paghi mille euro.'],
    ['Sono 12,50€, non 0,99 €.', 'Sono dodici euro e cinquanta, non novantanove centesimi.'],
    ['Il 3/1/2027 o il 1/2, in via Mazzini 24.', 'Il tre gennaio duemilaventisette o il primo febbraio, in via Mazzini ventiquattro.'],
    ['La GPU è a 62 °C, hai 8 GB liberi su 16GB.', 'La GPU è a sessantadue gradi, hai otto gigabyte liberi su sedici gigabyte.'],
    ['La versione 1.136.0 è pronta.', 'La versione uno punto centotrentasei punto zero è pronta.'],
    ['Domani tra -3 e 4 gradi, vento a 30 km/h.', 'Domani tra meno tre e quattro gradi, vento a trenta chilometri all’ora.'],
    ['Manca 1 ora, poi 1 minuto; il 1 maggio.', 'Manca un’ora, poi un minuto; il primo maggio.'],
    ['12 x 4 = 48', 'dodici per quattro uguale quarantotto'],
    ['Chiama lo 0512345678.', 'Chiama lo zero cinque uno due tre quattro cinque sei sette otto.'],
    ['Costa 3.5 volte tanto, circa ~10 volte.', 'Costa tre punto cinque volte tanto, circa dieci volte.'],
    ['Pane, latte ecc.', 'Pane, latte eccetera.']
  ]) assert.equal(spokenItalian(written), spoken);
});

test('ciò che non è un numero da leggere resta com’è', () => {
  for (const text of ['Ciao, come stai?', 'Apri il file H264 e l’MP3.', 'La RTX5080 costa.']) assert.equal(spokenItalian(text), text);
});