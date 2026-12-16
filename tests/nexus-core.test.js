'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const load = () => import('../web/src/nexus-core.ts');
const adapter = () => import('../web/src/core-breath.ts');

// Formule del respiro com'erano nell'app prima del modulo condiviso (tempo reale): il refactoring non deve
// spostare nemmeno un grano.
const smoother = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
const legacyBreath = (time, stagger) => {
  const cycle = (time * 0.8) / 11 - stagger; const index = Math.floor(cycle); const phase = cycle - index;
  const scatter = smoother((phase - 0.34) / 0.22) * (1 - smoother((phase - 0.66) / 0.3));
  return (index & 1) === 0 ? scatter : -scatter;
};
const legacyZoom = (time) => 1 + 0.1 * legacyBreath(time, -0.03) + 0.018 * Math.sin((time * 0.8 * Math.PI * 2) / (11 / 3));

test('il modulo condiviso è versionato e riproduce esattamente il respiro dell app', async () => {
  const core = await load();
  const app = await adapter();
  assert.match(core.NEXUS_CORE_VERSION, /^\d+\.\d+\.\d+$/);
  for (let t = 0; t < 60; t += 0.137) {
    assert.ok(Math.abs(app.coreBreath(t, 0.11) - legacyBreath(t, 0.11)) < 1e-12);
    assert.ok(Math.abs(app.coreZoom(t) - legacyZoom(t)) < 1e-12);
  }
  const shared = { x: 0, y: 0, z: 0 }, local = { x: 0, y: 0, z: 0 };
  core.breatheCorePoint(shared, 0.3, -0.2, 0.5, 0.8, 0.42 * 6.2831853, 0.42, core.ambientTime(7.5));
  app.breatheCorePoint(local, 0.3, -0.2, 0.5, 0.8, 0.42, 7.5);
  assert.deepEqual(local, shared);
});

test('reazione: l onda d energia parte dal cuore e svanisce senza salti, il server offline spegne il nucleo', async () => {
  const { corePulse, pulseLift, PULSE_DURATION, PULSE_FROM, PULSE_TO, coreMood, CORE_TINT_ONLINE } = await load();
  assert.deepEqual(corePulse(0, 1), { front: PULSE_FROM, amp: 1 });
  assert.deepEqual(corePulse(PULSE_DURATION, 1), { front: 0, amp: 0 });
  assert.deepEqual(corePulse(-1, 1), { front: 0, amp: 0 });
  assert.deepEqual(corePulse(Number.NaN, 1), { front: 0, amp: 0 });
  assert.deepEqual(corePulse(0.2, 0), { front: 0, amp: 0 });
  assert.equal(corePulse(0, 5).amp, 1, 'intensità limitata a 1');
  let previous = corePulse(0, 1);
  for (let t = PULSE_DURATION / 200; t < PULSE_DURATION; t += PULSE_DURATION / 200) {
    const value = corePulse(t, 1);
    assert.ok(value.front >= previous.front && value.front <= PULSE_TO + 1e-9, 'il fronte avanza verso il bordo');
    assert.ok(value.amp <= previous.amp + 1e-12 && previous.amp - value.amp < 0.03, 'l ampiezza cala morbida');
    previous = value;
  }
  assert.ok(pulseLift(0.6, 0.6, 1) === 1 && pulseLift(1.2, 0.6, 1) < 0.01 && pulseLift(0.6, 0.6, 0) === 0);
  assert.deepEqual(coreMood(0), { tint: [...CORE_TINT_ONLINE], glow: 1, energyCap: 1 });
  const off = coreMood(1);
  assert.ok(off.glow < 0.6 && off.energyCap < 0.5 && off.tint[1] < CORE_TINT_ONLINE[1]);
  assert.deepEqual(coreMood(7), off);
});

test('temi stagionali: il colore del nucleo segue l accento e deriva piano, fermo con movimento ridotto', async () => {
  const { seasonPalette, paletteTint, coreMood, CORE_ACCENT_TINT, CORE_DRIFT_PERIOD, CORE_TINT_ONLINE } = await load();
  const festive = seasonPalette('cyan', true);
  assert.deepEqual(festive.base, [...CORE_ACCENT_TINT.aurora]);
  assert.deepEqual(festive.drift, [...CORE_ACCENT_TINT.violet]);
  assert.deepEqual(paletteTint(festive, 0), festive.base, 'la deriva parte dalla base');
  assert.deepEqual(paletteTint(festive, CORE_DRIFT_PERIOD / 2).map((v) => +v.toFixed(6)), festive.drift.map((v) => +v.toFixed(6)), 'a metà periodo tocca il colore di deriva');
  assert.deepEqual(paletteTint(festive, CORE_DRIFT_PERIOD / 2, true), festive.base, 'fermo: resta sulla base');
  // Senza scatti: tra due fotogrammi a 60 Hz la tinta cambia di pochissimo.
  for (let t = 0; t < CORE_DRIFT_PERIOD; t += 0.5) {
    const a = paletteTint(festive, t), b = paletteTint(festive, t + 1 / 60);
    assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 0.002));
  }
  const winter = seasonPalette('cyan', false);
  assert.ok(winter.depth > 0 && winter.depth < 0.5, 'fuori dalle feste la deriva è un accenno');
  assert.deepEqual(coreMood(0, CORE_ACCENT_TINT.solar).tint, [...CORE_ACCENT_TINT.solar]);
  const round = (tint) => tint.map((v) => +v.toFixed(9));
  assert.deepEqual(round(coreMood(1, CORE_ACCENT_TINT.solar).tint), round(coreMood(1).tint), 'offline il nucleo si spegne allo stesso grigio');
  assert.equal(CORE_ACCENT_TINT.cyan, CORE_TINT_ONLINE);
});

test('?nxs-qa-time: solo numeri finiti non negativi, alias nxs-still come sul sito', async () => {
  const { qaTime } = await load();
  assert.equal(qaTime(''), null);
  assert.equal(qaTime('?nxs-qa-time=9.5'), 9.5);
  assert.equal(qaTime('?nxs-still'), 0);
  assert.equal(qaTime('?nxs-still=4'), 4);
  assert.equal(qaTime('?nxs-qa-time=-1'), null);
  assert.equal(qaTime('?nxs-qa-time=abc'), null);
  assert.equal(qaTime('?nxs-qa-time=Infinity'), null);
});

test('il motore usa il modulo condiviso: stati, reazione e istante QA in WebGPU e Canvas 2D', () => {
  const read = (name) => fs.readFileSync(path.join(__dirname, '../web/src', name), 'utf8');
  const render = read('core-render.ts');
  assert.match(render, /export const ENERGY = CORE_ENERGY;/);
  assert.match(render, /pulse:vec4f\};/);
  assert.match(render, /let wv=u\.pulse\.y\*exp\(-pr\*pr\*36\.\);/);
  assert.match(render, /pulseLift\(Math\.hypot\(p\.x, p\.y, p\.z\) \* 0\.62, react\.front, react\.amp\)/);
  assert.match(render, /corePulse\(\(clock - pulse\.at\) \/ 1000, pulse\.strength\)/);
  assert.doesNotMatch(render, /pointer/, 'il nucleo non insegue più il puntatore');
  assert.match(render, /emit\(\{ type: 'info', qa: 'ready' \}\)/);
  const host = read('Core.tsx');
  assert.match(host, /const still = qaTime\(window\.location\.search\);/);
  assert.match(host, /canvas\.dataset\.coreVersion = NEXUS_CORE_VERSION;/);
  assert.doesNotMatch(host, /pointermove/, 'nessun lavoro a ogni movimento del mouse');
  assert.match(host, /window\.addEventListener\(PULSE_EVENT, onPulse\)/);
  const app = read('App.tsx');
  assert.match(app, /pulseCore\(1\);/, 'invio');
  assert.match(app, /className="core-slot" aria-hidden="true" onPointerDown=\{\(\) => pulseCore\(1\)\}/, 'tocco del nucleo');
  assert.match(app, /pulseCore\(0\.22\)/, 'scrittura');
  assert.match(read('App.tsx'), /<Core state=\{coreState\} className="core" level=\{voiceLevel\} offline=\{offline\} \/>/);
  assert.match(read('nexus-core.ts'), /^import|^\/\*\*/m);
  assert.doesNotMatch(read('nexus-core.ts'), /^import /m, 'il modulo condiviso non ha dipendenze');
});
