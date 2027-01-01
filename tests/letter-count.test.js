const assert = require('node:assert/strict');
const test = require('node:test');
const { letterCount } = require('../src/shared/letter-count');
const { withCalendar } = require('../src/shared/coming-days');

test('le lettere di una parola le conta il sistema', () => {
  assert.match(letterCount('Quante r ci sono in "ramarro"?'), /r: 3/);
  assert.match(letterCount('quante volte compare la s nella parola assessore?'), /s: 4/);
  assert.match(letterCount('scrivi “zucchero” al contrario'), /al contrario orehccuz/);
  assert.match(letterCount('quante lettere ha precipitevolissimevolmente?'), /26 lettere/);
  const once = withCalendar('quante lettere ha casa?');
  assert.equal(withCalendar(once), once);
});

test('le altre domande restano come sono scritte', () => {
  for (const question of ['quante volte devo innaffiare il basilico?', 'scrivi una lettera di scuse', 'quante persone vivono in Italia?', 'quanti e quali pianeti ci sono?', '']) assert.equal(letterCount(question), '', question);
});
