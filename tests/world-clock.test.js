const test = require('node:test');
const assert = require('node:assert/strict');
const { worldClock } = require('../src/shared/world-clock');
const { withCalendar } = require('../src/shared/coming-days');
const { cleanImagePrompt } = require('../src/ai/image-prompt');
const winter = { now: new Date('2026-12-31T14:00:00Z'), timeZone: 'Europe/Rome' }, summer = { now: new Date('2026-07-01T13:00:00Z'), timeZone: 'Europe/Rome' };

test('le ore delle altre città vengono dal sistema, ora legale compresa', () => {
  assert.match(worldClock('che ore sono a Tokyo se qui sono le 15?', winter), /Tokyo: adesso giovedì (?:alle ore )?23:00, 8 ore avanti/);
  assert.match(worldClock('che ore sono a Tokyo?', summer), /22:00, 7 ore avanti/);
  assert.match(worldClock('Che ora è a New York e a Mumbai?', winter), /New York: [^;]*6 ore indietro[\s\S]*Mumbai: [^;]*4 ore e 30 minuti avanti/);
  assert.match(worldClock('che ora è a Parigi', winter), /la stessa ora di qui/);
  for (const other of ['Parlami di Tokyo', 'che ore sono?', 'a che ora parte il treno per Milano?']) assert.equal(worldClock(other, winter), '', other);
  assert.match(withCalendar('che ore sono a Tokyo?', winter), /^che ore sono a Tokyo\?\n\nORE NEL MONDO/);
});

test('un numero perso nella traduzione rimanda alle parole di chi ha chiesto', () => {
  const asked = 'tre mele verdi e due pere su un tavolo bianco';
  assert.equal(cleanImagePrompt('A realistic photograph of two green apples and two pears on a white table.', asked), asked);
  assert.match(cleanImagePrompt('A realistic photograph of three green apples and two pears on a white table.', asked), /^A realistic/);
  assert.match(cleanImagePrompt('A realistic photograph of 5 red cars parked in a row.', '5 auto rosse'), /^A realistic/);
  assert.match(cleanImagePrompt('A portrait of you smiling in the sun.', 'sei bellissima, un ritratto'), /^A portrait/);
});