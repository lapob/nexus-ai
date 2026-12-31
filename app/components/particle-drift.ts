export type SandGrain = { offsetX: number; offsetY: number; vx: number; vy: number; calm: number };

/**
 * Zero-gravity sand: the hand pushes grains (each with its own scatter), they glide
 * freely with almost no friction, rest loose for a moment, then re-gather in a soft
 * critically damped wave. `hold` staggers the return per grain; nothing oscillates.
 */
export function advanceSand(grain: SandGrain, kickX: number, kickY: number, strength: number, depth: number, hold: number, seconds: number) {
  const dt = Math.max(0, Math.min(seconds, .1));
  if (strength > .015) {
    // The stroke drags touched grains towards its own (scattered) velocity.
    const grip = Math.exp(-9 * strength * dt);
    grain.vx = kickX + (grain.vx - kickX) * grip;
    grain.vy = kickY + (grain.vy - kickY) * grip;
    grain.calm = 0;
  } else grain.calm += dt;
  const glide = .9 + depth * .55;
  const ramp = Math.min(1, Math.max(0, (grain.calm - hold) / 1.4));
  const omega = 2.4 * ramp * ramp * (3 - 2 * ramp);
  if (omega * 2 <= glide) {
    // Free flight: velocity fades exponentially, the offset integrates it exactly.
    const fade = Math.exp(-glide * dt);
    const pull = omega * omega * dt;
    grain.offsetX += grain.vx * (1 - fade) / glide;
    grain.offsetY += grain.vy * (1 - fade) / glide;
    grain.vx = grain.vx * fade - grain.offsetX * pull;
    grain.vy = grain.vy * fade - grain.offsetY * pull;
  } else {
    // Re-gathering: exact critically damped return, no overshoot from rest.
    const decay = Math.exp(-omega * dt);
    for (const [o, v] of [['offsetX', 'vx'], ['offsetY', 'vy']] as const) {
      const x0 = grain[o], v0 = grain[v], b = v0 + omega * x0;
      grain[o] = (x0 + b * dt) * decay;
      grain[v] = (v0 - omega * b * dt) * decay;
    }
  }
  if (Math.abs(grain.offsetX) < .002 && Math.abs(grain.vx) < .002) grain.offsetX = grain.vx = 0;
  if (Math.abs(grain.offsetY) < .002 && Math.abs(grain.vy) < .002) grain.offsetY = grain.vy = 0;
  return grain;
}

/**
 * The core's breath (bloom, collapse, zoom) comes from the shared, versioned NexusNXS core — the same module the AI
 * app draws with — vendored by scripts/sync-nexus-core.mjs. Times here are ambient time (0.8× real time).
 */
export { breatheCorePoint, coreBreath, coreZoom, CORE_BREATH_PERIOD, CORE_BREATH_RATE, NEXUS_CORE_VERSION } from "./nexus-core.ts";

const smoother = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/**
 * Scroll choreography of one reading block, from its viewport top/bottom: `enter`
 * rises 0→1 while the block climbs from the bottom edge to just above the middle,
 * `leave` rises 0→1 while its bottom slips out past the top. Both are C²-smooth
 * and depend only on position, so scrolling back plays the story in reverse.
 */
export function chapterChoreo(top: number, bottom: number, viewport: number, lowestTop = 0) {
  // The last blocks of a page never climb to the middle: they are complete where scrolling ends.
  const settled = Math.max(viewport * .56, lowestTop);
  const start = Math.max(viewport * .96, settled + viewport * .1);
  return {
    enter: smoother((start - top) / (start - settled)),
    leave: smoother((viewport * .26 - bottom) / (viewport * .3)),
  };
}

/** Critically damped follow of the scroll: smooth velocity, no overshoot, exact for any frame time. */
export function followScroll(state: { position: number; velocity: number }, target: number, seconds: number, omega = 13) {
  const decay = Math.exp(-omega * seconds), error = state.position - target;
  const acceleration = state.velocity + omega * error;
  state.position = target + (error + acceleration * seconds) * decay;
  state.velocity = (state.velocity - omega * acceleration * seconds) * decay;
  if (Math.abs(state.position - target) < .05 && Math.abs(state.velocity) < .5) { state.position = target; state.velocity = 0; }
  return state;
}

/** Distance to the whole hand stroke, including fast movements between frames. */
export function strokeDistance(x: number, y: number, fromX: number, fromY: number, toX: number, toY: number) {
  const dx = toX - fromX, dy = toY - fromY;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0 ? Math.max(0, Math.min(1, ((x - fromX) * dx + (y - fromY) * dy) / lengthSquared)) : 0;
  return Math.hypot(x - fromX - dx * t, y - fromY - dy * t);
}
