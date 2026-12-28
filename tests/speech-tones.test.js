const test = require('node:test');
const assert = require('node:assert/strict');
const { TONES, createToneTrack, withoutTones } = require('../src/voice/speech-tones');

test('il tono si sente e non si legge, anche se il segno arriva a pezzi', () => {
  const track = createToneTrack();
  const seen = ['[gi', 'oia', '] Ma è ', 'fantastico, ce l’hai fatta!', ' E poi? [', 'curioso] Raccontami tutto.'].map((token) => track.feed(token)).join('') + track.feed('', true);
  assert.equal(seen, 'Ma è fantastico, ce l’hai fatta! E poi? Raccontami tutto.');
  assert.equal(track.toneOf('Ma è fantastico, ce l’hai fatta!'), 'joyful');
  assert.equal(track.toneOf('E poi?'), 'joyful');
  assert.equal(track.toneOf('Raccontami tutto.'), 'curious');
  assert.equal(track.toneOf('Apro Brave.'), '', 'una frase che non era nella risposta non prende il tono di un’altra');
});

test('un tono sconosciuto sparisce, le parentesi vere restano, e l’emozione non dura per sempre', () => {
  assert.equal(withoutTones('[sospiro] Va bene. Vedi la nota [1] e a[0].'), 'Va bene. Vedi la nota [1] e a[0].');
  assert.equal(withoutTones('Finisce con ['), 'Finisce con [');
  const track = createToneTrack();
  track.feed(`[triste] Mi dispiace. ${'Parole tranquille di seguito. '.repeat(12)}Ultima frase qui.`, true);
  assert.equal(track.toneOf('Mi dispiace.'), 'sad');
  assert.equal(track.toneOf('Ultima frase qui.'), '');
  for (const word of ['felice', 'curiosità', 'sorpreso', 'dispiaciuto', 'rassicurante', 'scherzoso', 'sussurrato']) { const one = createToneTrack(); one.feed(`[${word}] Ecco qua.`, true); assert.ok(TONES[one.toneOf('Ecco qua.')], word); }
});