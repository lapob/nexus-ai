import test from 'node:test';
import assert from 'node:assert/strict';
import { isWheelNotch, settle } from '../app/components/page-feel.ts';

test('the glide lands on its target, never past it, the same at every refresh rate', () => {
  const run = (hz) => {
    const spring = { value: 0, velocity: 0 };
    let peak = 0;
    for (let frame = 0; frame < hz * .3; frame++) peak = Math.max(peak, settle(spring, 100, 13, 1 / hz).value);
    return { at: spring.value, peak };
  };
  const reference = run(60);
  for (const hz of [30, 120, 240]) assert.ok(Math.abs(run(hz).at - reference.at) < .01);
  assert.ok(reference.peak <= 100 && reference.at > 85);
});

test('only wheel notches glide; a trackpad already glides by itself', () => {
  assert.equal(isWheelNotch({ deltaMode: 0, deltaX: 0, deltaY: 100 }), true);
  assert.equal(isWheelNotch({ deltaMode: 1, deltaX: 0, deltaY: 3 }), true);
  assert.equal(isWheelNotch({ deltaMode: 0, deltaX: 0, deltaY: 7 }), false);
  assert.equal(isWheelNotch({ deltaMode: 0, deltaX: 4, deltaY: 60 }), false);
});