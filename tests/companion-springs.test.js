const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/companion-springs.ts');

/** Simula `seconds` a 60 fotogrammi al secondo e restituisce i valori attraversati. */
async function run(seconds, target, tuneName) {
  const springs = await load();
  const state = springs.spring(0); state.target = target;
  const values = [];
  let still = false;
  for (let frame = 0; frame < seconds * 60 && !still; frame += 1) { still = springs.stepSpring(state, 1 / 60, springs[tuneName]); values.push(state.value); }
  return { state, values, still };
}

test('Nexo: lo sguardo arriva morbido, senza salti, e si ferma esattamente sull’obiettivo', async () => {
  const { state, values, still } = await run(2, 2.6, 'EYE');
  assert.equal(still, true);
  assert.equal(state.value, 2.6);
  // Nessun salto: nel primo fotogramma percorre meno di un terzo della strada (era un salto lineare di 120 ms).
  assert.ok(values[0] < 2.6 / 3, `primo passo ${values[0]}`);
  // Assestamento naturale: un accenno di oltrepasso, mai più del 10%.
  assert.ok(Math.max(...values) <= 2.6 * 1.1);
});

test('Nexo: l’inclinazione oscilla come un pendolo e poi si ferma a zero', async () => {
  const springs = await load();
  const tilt = springs.spring(14); tilt.target = 0;
  let crossings = 0; let previous = tilt.value; let still = false;
  for (let frame = 0; frame < 240 && !still; frame += 1) {
    still = springs.stepSpring(tilt, 1 / 60, springs.SWAY);
    // Conta solo le oscillazioni che si vedono (oltre 0,3°).
    if (Math.abs(tilt.value) > .3 && Math.sign(tilt.value) !== Math.sign(previous)) { crossings += 1; previous = tilt.value; }
    else if (Math.abs(tilt.value) > .3) previous = tilt.value;
  }
  assert.equal(still, true);
  assert.equal(tilt.value, 0);
  assert.ok(crossings >= 1 && crossings <= 4, `oscillazioni ${crossings}`);
});

test('Nexo: un fotogramma lento non fa esplodere la fisica e l’inclinazione resta entro ±18°', async () => {
  const springs = await load();
  const state = springs.spring(0); state.target = 400;
  springs.stepSpring(state, 0.5, springs.FOLLOW);
  assert.ok(Number.isFinite(state.value) && state.value <= 460 && state.value >= 0, `valore ${state.value}`);
  assert.equal(springs.leanFromVelocity(5_000), 18);
  assert.equal(springs.leanFromVelocity(-5_000), -18);
  assert.equal(springs.leanFromVelocity(0), 0);
});
