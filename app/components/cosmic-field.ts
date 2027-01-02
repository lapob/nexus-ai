/**
 * The living field behind the site: one body of stars that never stands still under the scroll. Every chapter has its
 * own form, every form changes with the reading (a tangle unwinds, a laptop opens, five bodies become one) and the same
 * grains travel from one into the next. The graphics card places every grain; the page only says where the reader is.
 */
import { coreStar } from "./nexus-core.ts";

/** Forms by name, as written in `data-cosmic-form`; the number is the branch of the shader. */
export const FORMS = { core: 0, helix: 1, gestures: 2, reactor: 3, laptop: 4, voice: 5, saturn: 6, infinity: 7, cage: 8, horizon: 9, tide: 10 } as const;
export type FormName = keyof typeof FORMS;

/** Where a form is in the page: centre and size in CSS pixels, light 0–1, its turn, and how far its own story has gone (0–1). */
export type FormPlace = { form: number; x: number; y: number; unit: number; light: number; yaw: number; pitch: number; phase: number };
export type FieldFrame = {
  from: FormPlace; to: FormPlace; mix: number;
  time: number; travel: number; rush: number; entry: number; sky: number; breath: number; dim: number; grains: number;
  halos: Float32Array; haloCount: number;
};

export const MAX_HALOS = 40;
export const SAND_COLUMNS = 36, SAND_ROWS = 24;

/**
 * Which part of a chapter's story is on screen. `at` is the reading position (3.25 = a quarter into the fourth chapter).
 * A form starts to change while it arrives (first third) and keeps changing until the next one has taken its grains.
 */
export function chapterPhase(at: number, last: number, hold = .46) {
  const index = Math.min(last, Math.max(0, Math.floor(at)));
  const along = Math.min(1, Math.max(0, at - index));
  const mix = index >= last ? 0 : Math.max(0, (along - hold) / (1 - hold));
  return { index, mix, from: index === 0 ? along : 1 / 3 + along * 2 / 3, to: mix / 3 };
}

const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec4 aSeed;
layout(location=1) in vec4 aBody;
layout(location=2) in vec4 aDisk;
uniform vec2 uView;
uniform vec4 uPlaceA, uPlaceB, uPoseA, uPoseB, uClock, uState;
uniform float uRatio, uGain;
uniform vec4 uHalo[${MAX_HALOS}];
uniform int uHalos;
uniform sampler2D uSand;
uniform vec3 uTint[4];
out vec4 vInk;
out float vSoft;
const float TAU = 6.2831853;
float ease(float t) { t = clamp(t, 0., 1.); return t*t*t*(t*(t*6. - 15.) + 10.); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 ball(float a, float b) { float y = 1. - 2.*a, w = sqrt(max(0., 1. - y*y)); return vec3(cos(b*TAU)*w, y, sin(b*TAU)*w); }
float breathAt(float stagger) {
  float cycle = uClock.x/11. - stagger, i = floor(cycle), f = cycle - i;
  float s = ease((f - .34)/.22)*(1. - ease((f - .66)/.3));
  return mod(i, 2.) < .5 ? s : -s;
}
vec3 loosen(vec3 p, float b) {
  float s = abs(b);
  if (s < .0001) return p;
  float flow = sin(p.x*4.1 + uClock.x*.21 + aSeed.x*TAU)*1.7 + cos(p.y*3.3 - uClock.x*.17)*1.7;
  if (b > 0.) { p.xy = rot(.38*s)*p.xy*(1. + .44*s*(.6 + .4*aSeed.w)) + vec2(cos(flow), sin(flow))*.13*s; p.z *= 1. + .44*s; }
  else { p.xy = rot(-1.05*s)*p.xy*(1. - .58*s*(.55 + .45*aSeed.w)) + vec2(cos(flow), sin(flow))*.035*s; p.z *= 1. - .58*s; }
  return p;
}
// The shared core: sphere, dense heart and the two arms of the mark; reading on, it opens into a galaxy.
vec3 core(float p) {
  float time = uClock.x/.8, open = ease(p*2.3), dust = step(.5, aBody.w)*step(aBody.w, 1.5);
  float b = uClock.w*breathAt(aSeed.x*.16 + mix(.04 + (1. - aBody.y)*.07, .2, dust))*(1. - open);
  vec3 q; float tilt;
  if (dust > .5) {
    float a = aDisk.y - time*.28 - p*1.6, far = aDisk.x*(1. + .16*open);
    q = loosen(vec3(cos(a)*far, aDisk.z, sin(a)*far), b*.6);
    q.xy = rot(.36*(1. - open))*q.xy; tilt = .86 + .24*open;
  } else {
    q = loosen(aBody.xyz, b);
    float a = aDisk.y - time*.7*(1. - .75*open) - p*2.4;
    q = mix(q, vec3(cos(a)*aDisk.x, aDisk.z, sin(a)*aDisk.x)*1.22, open);
    q.xz = rot(-time*.088 - p*1.2)*q.xz; tilt = .38 + .72*open;
  }
  q.yz = rot(tilt)*q.yz;
  if (dust > .5) q.z *= .3;
  return q*.272;
}
// Fewer steps: a tangle of thread that unwinds into one clear double helix.
vec3 helix(float p) {
  float s = aSeed.x, k = ease(p*1.35 - .12), a = s*TAU*3.;
  vec3 tangle = vec3(cos(a*2.)*(.24 + .11*cos(a*7./3.)), sin(a*3.)*(.24 + .1*sin(a*5./3.)), .22*sin(a*4. + .6)) + ball(aSeed.y, aSeed.z)*.022;
  float strand = step(.5, aSeed.y), turn = (s - .5)*TAU*(1.4 + 1.5*k) + strand*3.14159 + uClock.x*.16 + p*3.;
  float reach = aSeed.z < .2 ? fract(aSeed.z*37.)*2. - 1. : 1.;
  float along = aSeed.z < .2 ? (floor(s*22.) + .5)/22. : s;
  if (aSeed.z < .2) turn = (along - .5)*TAU*(1.4 + 1.5*k) + uClock.x*.16 + p*3.;
  vec3 clear = vec3(cos(turn)*.17*reach, (along - .5)*1.06, sin(turn)*.17*reach) + ball(aSeed.w, fract(aSeed.y*7.))*.011;
  return mix(tangle, clear, k);
}
// Five gestures, one assistant: five small bodies on one orbit fall into a single one.
vec3 gestures(float p) {
  float g = floor(aSeed.y*5.), k = ease(p*1.25 - .15), a = g*TAU/5. + uClock.x*.12 + p*4.2;
  vec3 own = ball(aSeed.x, aSeed.z);
  if (fract(aSeed.y*5.) > .84) { a = aSeed.x*TAU + p*4.2; return vec3(cos(a), sin(a)*.34, sin(a)*.9)*(.4 - .1*k) + own*.006; }
  float shell = aSeed.w > .9 ? .5 : 1.;
  return vec3(cos(a), sin(a)*.34, sin(a)*.9)*.4*(1. - k) + own*shell*mix(.085, .235, k);
}
// Rings that lie flat and rise one inside the other, like a gyroscope.
vec3 reactor(float p) {
  float n = floor(aSeed.y*8.), k = ease(p*1.1);
  float a = aSeed.x*TAU + uClock.x*(mod(n, 2.) < .5 ? .055 : -.04)*(1. + n*.2);
  if (n < 1.) return ball(aSeed.x, aSeed.z)*(.05 + .05*k)*sqrt(aSeed.w);
  float r = .09 + n*.052;
  vec3 q = vec3(cos(a)*r, sin(a)*r, 0.) + ball(aSeed.z, aSeed.w)*.006;
  q.yz = rot(k*(n*.52 + .3) + p*1.4)*q.yz;
  q.xy = rot(k*n*.75)*q.xy;
  return q;
}
// On your computer: the lid opens while you read.
vec3 laptop(float p) {
  float lid = mix(1.5, -.26, ease(p*1.45 - .1)), side = aSeed.y;
  vec2 q;
  if (side < .62) {
    float s = aSeed.x*4., f = fract(s), inner = step(.7, aSeed.z)*.035;
    vec2 h = vec2(.5 - inner, .31 - inner);
    q = s < 1. ? vec2(mix(-h.x, h.x, f), -h.y) : s < 2. ? vec2(h.x, mix(-h.y, h.y, f)) : s < 3. ? vec2(mix(h.x, -h.x, f), h.y) : vec2(-h.x, mix(h.y, -h.y, f));
    q += (vec2(aSeed.w, fract(aSeed.z*13.)) - .5)*.009;
  } else q = vec2(floor(aSeed.x*34.)/34. + .015 - .5, floor(aSeed.z*20.)/20. + .025 - .5)*vec2(.92, .55);
  bool base = fract(side*50.) < .4;
  if (base) return vec3(q.x*1.04, .2, q.y + .31);
  float v = .31 - q.y, wave = side < .62 ? 0. : .014*sin(q.x*14. + uClock.x*1.3 + p*9.)*sin(q.y*11. - uClock.x);
  return vec3(q.x, .2 - v*cos(lid), v*sin(lid) + wave);
}
// See what it is doing: a ring that listens, folds in thought, then speaks.
vec3 voice(float p) {
  float a = aSeed.x*TAU, layer = aSeed.y, think = ease(p*3. - .7)*(1. - ease(p*3. - 1.7)), speak = ease(p*2.4 - 1.2);
  float bars = pow(abs(sin(a*3. + uClock.x*.7)*sin(a*7. - uClock.x*1.1 + p*6.)), 1.6);
  float hush = .02*sin(a*9. - uClock.x*2.2);
  float r = .3 + hush*(1. - speak) + (layer - .5)*mix(.05, .1 + .36*bars, speak);
  vec3 q = vec3(cos(a)*r, sin(a)*r, (aSeed.z - .5)*.03);
  float fold = a*1. + uClock.x*.2 + p*3.;
  q = mix(q, vec3(cos(a)*(.27 + .1*cos(fold)*(layer*2. - 1.)*1.6), sin(a)*(.27 + .1*cos(fold)*(layer*2. - 1.)*1.6), .16*sin(fold)*(layer*2. - 1.)), think);
  return aSeed.z < .12 ? ball(aSeed.w, layer)*.06*(1. + .7*speak*sin(uClock.x*2.)) : q;
}
// A planet whose rings open, with a moon that passes in front.
vec3 saturn(float p) {
  if (aSeed.y < .46) return ball(aSeed.x, aSeed.z + uClock.x*.006 + p*.25)*.2;
  if (aSeed.y > .965) { float m = p*5. - 1.2 + uClock.x*.03; return vec3(cos(m)*.56, -.07*sin(m), sin(m)*.5) + ball(aSeed.x, aSeed.z)*.026; }
  float band = aSeed.z < .3 ? .27 + aSeed.w*.05 : aSeed.z < .82 ? .345 + aSeed.w*.085 : .455 + aSeed.w*.025, a = aSeed.x*TAU + uClock.x*.012/band + p*.8;
  vec3 q = vec3(cos(a)*band, 0., sin(a)*band);
  q.yz = rot(mix(.2, .92, ease(p)))*q.yz;
  q.xy = rot(.3)*q.xy;
  return q;
}
// One product, more ways of being there: two rings meet and become one endless line.
vec3 infinity(float p) {
  float a = aSeed.x*TAU + uClock.x*.05 + p*2.2, k = ease(p*1.4 - .1), side = cos(a) < 0. ? -1. : 1.;
  float d = 1. + sin(a)*sin(a);
  vec3 one = vec3(.52*cos(a)/d, .74*sin(a)*cos(a)/d, .1*sin(a));
  vec3 two = vec3(side*mix(.44, .27, p) + cos(a*2.)*.17, sin(a*2.)*.17, 0.);
  float t = aSeed.z*TAU + a*3., w = (.012 + .036*aSeed.y)*(1. + .5*sin(a*2. + uClock.x*.6));
  return mix(two, one, k) + vec3(cos(t)*w, sin(t)*w, cos(t*1.3)*w);
}
// Closed in light: the meridians fan out from one line until the heart is all inside.
vec3 cage(float p) {
  if (aSeed.y < .24) return ball(aSeed.x, aSeed.z)*(.1 + .008*sin(uClock.x*.9))*(aSeed.w > .8 ? .5 : 1.);
  float k = ease(p*2.6 - .2);
  if (aSeed.y < .74) {
    float lon = (floor(aSeed.z*14.) + .5)/14.*TAU*k + p*1.8 + uClock.x*.05, lat = (aSeed.x - .5)*3.1;
    return vec3(cos(lat)*cos(lon), sin(lat), cos(lat)*sin(lon))*.37;
  }
  float lat = ((floor(aSeed.z*7.) + .5)/7. - .5)*2.7, lon = aSeed.x*TAU*k + p*1.8 + uClock.x*.05;
  return vec3(cos(lat)*cos(lon), sin(lat), cos(lat)*sin(lon))*.37;
}
// The last sky: a wide inclined galaxy, winding up as the page ends.
vec3 horizon(float p) {
  float along = aSeed.x;
  if (aSeed.y < .12) return ball(aSeed.z, aSeed.x)*vec3(1., .6, 1.)*.09*aSeed.w;
  float r = .05 + pow(along, .8)*(.42 + .14*p);
  float a = step(.5, fract(aSeed.y*31.))*3.14159 + along*(2.2 + 2.9*p) + cos(aSeed.z*TAU)*.36*(1. - along*.6) + uClock.x*.045;
  return vec3(cos(a)*r, sin(a)*r*.36 + sin(aSeed.z*15.)*.018*(1. - along), sin(a)*r*.9);
}
// Inner pages: a quiet sea of light that swells and turns with the reading.
vec3 tide(float p) {
  float x = aSeed.x - .5, z = aSeed.y;
  float y = .055*sin(x*9. + uClock.x*.22 + p*7. + z*3.) + .03*sin(x*17. - uClock.x*.16 - p*5. + z*8.);
  return vec3(x*1.24, y*(1. + p) + (z - .5)*.2 - .05*sin(p*4.), z - .5);
}
vec3 shape(int f, float p) {
  if (f == 0) return core(p);
  if (f == 1) return helix(p);
  if (f == 2) return gestures(p);
  if (f == 3) return reactor(p);
  if (f == 4) return laptop(p);
  if (f == 5) return voice(p);
  if (f == 6) return saturn(p);
  if (f == 7) return infinity(p);
  if (f == 8) return cage(p);
  if (f == 9) return horizon(p);
  return tide(p);
}
vec4 seen(int f, vec4 place, vec4 pose) {
  vec3 q = shape(f, pose.w);
  q.xz = rot(-pose.x)*q.xz;
  q.yz = rot(pose.y)*q.yz;
  float near = f == 10 ? 1. : 1./(1. - .62*q.z);
  return vec4(place.xy + q.xy*near*place.z, q.z, place.w);
}
float clearOfText(vec2 at) {
  float fade = 0.;
  for (int i = 0; i < uHalos; i++) {
    vec4 r = uHalo[i];
    vec2 d = max(max(r.xz - at, at - r.yw), 0.);
    float w = max(0., 1. - length(d)/56.);
    fade = max(fade, w*w*(3. - 2.*w));
  }
  return 1. - .86*fade;
}
void main() {
  float drift = uClock.x, small = min(uView.x, uView.y), span = uView.y + 80.;
  vec2 sky = vec2(aBody.w > 2.5 ? aBody.x : aSeed.z, aBody.w > 2.5 ? aBody.y : aSeed.y);
  vec2 star = vec2(sky.x*uView.x + sin(drift*.09 + aSeed.x*TAU)*5., mod(sky.y*span - uClock.y*(.045 + aSeed.w*.12), span) - 40.);
  vec2 at; float light, size;
  if (aBody.w > 2.5) {
    at = star;
    light = (.16 + aSeed.w*.42)*(.8 + sin(drift*.45 + aSeed.x*TAU)*.2)*uState.y;
    size = .8 + pow(aSeed.w, 4.)*2.2;
    vSoft = 0.;
  } else {
    // Each grain leaves in its own moment: the form pours into the next one, it is never switched off.
    float m = ease((uState.x - aSeed.z*.38)/.62), away = 4.*m*(1. - m);
    vec4 a = m < 1. ? seen(int(uPoseA.z), uPlaceA, uPoseA) : vec4(0.), b = m > 0. ? seen(int(uPoseB.z), uPlaceB, uPoseB) : a;
    if (m >= 1.) a = b;
    vec2 way = b.xy - a.xy;
    at = mix(a.xy, b.xy, m);
    float swirl = aSeed.y*TAU + m*3.2;
    at += (vec2(-way.y, way.x)*(aSeed.x - .5)*.42 + vec2(cos(swirl), sin(swirl))*small*(.05 + .17*aSeed.w*aSeed.w))*away;
    float z = mix(a.z, b.z, m);
    light = mix(a.w, b.w, m)*(.42 + .58*clamp(.5 + z*1.7, 0., 1.))*(1. - .25*away);
    // A fast scroll stretches the body: near grains run ahead of the far ones.
    at.y -= uClock.z*(aSeed.w - .35)*small*.1;
    at += vec2(sin(drift*(.3 + aSeed.y*.4) + aSeed.x*TAU), cos(drift*(.25 + aSeed.z*.3) + aSeed.y*TAU))*(.7 + away*5.);
    // The body is made of the sky: every grain is a star that falls in, the nearest first, turns with the others and brakes as it lands.
    float pull = clamp((uState.z - .28*min(1., length(star - uPlaceA.xy)/max(uView.x, uView.y)*1.4) - .08*aSeed.y)/.64, 0., 1.), slow = 1. - pull*pull, landed = 1. - slow*slow;
    if (landed < 1.) {
      at = uPlaceA.xy + rot(-2.1*landed*(1. - landed))*(mix(star, at, landed) - uPlaceA.xy);
      light = mix(.05 + aSeed.w*aSeed.w*.2, light, landed);
    }
    size = 1.1 + pow(aSeed.w, 9.)*2.3 + z*.7;
    vSoft = step(.992, aSeed.w);
    size *= 1. + vSoft*4.6;
    light *= uGain*(.62 + .38*aSeed.w)*mix(1., .8, vSoft);
  }
  vec2 hand = texture(uSand, at/uView).xy;
  at += rot((aSeed.x - .5)*1.3)*hand*(.55 + .75*aSeed.z);
  vec2 rim = min(at, uView - at);
  float edge = clamp(min(rim.x, rim.y)/48., 0., 1.);
  light *= edge*edge*(3. - 2.*edge)*clearOfText(at)*uState.y*uState.w;
  vec3 tint = uTint[int(aDisk.w)];
  vInk = vec4(aBody.w > 2.5 ? mix(uTint[0], uTint[1], .3)*.86 : tint, clamp(light, 0., 1.));
  gl_Position = light < .004 ? vec4(2., 2., 0., 1.) : vec4(at.x/uView.x*2. - 1., 1. - at.y/uView.y*2., 0., 1.);
  gl_PointSize = max(1., size*uRatio);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 vInk;
in float vSoft;
out vec4 color;
void main() {
  vec2 q = gl_PointCoord*2. - 1.;
  float r = dot(q, q);
  if (r > 1.) discard;
  float a = vInk.a*mix(1. - smoothstep(.45, 1., r), .5*exp(-r*5.)*(1. - r) + .9*(1. - smoothstep(.012, .05, r)), vSoft);
  color = vec4(vInk.rgb*a, a);
}`;

const UNIFORMS = ["uView", "uPlaceA", "uPlaceB", "uPoseA", "uPoseB", "uClock", "uState", "uRatio", "uGain", "uHalo", "uHalos", "uSand", "uTint"] as const;

/** The field on one canvas; null where the browser has no WebGL2 (the page keeps its still light). `keep`: readable after painting. */
export function createCosmicField(canvas: HTMLCanvasElement, options: { grains: number; stars: number; tints: readonly (readonly number[])[]; random: () => number; keep: boolean }) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, powerPreference: "low-power", preserveDrawingBuffer: options.keep });
  if (!gl) return null;
  // Drawn by the processor when there is no graphics card to ask: every pixel and every grain then costs the whole computer.
  const named = gl.getExtension("WEBGL_debug_renderer_info");
  const soft = /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  const { grains, stars, random } = options, total = stars + grains, data = new Float32Array(total * 12);
  for (let i = 0; i < total; i++) {
    const grain = i - stars, kind = grain % 4 === 1 ? "dust" : grain % 12 === 0 ? "heart" : "body";
    const star = grain < 0 ? null : coreStar(kind, kind === "dust" ? grain >> 2 : grain * 1009 % grains, grains);
    data.set([random(), random(), random(), random(),
      ...(star ? [star.x, star.y, star.z, kind === "dust" ? 1 : kind === "heart" ? 2 : 0, star.far, star.arm, star.high, star.tint] : [random(), random(), 0, 3, 0, 0, 0, 0])], i * 12);
  }
  let place: Partial<Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>> = {};
  let ready = false, ratio = 1, width = 1, height = 1;
  const sand = new Float32Array(SAND_COLUMNS * SAND_ROWS * 2);
  let owned: (() => void)[] = [];

  const build = () => {
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader); gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.warn("Campo stellare non disponibile.", gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader)).join(" "));
      return false;
    }
    gl.useProgram(program);
    place = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (let slot = 0; slot < 3; slot++) { gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, 48, slot * 16); }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, SAND_COLUMNS, SAND_ROWS, 0, gl.RG, gl.FLOAT, sand);
    gl.uniform3fv(place.uTint!, options.tints.flat());
    gl.uniform1i(place.uSand!, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);
    owned = [() => gl.deleteProgram(program), () => gl.deleteBuffer(buffer), () => gl.deleteTexture(texture)];
    return true;
  };
  ready = build();
  if (!ready) return null;
  const lost = (event: Event) => { event.preventDefault(); ready = false; };
  const back = () => { ready = build(); };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", back);

  return {
    soft,
    resize(w: number, h: number, density: number) {
      width = w; height = h; ratio = density;
      const pixelWidth = Math.round(w * density), pixelHeight = Math.round(h * density);
      // Setting a canvas dimension clears it, even when the value is unchanged.
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    },
    /** How far the hand has moved the matter in each cell of the page (CSS pixels, x and y). */
    moveSand(offsets: Float32Array) {
      if (ready) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SAND_COLUMNS, SAND_ROWS, gl.RG, gl.FLOAT, offsets);
    },
    draw(frame: FieldFrame) {
      if (!ready) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(place.uView!, width, height);
      gl.uniform1f(place.uRatio!, ratio);
      for (const [spot, pose, form] of [[place.uPlaceA, place.uPoseA, frame.from], [place.uPlaceB, place.uPoseB, frame.to]] as const) {
        gl.uniform4f(spot!, form.x, form.y, form.unit, form.light);
        gl.uniform4f(pose!, form.yaw, form.pitch, form.form, form.phase);
      }
      gl.uniform4f(place.uClock!, frame.time, frame.travel, frame.rush, frame.breath);
      gl.uniform4f(place.uState!, frame.mix, frame.sky, frame.entry, frame.dim);
      // The same light with few grains or many, on a phone or on a wall: brightness follows how crowded the form is.
      const area = Math.max(frame.from.unit, 1) ** 2;
      gl.uniform1f(place.uGain!, Math.min(1, Math.max(.3, 1.02 * Math.sqrt(area * .05 / Math.max(1, frame.grains)))));
      gl.uniform1i(place.uHalos!, frame.haloCount);
      if (frame.haloCount) gl.uniform4fv(place.uHalo!, frame.halos.subarray(0, frame.haloCount * 4));
      gl.drawArrays(gl.POINTS, 0, Math.min(total, stars + Math.round(frame.grains)));
    },
    destroy() {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", back);
      owned.forEach((free) => free());
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
