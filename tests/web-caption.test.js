import test from 'node:test';
import assert from 'node:assert/strict';
import { captionAt, DEFAULT_CHARS_PER_SECOND, splitSentences } from '../web/src/caption.ts';
import { readFocus, writeFocus } from '../web/src/focus.ts';

test('splitSentences keeps order and character offsets', () => {
  const text = 'Ciao! Come stai? Oggi piove. Fine';
  const sentences = splitSentences(text);
  assert.deepEqual(sentences.map((s) => s.text), ['Ciao!', 'Come stai?', 'Oggi piove.', 'Fine']);
  for (const sentence of sentences) assert.equal(text.slice(sentence.start, sentence.end), sentence.text);
});

test('splitSentences breaks very long sentences near commas', () => {
  const long = Array.from({ length: 30 }, (_, i) => `parola${i}`).join(', ') + '.';
  const parts = splitSentences(long, 80);
  assert.ok(parts.length > 1);
  for (const part of parts) assert.ok(part.text.length <= 80, part.text);
  assert.equal(parts.map((p) => p.text).join(' ').replace(/\s+/g, ' '), long);
});

test('captionAt follows the default rate until synthesis is complete, then the measured one', () => {
  const sentences = splitSentences('Prima frase breve. Seconda frase un po più lunga della prima.');
  assert.equal(captionAt(sentences, 0, null).index, 0);
  assert.equal(captionAt(sentences, 0, null).spoken, 0);
  const afterFirst = (sentences[0].end + 1) / DEFAULT_CHARS_PER_SECOND;
  assert.equal(captionAt(sentences, afterFirst, null).index, 1);
  // Measured: the whole text lasts 10 s, so at 9.9 s we are in the last sentence and at 10 s it is complete.
  assert.equal(captionAt(sentences, 9.9, 10).index, 1);
  const end = captionAt(sentences, 12, 10);
  assert.equal(end.index, 1);
  assert.equal(end.spoken, sentences[1].text.length);
  assert.equal(captionAt([], 1, null), null);
});

test('focus mode is remembered per device and tolerates missing storage', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(readFocus(storage), false);
  writeFocus(true, storage);
  assert.equal(readFocus(storage), true);
  writeFocus(false, storage);
  assert.equal(readFocus(storage), false);
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
  assert.equal(readFocus(broken), false);
  assert.doesNotThrow(() => writeFocus(true, broken));
  assert.equal(readFocus(null), false);
});
