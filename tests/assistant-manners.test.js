const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// Le stesse regole dell'app, lette dal suo sorgente: quanto silenzio basta prima di rispondere.
const source = fs.readFileSync(path.join(__dirname, '../android/shared-console/src/main/java/local/nexus/console/AssistantManners.java'), 'utf8');
const rule = (name) => new RegExp(JSON.parse(`"${new RegExp(`Pattern ${name} = Pattern\\.compile\\("(.*)"\\);`, 'u').exec(source)[1]}"`), 'u');
const [HUSH, NODS, HANGS, OPENS, WHOLE] = ['HUSH', 'NODS', 'HANGS', 'OPENS', 'WHOLE'].map(rule);

test('chi non ha finito il pensiero viene aspettato, chi ha detto tutto riceve subito', () => {
  for (const heard of ['vorrei', 'metti la musica più', 'ricordami di', 'apri il']) assert.match(heard, HANGS);
  for (const heard of ['se domani piove', 'allora se arrivo tardi', 'siccome sono stanco']) assert.match(heard, OPENS);
  assert.doesNotMatch('se domani piove, ricordami l’ombrello', OPENS);
  for (const heard of ['sì.', 'va bene, grazie.', 'no', 'procedi pure']) assert.match(heard, WHOLE);
  for (const heard of ['apri spotify', 'ho visto laura', 'com’è andata la partita']) { assert.doesNotMatch(heard, HANGS); assert.doesNotMatch(heard, OPENS); assert.doesNotMatch(heard, WHOLE); }
});

test('«basta» lo ferma, un cenno no, e il nome è quello del prodotto', () => {
  for (const heard of ['basta così', 'nexus, basta', 'ok stop']) assert.match(heard, HUSH);
  assert.doesNotMatch('assistant basta', HUSH);
  assert.match('mh mh, certo', NODS);
  assert.doesNotMatch('certo che no', NODS);
});