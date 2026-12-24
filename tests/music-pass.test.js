/**
 * @module tests/music-pass
 * @description Accesso ospite: un solo collegamento in vigore, scadenza, comandi ridotti e nessun dato del PC.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createMusicPass, guestCommand, guestState, qrRows, PAGE } = require('../src/remote/music-pass');

test('un collegamento nuovo annulla il precedente e ognuno scade da solo', () => {
  let clock = 1_000;
  const pass = createMusicPass({ now: () => clock });
  assert.deepEqual(pass.status(), { active: false });
  const first = pass.create({ minutes: 60, deviceId: 'a' });
  assert.equal(pass.open(first.token).first, true);
  assert.equal(pass.open(first.token).first, false);
  const second = pass.create({ minutes: 240, deviceId: 'a' });
  assert.equal(pass.open(first.token), null);
  const guest = pass.open(second.token);
  clock += 240 * 60_000;
  assert.equal(guest.valid(), false);
  assert.equal(pass.open(second.token), null);
  assert.throws(() => pass.create({ minutes: 5 }), { status: 400 });
});

test('togliere l\'accesso o il dispositivo che lo ha creato vale subito', () => {
  const pass = createMusicPass();
  const { token } = pass.create({ minutes: 60, deviceId: 'a' });
  assert.equal(pass.revoke('b'), false);
  assert.ok(pass.open(token));
  assert.equal(pass.revoke('a'), true);
  for (const value of [token, '', undefined, 'x'.repeat(43)]) assert.equal(pass.open(value), null);
});

test('l\'ospite comanda solo musica e volume e non vede dispositivi', () => {
  assert.deepEqual(guestCommand({ op: 'volume', value: 30, extra: 1 }), { op: 'volume', value: 30 });
  assert.deepEqual(guestCommand({ op: 'next', value: 1 }), { op: 'next' });
  for (const op of ['output', 'cover', 'shell']) assert.throws(() => guestCommand({ op }), { status: 400 });
  const seen = guestState({ available: true, volume: 40, muted: false, outputs: [{ id: 'x', name: 'Cuffie' }], playing: { title: 'T', artist: 'A', active: true, next: true, previous: false } }, 9);
  assert.equal(JSON.stringify(seen).includes('Cuffie'), false);
  assert.deepEqual(Object.keys(seen).sort(), ['available', 'muted', 'playing', 'until', 'volume']);
});

test('codice QR quadrato e pagina senza origini esterne né nomi privati', () => {
  const rows = qrRows('https://example.com/musica#abc');
  assert.ok(rows.length >= 21 && rows.every((row) => row.length === rows.length && /^[01]+$/.test(row)));
  assert.doesNotMatch(PAGE, /https?:\/\/|Control|NXS-CORE|style="/);
});
