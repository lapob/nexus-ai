/** Where the reader is, told to the living field: chapters, words to keep clear, the hand that stirs the matter. */
import { chapterPhase, createCosmicField, FORMS, MAX_HALOS, SAND_COLUMNS, SAND_ROWS, type FieldFrame, type FormName, type FormPlace } from "./cosmic-field";
import { CORE_TINT_ONLINE, coreMood, coreTints } from "./nexus-core";
import { advanceSand, coreBreath, coreZoom, followScroll, strokeDistance, type SandGrain } from "./particle-drift";

export type MotionTier = "lite" | "balanced" | "ultra";
type Rect = { left: number; right: number; top: number; bottom: number };

const GRAINS: Record<MotionTier, number> = { lite: 7_000, balanced: 20_000, ultra: 38_000 };
/** Without a graphics card: few larger pixels, few grains, every other frame while nothing moves. */
const SOFT_GRAINS = 3_200, SOFT_DENSITY = .6;
/** Nobody at the page: the sky slows down, stops and frees the computer; the first gesture starts it again from there. */
const AWAKE_MS = 45_000, ASIDE_MS = 12_000;
const ARRIVAL_DELAY = .3, ARRIVAL_SECONDS = 2.6, RUSH_SECONDS = 1.6;
const READING = ".narrative-copy > h2,.narrative-copy > p,.capabilities__head,.capabilities [role=tablist],.capabilities__copy,.narrative-app-copy,.presence-copy,.one-nexus-copy,.presence-grid,.inner-page h1,.inner-page h2,.inner-page p,.service-list,.legal-content,.legal-nav,.release-list,.security-summary,.footer-callout,.footer-links,.footer-bottom";
/** Forms that carry their chapter alone; the others stay softer, behind the words or a screen. */
const ARTWORK = new Set<string>(["core", "helix", "reactor", "saturn", "cage", "horizon"]);

export const documentTop = (element: HTMLElement) => {
  let top = 0;
  // offsetTop ignores the choreography's own transforms, so reading never feeds back.
  for (let node: HTMLElement | null = element; node; node = node.offsetParent as HTMLElement | null) top += node.offsetTop;
  return top;
};
const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

export function attachCosmicScene({ root, tier, still, calm, quietPage }: { root: HTMLElement; tier: MotionTier; still: number | null; calm: () => boolean; quietPage: boolean }) {
  const canvas = document.createElement("canvas");
  canvas.className = "nxs-cosmic-field";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);
  const sections = Array.from(document.querySelectorAll<HTMLElement>("main > section:not(.narrative-apps), main > .narrative-apps .app-card, main > footer"));
  const footerIndex = sections.findIndex(section => section.tagName === "FOOTER");
  // Always the same sky (mulberry32): a plain congruential series would line the grains up in a visible weave.
  let seed = 0x4e5853;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  // Density follows the screen: a phone shows smaller forms and needs fewer grains for the same look.
  const cap = Math.round(GRAINS[tier] * Math.min(1, Math.max(.42, Math.sqrt(innerWidth * innerHeight / 1_300_000))));
  const stars = tier === "lite" ? 220 : 620;
  const field = createCosmicField(canvas, { grains: cap, stars, tints: coreTints(CORE_TINT_ONLINE, coreMood(0).cool), random, keep: calm() });
  const soft = field?.soft === true, limit = soft ? Math.min(cap, SOFT_GRAINS) : cap;
  root.classList.toggle("nxs-no-field", !field);

  let width = 1, height = 1, maxScroll = 1, frameId = 0, lastFrame = 0, draws = 0, paintMs = 0;
  let tops: number[] = [], heights: number[] = [], anchors: number[] = [];
  // On phones a chapter's form lives in the clear space between its copy and the next title.
  let clearing: ({ center: number; space: number } | null)[] = [];
  let closingCopyTop = 0;
  let words: Rect[] = [], heroWords: Rect[] = [];
  let hero: { x: number; y: number; size: number } | null = null, heroNow: { x: number; y: number } | null = null;
  let heroReadAt = 0, heroReadScroll = Number.NaN;
  const travel = { position: window.scrollY, velocity: 0 };
  const inspection = { id: -1, startX: 0, startY: 0, x: 0, y: 0, vx: 0, vy: 0, targetX: 0, targetY: 0 };
  const pointer = { x: 0, y: 0, frameX: 0, frameY: 0, vx: 0, vy: 0, time: 0, active: 0 };
  let ambient = 0, entry = 0, entryRate = 0, rushed = false, sky = 0, breathRamp = 0, turned = 0;
  let wanted = limit, shown = limit, strained = 0, healthy = 0;
  const started = performance.now();
  let stirredAt = started, pace = 1, asleep = false, beat = 0;

  // The hand moves cells of matter, not single grains: a few hundred cells whatever the number of stars.
  const cells: SandGrain[] = Array.from({ length: SAND_COLUMNS * SAND_ROWS }, () => ({ offsetX: 0, offsetY: 0, vx: 0, vy: 0, calm: 10 }));
  const cellHold = cells.map(() => .5 + random() * .6), offsets = new Float32Array(cells.length * 2);
  let sandAwake = false;

  const place = (): FormPlace => ({ form: FORMS.tide, x: 0, y: 0, unit: 1, light: 0, yaw: 0, pitch: 0, phase: 0 });
  const frame: FieldFrame = { from: place(), to: place(), mix: 0, time: 0, travel: 0, rush: 0, entry: 0, sky: 0, breath: 0, dim: 1, grains: cap, halos: new Float32Array(MAX_HALOS * 4), haloCount: 0 };

  const readHero = (now: number) => {
    heroReadScroll = window.scrollY; heroReadAt = now; heroWords = []; heroNow = null;
    if (!hero || window.scrollY > height * 1.8) return;
    const bounds = document.querySelector(".home-neural-core")?.getBoundingClientRect();
    if (bounds) heroNow = { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    // The actual words, not the full-width row: a row-sized shade would cut a dark band through the stars.
    for (const element of document.querySelectorAll(".hero-entry p,.hero-entry a")) {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rect = range.getBoundingClientRect();
      heroWords.push({ left: rect.left, right: rect.right, top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY });
    }
  };

  const measure = () => {
    width = Math.max(1, window.innerWidth); height = Math.max(1, window.innerHeight);
    // Beyond 2x density (and ~4 MP) the extra pixels cost phones without a visible gain.
    field?.resize(width, height, soft ? SOFT_DENSITY : Math.min(window.devicePixelRatio || 1, tier === "lite" ? 1.5 : 2, Math.sqrt(4_000_000 / (width * height))));
    const bounds = document.querySelector(".home-neural-core")?.getBoundingClientRect();
    hero = bounds ? { x: bounds.left + bounds.width / 2, y: bounds.top + window.scrollY + bounds.height / 2, size: Math.min(bounds.width, bounds.height) } : null;
    heroReadScroll = Number.NaN;
    tops = sections.map(section => section.getBoundingClientRect().top + window.scrollY);
    heights = sections.map(section => section.offsetHeight);
    const closing = document.querySelector<HTMLElement>(".footer-callout");
    closingCopyTop = closing ? documentTop(closing) : 0;
    clearing = sections.map((section, index) => {
      if (width >= 801 || !section.matches(".narrative-copy")) return null;
      const copyEnd = Math.max(...Array.from(section.children, child => documentTop(child as HTMLElement) + (child as HTMLElement).offsetHeight));
      const title = sections[index + 1]?.querySelector<HTMLElement>("h2");
      const end = title ? documentTop(title) : tops[index] + heights[index];
      return { center: (copyEnd + end) / 2, space: Math.max(120, end - copyEnd) };
    });
    maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    // A chapter begins when it enters the reading area, not when it touches the top edge.
    // Chapters below the deepest reachable position are pulled inside it, so the story always lands complete.
    anchors = tops.map((top, index) => clearing[index] ? Math.max(1, clearing[index]!.center - height * .8) : index ? Math.max(1, top - height * .24) : top);
    for (let index = anchors.length - 1, limit = maxScroll; index >= 0; index--) { anchors[index] = Math.min(anchors[index], limit); limit = anchors[index] - height * .25; }
    words = Array.from(document.querySelectorAll<HTMLElement>(READING)).map(element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY };
    });
    if (calm() && !document.hidden) { cancelAnimationFrame(frameId); frameId = requestAnimationFrame(draw); }
  };

  /** Reading position in chapters: 2.5 is halfway through the third. */
  const storyAt = (y: number) => {
    if (quietPage) return Math.min(1, Math.max(0, y / maxScroll));
    const index = Math.min(Math.max(0, anchors.findLastIndex(top => top <= y)), Math.max(0, sections.length - 1));
    const start = anchors[index] || 0, end = anchors[index + 1] ?? start + height;
    return index + Math.min(1, Math.max(0, (y - start) / Math.max(1, end - start)));
  };
  const nameOf = (index: number): FormName => {
    const name = sections[index]?.dataset.cosmicForm;
    return quietPage || !name || !(name in FORMS) ? "tide" : name as FormName;
  };
  const lane = (index: number) => {
    const scene = sections[index]?.dataset.cosmicScene;
    return width < 801 || scene === "center" ? .5 : scene === "left" ? .24 : .76;
  };

  const settlePlace = (into: FormPlace, index: number, phase: number) => {
    const name = nameOf(index), scroll = travel.position;
    into.form = FORMS[name]; into.phase = phase;
    if (name === "tide") {
      into.x = width / 2; into.y = height * .62; into.unit = Math.max(width, height * .9); into.light = .34; into.yaw = 0; into.pitch = .5 + inspection.x; into.phase = quietPage ? Math.min(1, scroll / maxScroll) : phase;
      return;
    }
    const art = clearing[index], isHero = index === 0 && hero !== null, middle = (tops[index] || 0) + (heights[index] || 0) / 2 - scroll - height / 2;
    into.x = isHero ? (heroNow ?? hero!).x : width * lane(index);
    // A form belongs to its chapter: it climbs with the page like something far behind it.
    const drift = height * .16 * Math.tanh(middle / height * 1.1), room = closingCopyTop - scroll;
    into.y = isHero ? (heroNow ? heroNow.y : hero!.y - window.scrollY)
      : name === "horizon" ? Math.min(height * .46, Math.max(height * .12, room * .5 + 28))
      : art ? art.center - window.scrollY : height * .5 + drift;
    let unit = isHero ? hero!.size : Math.min(width, height) * (width < 801 ? .92 : lane(index) === .5 ? 1 : .74);
    const side = Math.max(1, Math.min(into.x - 20, width - 20 - into.x));
    unit = Math.min(unit, side / .56, height * .8);
    if (art) unit = Math.min(unit, art.space * 1.12);
    if (name === "horizon") unit = Math.min(unit, Math.max(height * .3, room * 1.5));
    if (name === "core" && frame.breath) unit *= 1 + (coreZoom(ambient) - 1) * frame.breath;
    into.unit = unit;
    // Behind a panel or a photo the form is an aura; where it is the subject it shines whole.
    into.light = ARTWORK.has(name) ? 1 : width < 801 || name === "four" ? .5 : .72;
    // The scroll itself turns every form: gently, never edge-on.
    const turn = phase - .5;
    into.yaw = (isHero ? phase * .5 : turn * 1.1) + Math.sin(ambient * .025) * .06 + inspection.y;
    into.pitch = (isHero ? phase * .3 : name === "laptop" ? .34 + turn * .1 : name === "saturn" ? .1 : .14 + turn * .5) + inspection.x;
  };

  const pushWords = (rect: Rect) => {
    const top = rect.top - window.scrollY, bottom = rect.bottom - window.scrollY;
    if (frame.haloCount >= MAX_HALOS || bottom < -80 || top > height + 80) return;
    frame.halos.set([rect.left, rect.right, top, bottom], frame.haloCount++ * 4);
  };

  const stir = (delta: number, reduced: boolean) => {
    const speed = Math.hypot(pointer.vx, pointer.vy), moving = !reduced && pointer.active === 1 && speed > 1;
    if (!moving && !sandAwake) return 0;
    const radius = Math.min(170, Math.max(95, width * .095));
    let peak = 0;
    for (let index = 0; index < cells.length; index++) {
      const cell = cells[index];
      if (reduced) { cell.offsetX = cell.offsetY = cell.vx = cell.vy = 0; } else {
        const x = (index % SAND_COLUMNS + .5) / SAND_COLUMNS * width, y = (Math.floor(index / SAND_COLUMNS) + .5) / SAND_ROWS * height;
        const near = smooth(1 - strokeDistance(x, y, pointer.frameX, pointer.frameY, pointer.x, pointer.y) / radius);
        const strength = moving ? near * Math.min(1, speed / 60) : 0;
        const awayX = x - pointer.x, awayY = y - pointer.y, away = Math.max(1, Math.hypot(awayX, awayY));
        // The hand carries the matter and parts it sideways, like a wake.
        advanceSand(cell, pointer.vx * .5 + awayX / away * speed * .28, pointer.vy * .5 + awayY / away * speed * .28, strength, .6, cellHold[index], delta);
      }
      offsets[index * 2] = cell.offsetX; offsets[index * 2 + 1] = cell.offsetY;
      peak = Math.max(peak, Math.hypot(cell.offsetX, cell.offsetY));
    }
    sandAwake = peak > 0;
    field?.moveSand(offsets);
    return peak;
  };

  let progress = 0;
  function draw(now: number) {
    if (!canvas.isConnected) return;
    const paintStart = performance.now(), reduced = calm();
    if (soft && !reduced && entry === 1 && Math.abs(window.scrollY - travel.position) < 1 && ++beat % 2) { frameId = requestAnimationFrame(draw); return; }
    const delta = Math.min(.25, Math.max(.001, (now - lastFrame) / 1000));
    lastFrame = now;
    if (!reduced) {
      // Calm mode only redraws on scroll: the long gaps between those frames are not strain.
      strained = delta > (soft ? .055 : .03) ? strained + delta : Math.max(0, strained - delta);
      healthy = delta < (soft ? .04 : .02) ? healthy + delta : 0;
      if (strained > 1.5) { wanted = Math.max(limit * .3, wanted * .8); strained = 0; }
      if (healthy > 8) { wanted = Math.min(limit, wanted * 1.1); healthy = 0; }
      const alone = now - stirredAt > (document.hasFocus() ? AWAKE_MS : ASIDE_MS) && inspection.id === -1;
      pace += ((alone ? 0 : 1) - pace) * (1 - Math.exp(-(alone ? 1.4 : 5) * delta));
      if (alone && pace < .006) { asleep = true; root.toggleAttribute("data-motion-paused", true); }
      ambient += delta * .8 * pace;
    }
    const time = still ?? (reduced ? 0 : ambient);
    if (still !== null) ambient = still;
    const dragging = inspection.id !== -1 && !reduced, omega = dragging ? 14 : 1.8, decay = Math.exp(-omega * delta);
    for (const [axis, velocity, target] of [["x", "vx", inspection.targetX], ["y", "vy", inspection.targetY]] as const) {
      const goal = dragging ? target : 0, error = inspection[axis] - goal, acceleration = inspection[velocity] + omega * error;
      inspection[axis] = goal + (error + acceleration * delta) * decay;
      inspection[velocity] = (inspection[velocity] - omega * acceleration * delta) * decay;
    }
    if (now - pointer.time > 80) { pointer.vx *= Math.exp(-delta * 5); pointer.vy *= Math.exp(-delta * 5); }
    if (reduced) { travel.position = window.scrollY; travel.velocity = 0; } else followScroll(travel, window.scrollY, delta);
    shown += (wanted - shown) * (reduced ? 1 : 1 - Math.exp(-2 * delta));
    if (window.scrollY !== heroReadScroll || now - heroReadAt > 500) readHero(now);

    // The long entrance belongs to opening the page: whoever scrolls away hurries it, never snaps it complete.
    const age = Math.max(0, now - started) / 1000;
    rushed ||= window.scrollY > height * .2;
    if (reduced) { entry = sky = 1; } else {
      const rate = rushed ? 1 / RUSH_SECONDS : age > ARRIVAL_DELAY ? 1 / ARRIVAL_SECONDS : 0;
      entryRate += (rate - entryRate) * (1 - Math.exp(-5 * delta));
      entry = Math.min(1, entry + entryRate * delta);
      if (age > .1 || rushed) sky = Math.min(1, sky + delta / (rushed ? .6 : 1));
    }
    breathRamp = reduced ? 0 : entry < 1 ? 0 : Math.min(1, breathRamp + delta / 3);

    progress = storyAt(travel.position);
    const last = quietPage ? 0 : Math.max(0, sections.length - 1);
    const chapter = chapterPhase(progress, last, clearing[Math.floor(progress)] ? .6 : .46);
    frame.breath = chapter.index === 0 && !quietPage ? smooth(breathRamp) * (1 - smooth(chapter.from * 3)) : 0;
    settlePlace(frame.from, chapter.index, chapter.from);
    if (chapter.mix > 0) settlePlace(frame.to, chapter.index + 1, chapter.to); else Object.assign(frame.to, frame.from);
    frame.mix = chapter.mix;
    turned += ((reduced ? 0 : Math.max(-1, Math.min(1, travel.velocity / 2600))) - turned) * (1 - Math.exp(-7 * delta));
    const ending = footerIndex < 0 ? 0 : smooth((window.scrollY - tops[footerIndex] + height * .7) / (height * .7));
    Object.assign(frame, { time, travel: travel.position, rush: turned, entry, sky: smooth(sky), grains: shown, dim: 1 - (quietPage ? .8 : .3) * ending });
    frame.haloCount = 0;
    words.forEach(pushWords); heroWords.forEach(pushWords);
    const peak = stir(delta, reduced);
    field?.draw(frame);

    pointer.frameX = pointer.x; pointer.frameY = pointer.y;
    paintMs += (performance.now() - paintStart - paintMs) * .1;
    const breath = frame.breath * coreBreath(time, 0);
    Object.assign(canvas.dataset, {
      sceneProgress: progress.toFixed(3), sceneTarget: storyAt(window.scrollY).toFixed(3), form: nameOf(chapter.index), phase: chapter.from.toFixed(3), mix: chapter.mix.toFixed(3),
      maxDrift: peak.toFixed(2), coreBreath: breath.toFixed(3), arrival: entry.toFixed(3), paintMs: paintMs.toFixed(2),
      draws: String(++draws), particles: String(Math.round(wanted)), backgroundParticles: String(stars), rotation: `${inspection.x.toFixed(3)},${inspection.y.toFixed(3)}`,
    });
    if (still !== null) canvas.dataset.qa = "ready";
    if (!reduced && !document.hidden && !asleep) frameId = requestAnimationFrame(draw);
  }


  const resume = () => {
    cancelAnimationFrame(frameId);
    if (!document.hidden) { lastFrame = performance.now(); frameId = requestAnimationFrame(draw); }
  };
  const stirred = () => {
    stirredAt = performance.now();
    if (!asleep) return;
    asleep = false;
    root.toggleAttribute("data-motion-paused", document.hidden);
    resume();
  };
  const release = () => { inspection.id = -1; root.classList.remove("nxs-field-dragging"); };
  const leave = () => { pointer.active = 0; release(); };
  const move = (event: PointerEvent) => {
    if (event.pointerId === inspection.id) {
      inspection.targetX = Math.max(-.8, Math.min(.8, (event.clientY - inspection.startY) / Math.min(width, height) * 5));
      inspection.targetY = Math.max(-1.2, Math.min(1.2, (event.clientX - inspection.startX) / Math.min(width, height) * 6));
    }
    if (event.pointerType === "touch" || calm()) return;
    const now = performance.now(), seconds = Math.max(.008, (now - pointer.time) / 1000);
    pointer.vx = pointer.active ? Math.max(-650, Math.min(650, (event.clientX - pointer.x) / seconds)) : 0;
    pointer.vy = pointer.active ? Math.max(-650, Math.min(650, (event.clientY - pointer.y) / seconds)) : 0;
    pointer.time = now;
    if (!pointer.active) { pointer.frameX = event.clientX; pointer.frameY = event.clientY; }
    pointer.x = event.clientX; pointer.y = event.clientY; pointer.active = 1;
  };
  const grab = (event: PointerEvent) => {
    if (event.button !== 0 || event.pointerType === "touch" || calm() || entry < 1 || !(event.target instanceof Element)) return;
    if (event.target.closest("a,button,input,textarea,select,[contenteditable],h1,h2,p,li")) return;
    const form = frame.mix > .5 ? frame.to : frame.from;
    if (form.light < 1 || Math.hypot(event.clientX - form.x, event.clientY - form.y) > form.unit * .46) return;
    root.classList.add("nxs-field-dragging");
    Object.assign(inspection, { id: event.pointerId, startX: event.clientX, startY: event.clientY, targetX: inspection.x, targetY: inspection.y });
  };

  measure();
  draw(performance.now());
  // Images and fonts can change the reading lanes without resizing the window.
  const layout = new ResizeObserver(measure), content = document.getElementById("site-content");
  if (content) layout.observe(content);
  const listeners = new AbortController(), passive = { passive: true, signal: listeners.signal };
  for (const gesture of ["pointermove", "pointerdown", "keydown", "scroll", "touchstart", "focus", "resize"]) window.addEventListener(gesture, stirred, passive);
  window.addEventListener("resize", measure, passive);
  window.addEventListener("pointermove", move, passive);
  window.addEventListener("pointerdown", grab, passive);
  window.addEventListener("pointerup", release, passive);
  window.addEventListener("pointercancel", release, passive);
  window.addEventListener("blur", leave, passive);
  root.addEventListener("pointerleave", leave, passive);

  return {
    soft,
    resume: () => { if (asleep) stirred(); else resume(); },
    /** Calm pages repaint only when they are scrolled. */
    repaint: () => { if (calm() && !document.hidden) draw(performance.now()); },
    detach() { listeners.abort(); layout.disconnect(); cancelAnimationFrame(frameId); release(); field?.destroy(); canvas.remove(); root.classList.remove("nxs-no-field"); },
  };
}
