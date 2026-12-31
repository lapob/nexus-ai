import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceSand, breatheCorePoint, chapterChoreo, CORE_BREATH_PERIOD, coreBreath, coreZoom, followScroll, strokeDistance } from '../app/components/particle-drift.ts';

test('zero-gravity sand glides loose, rests, then re-gathers at any refresh rate', () => {
  const run = (hz) => {
    const grain = { offsetX: 0, offsetY: 0, vx: 0, vy: 0, calm: 10 };
    for (let i = 0; i < hz * .2; i++) advanceSand(grain, 420, -120, 1, .6, .8, 1 / hz);
    const pushed = Math.hypot(grain.offsetX, grain.offsetY);
    for (let i = 0; i < hz * .6; i++) advanceSand(grain, 0, 0, 0, .6, .8, 1 / hz);
    const loose = Math.hypot(grain.offsetX, grain.offsetY);
    let peak = loose;
    for (let i = 0; i < hz * 8; i++) { advanceSand(grain, 0, 0, 0, .6, .8, 1 / hz); peak = Math.max(peak, Math.hypot(grain.offsetX, grain.offsetY)); }
    return { pushed, loose, peak, settled: Math.hypot(grain.offsetX, grain.offsetY) };
  };
  const reference = run(60);
  assert.ok(reference.loose > reference.pushed * 1.5, 'after release grains keep gliding freely');
  assert.ok(reference.settled < .5, 'the form re-gathers');
  for (const hz of [30, 120, 144]) {
    const other = run(hz);
    assert.ok(Math.abs(other.loose - reference.loose) / reference.loose < .08, `glide stable at ${hz} Hz`);
    assert.ok(other.settled < .5);
  }
  const still = { offsetX: 0, offsetY: 0, vx: 0, vy: 0, calm: 10 };
  advanceSand(still, 0, 0, 0, .6, .8, .1);
  assert.deepEqual(still, { offsetX: 0, offsetY: 0, vx: 0, vy: 0, calm: 10.1 });
});

test('the core breathes apart and back together without jumps, alternating bloom and collapse', () => {
  const period = CORE_BREATH_PERIOD;
  // Composed at the start of every cycle, fully loose mid-cycle, opposite sign on the next cycle.
  assert.equal(coreBreath(0, 0), 0);
  assert.equal(coreBreath(period * .2, 0), 0);
  assert.ok(coreBreath(period * .6, 0) > .99);
  assert.ok(coreBreath(period * 1.6, 0) < -.99);
  // Smooth everywhere, including across the bloom/collapse boundary: tiny steps, tiny changes.
  let worst = 0;
  const step = period / 4000;
  for (let t = -period; t < period * 3; t += step) worst = Math.max(worst, Math.abs(coreBreath(t + step, .13) - coreBreath(t, .13)));
  assert.ok(worst < .004, `max step ${worst}`);
  // Stagger: grains reach the loose state at different moments (a wave, not a block).
  assert.notEqual(coreBreath(period * .4, 0), coreBreath(period * .4, .1));
  // Bloom expands and collapse contracts; zero breath leaves the form untouched.
  const out = { x: 0, y: 0, z: 0 };
  breatheCorePoint(out, .3, .1, .05, 0, 1, .6, 2);
  assert.deepEqual(out, { x: .3, y: .1, z: .05 });
  breatheCorePoint(out, .3, 0, 0, 1, 1, .6, 2);
  const bloom = Math.hypot(out.x, out.y);
  breatheCorePoint(out, .3, 0, 0, -1, 1, .6, 2);
  assert.ok(bloom > .36 && Math.hypot(out.x, out.y) < .2);
  // Zoom in on a bloom, out on a collapse, always gentle.
  assert.ok(coreZoom(period * .6) > 1.05 && coreZoom(period * 1.6) < .95);
  for (let t = 0; t < period * 2; t += .05) assert.ok(coreZoom(t) > .87 && coreZoom(t) < 1.13);
});

test('reading blocks enter and leave smoothly, reversibly, and rest fully readable', () => {
  const h = 900;
  assert.deepEqual(chapterChoreo(h, h + 300, h), { enter: 0, leave: 0 });
  assert.deepEqual(chapterChoreo(h * .4, h * .7, h), { enter: 1, leave: 0 });
  assert.deepEqual(chapterChoreo(-h * .5, -h * .05, h), { enter: 1, leave: 1 });
  // A footer line that can only climb to 90% of the screen is complete there.
  assert.equal(chapterChoreo(h * .9, h, h, h * .9).enter, 1);
  let lastEnter = 0, lastLeave = 0, worst = 0;
  for (let top = h * 1.2; top > -h; top -= 2) {
    const { enter, leave } = chapterChoreo(top, top + 260, h);
    assert.ok(enter >= lastEnter && leave >= lastLeave, 'monotonic while scrolling down');
    worst = Math.max(worst, enter - lastEnter, leave - lastLeave);
    lastEnter = enter; lastLeave = leave;
  }
  assert.ok(worst < .02, `no jump: ${worst}`);
});

test('the field follows wheel steps as one glide, without overshoot and at any frame rate', () => {
  const run = (dt) => { const s = { position: 0, velocity: 0 }; let peak = 0; for (let t = 0; t < 1.5; t += dt) { followScroll(s, 100, dt); peak = Math.max(peak, s.position); } return [s.position, peak]; };
  for (const dt of [1 / 144, 1 / 60, 1 / 20]) assert.deepEqual(run(dt), [100, 100]);
  const a = { position: 0, velocity: 0 }, b = { position: 0, velocity: 0 };
  followScroll(a, 100, .032); followScroll(b, 100, .016); followScroll(b, 100, .016);
  assert.ok(Math.abs(a.position - b.position) < 1e-9);
});

test('fast strokes affect grains between samples, not distant grains', () => {
  assert.equal(strokeDistance(50, 3, 0, 0, 100, 0), 3);
  assert.equal(strokeDistance(50, 200, 0, 0, 100, 0), 200);
  assert.equal(strokeDistance(3, 4, 0, 0, 0, 0), 5);
});

test('the site breathes with the shared, versioned NexusNXS core (vendored copy is intact and current)', async () => {
  const { createHash } = await import('node:crypto');
  const { existsSync, readFileSync } = await import('node:fs');
  const vendored = readFileSync(new URL('../app/components/nexus-core.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const [, version, digest] = /^\/\/ Generated[^\n]*\n\/\/ nexus-core (\d+\.\d+\.\d+) sha256:([0-9a-f]{64})\n/.exec(vendored) ?? [];
  assert.ok(version && digest, 'versioned header');
  const body = vendored.slice(vendored.indexOf('\n', vendored.indexOf('sha256:')) + 1);
  assert.equal(createHash('sha256').update(body).digest('hex'), digest, 'vendored core edited by hand');
  assert.match(body, new RegExp(`NEXUS_CORE_VERSION = '${version.replace(/\./g, '\\.')}'`));
  const canonical = new URL('../../.AI/web/src/nexus-core.ts', import.meta.url);
  if (existsSync(canonical)) assert.equal(body, readFileSync(canonical, 'utf8').replace(/\r\n/g, '\n'), 'run node scripts/sync-nexus-core.mjs');
  const { qaTime } = await import('../app/components/nexus-core.ts');
  assert.equal(qaTime('?nxs-qa-time=2'), 2);
  assert.equal(qaTime('?nxs-still'), 0);
  assert.ok(coreBreath(CORE_BREATH_PERIOD * .6, 0) > .99);
  assert.equal(typeof breatheCorePoint, 'function');
  assert.ok(coreZoom(0) > .9);
});
