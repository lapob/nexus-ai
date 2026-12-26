/**
 * @module tests/media-watch
 * @description Attesa dei cambiamenti dell'audio: risposta immediata quando qualcosa cambia, mai oltre il tempo chiesto.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { awaitMedia, followLevels, stamped } = require('../src/remote/media-watch');

const state = (title) => ({ available: true, volume: 40, playing: title ? { title } : null });

test('senza impronta, o con una vecchia, risponde subito', async () => {
  let reads = 0;
  const read = async () => { reads += 1; return state('Uno'); };
  assert.equal((await awaitMedia(read, { waitMs: 8000 })).stamp, stamped(state('Uno')).stamp);
  await awaitMedia(read, { seen: stamped(state('')).stamp, waitMs: 8000 });
  await awaitMedia(read, { seen: 'non valida', waitMs: 8000 });
  assert.equal(reads, 3);
});

test('con la stessa impronta aspetta il cambiamento e lo consegna appena arriva', async () => {
  let reads = 0;
  const result = await awaitMedia(async () => state((reads += 1) < 4 ? 'Uno' : 'Due'), { seen: stamped(state('Uno')).stamp, waitMs: 5000, lookMs: 5 });
  assert.equal(result.playing.title, 'Due');
  assert.equal(reads, 4);
});

test('se non cambia nulla finisce entro il tempo, e subito se chi chiedeva se n’è andato', async () => {
  const seen = stamped(state('Uno')).stamp, started = Date.now();
  assert.equal((await awaitMedia(async () => state('Uno'), { seen, waitMs: 60, lookMs: 10 })).stamp, seen);
  assert.ok(Date.now() - started < 1000);
  let reads = 0;
  await awaitMedia(async () => { reads += 1; return state('Uno'); }, { seen, waitMs: 8000, lookMs: 5, gone: () => true });
  assert.equal(reads, 1);
});

test('i livelli scorrono finché qualcuno guarda; il silenzio si dice una volta sola, poi resta un battito', async () => {
  const loud = { every: 50, frames: [{ s7: 40 }, {}] }, quiet = { every: 50, frames: [{}, {}] };
  const reads = [loud, loud, quiet, quiet, null, quiet], written = [];
  await followLevels({ read: async () => reads.shift(), open: () => reads.length > 0, write: (batch) => written.push(batch), hushMs: 1, goneMs: 1, beatMs: 60_000 });
  assert.deepEqual(written, [loud, loud, quiet], 'in silenzio non parte altro');
  const beats = []; let looks = 0;
  await followLevels({ read: () => { throw new Error('mixer chiuso'); }, open: () => (looks += 1) < 4, write: (batch) => beats.push(batch), hushMs: 1, goneMs: 1, beatMs: 0 });
  assert.deepEqual(beats, [undefined, undefined, undefined], 'il collegamento resta vivo anche senza mixer');
});
