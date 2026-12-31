const test = require('node:test');
const assert = require('node:assert/strict');

test('la pagina sola rallenta, si ferma e riparte dallo stesso istante, senza salti', async () => {
  const { livingClock } = await import('../web/src/doze.ts');
  const clock = livingClock(1_000);
  assert.equal(clock.time(6_000), 5_000);
  clock.turn(false, 6_000);
  assert.equal(clock.time(6_000), 5_000);
  assert.equal(clock.stopped(7_000), false);
  assert.equal(clock.stopped(9_000), true);
  const rest = clock.time(9_000);
  assert.equal(clock.time(900_000), rest, 'fermo vuol dire fermo');
  clock.turn(true, 900_000);
  assert.equal(clock.time(900_000), rest);
  assert.equal(clock.stopped(900_000), false);
  // Un cambio d'idea a metà rallentamento non fa saltare né tempo né velocità.
  clock.turn(false, 905_000);
  const [time, pace] = [clock.time(906_000), clock.pace(906_000)];
  clock.turn(true, 906_000);
  assert.ok(Math.abs(clock.time(906_000) - time) < 1e-6 && Math.abs(clock.pace(906_000) - pace) < 1e-9);
});