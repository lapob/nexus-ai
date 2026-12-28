const test = require('node:test');
const assert = require('node:assert/strict');
const { createSafeAnswerStream } = require('../src/application/safe-answer-stream');
const { enforcePublicCitationUrls } = require('../src/research/research-orchestrator');
const { secureModelOutput } = require('../src/application/prompt-security');

const sources = [{ title: 'Meteo', url: 'https://meteo.example/roma' }];
const run = (text, size, security = { hasUntrustedContent: true }) => {
  const parts = [], stream = createSafeAnswerStream({ publish: (part) => parts.push(part), clean: (part) => enforcePublicCitationUrls(secureModelOutput(part, security).text, sources).text });
  for (let at = 0; at < text.length; at += size) stream.push(text.slice(at, at + size));
  stream.end();
  return parts;
};

test('la risposta con fonti esce subito, e i collegamenti solo interi e controllati', () => {
  const text = 'A Roma piove [Meteo](https://meteo.example/roma) fino a sera, poi [Falso](https://male.example/x) schiarisce. Vedi https://male.example/y oggi.\n- uno\n- due [nota a parte] fine.';
  const whole = enforcePublicCitationUrls(text, sources).text;
  for (const size of [1, 2, 3, 7, 40]) {
    const parts = run(text, size);
    assert.equal(parts.join(''), whole, `pezzi da ${size}`);
    assert.ok(parts.every((part) => !part.includes('male.example')), 'un indirizzo non verificato non si vede nemmeno per un attimo');
  }
  assert.equal(run(text, 1)[0], 'A ', 'la prima parola non aspetta');
});

test('un valore riservato non esce nemmeno a metà', () => {
  const key = ['-----BEGIN', ' PRIVATE KEY-----\nabc def\nghi\n-----END', ' PRIVATE KEY-----'].join('');
  for (const size of [1, 4]) {
    const parts = run(`La password: segretissima99 non si dice. client secret = altro1234 ok. ${key} fine.`, size).join('');
    assert.doesNotMatch(parts, /segretissima|altro1234|abc def/);
    assert.match(parts, /fine\.$/);
  }
});