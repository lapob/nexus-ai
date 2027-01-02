/**
 * @module web/core-render
 * @description Motore del nucleo di particelle: WebGPU nativo (posizioni calcolate nello shader WGSL), fallback
 * Canvas 2D, ritmo e risoluzione adattivi. Gira identico in un worker (OffscreenCanvas, indipendente dal
 * thread della pagina: il nucleo non si ferma quando la UI rende, scorre o compone) o sul thread principale.
 * Nessun accesso al DOM: dimensioni, area visibile, movimento ridotto e visibilità arrivano dall'host (Core.tsx).
 */
import { livingClock } from './doze.ts';
import { adaptQuality } from './adaptive-quality';
import { coreBreath, coreZoom, CORE_BREATH_WGSL, CORE_STAR_WGSL } from './core-breath';
import { CORE_ENERGY, CORE_TINT_ONLINE, coreMood, corePulse, coreStar, coreTints, paletteTint, placeStar, pulseLift, type CoreKind, type CorePalette, type CorePose, type CoreState } from './nexus-core';

export type { CoreState } from './nexus-core';
/** Energie degli stati: dal modulo condiviso `nexus-core` (stesse del sito e di Control). */
export const ENERGY = CORE_ENERGY;

// La materia condivisa (nexus-core): stelle della sfera, polvere in orbita, cuore.
const BODY = 4_700;
const DUST = 2_700;
const HEART = 500;
const PARTICLES = BODY + DUST + HEART;
/** Le stesse tre parti dove si disegna senza WebGPU. */
const FALLBACK = { body: 1_100, dust: 520, heart: 90 };
/** Raggio della sfera nello spazio del canvas. */
const RADIUS = 0.62;
// Il canvas è SPREAD volte il riquadro del nucleo (styles.css): nella fioritura le particelle arrivano
// a ~2,7× il raggio e prima venivano tagliate di netto dal bordo del canvas ("chiuso in un box").
const SPREAD = 2;
/** Quanto ci mettono le stelle a cadere e comporlo. */
const BIRTH_SECONDS = 1.7;

// Ogni istanza è un quad: posto e movimento vengono da CORE_STAR_WGSL (stesse formule di nexus-core), qui si aggiungono la
// luce e la proiezione. u.tint.w è l'ampiezza del respiro (0 con movimento ridotto, sale piano all'avvio).
// Frammento: punto nitido con bordo antialias più un alone leggero, mai una macchia.
// Dissolvenza: oltre ~0,6 del canvas (cerchio) e a FEATHER px dai bordi visibili (u.clip, in NDC)
// la particella perde luce e dimensione fino a sparire nel vuoto; mai un taglio netto.
// Reazione (u.pulse): x = raggio del fronte d'onda, y = ampiezza (0 senza onda), z = quanto blu e viola si staccano
// dall'accento, w = luce (più bassa con il server non raggiungibile). L'onda parte dal cuore: i grani sul fronte si sollevano
// appena e si accendono, poi tutto torna composto.
// Forma di ogni stato (u.mode): galassia, voce, verso fuori, giro compiuto (vedi CorePose).
// A riposo: veli di luce lenti sulla superficie e qualche stella che brilla.
// Nascita (u.birth.x, 0–1): ogni grano è una stella sparsa nello spazio visibile, cade verso il centro accelerando (prima le più vicine), gira con le
// altre e frena posandosi. Fa parte del cielo finché non arriva: la dissolvenza a cerchio vale solo per chi è già al suo posto.
// (I commenti stanno fuori dalla stringa: il testo WGSL entra intero nel bundle.)
const SHADER = /* wgsl */ `
struct U{time:f32,energy:f32,aspect:f32,scale:f32,tint:vec4f,clip:vec4f,feather:vec4f,mode:vec4f,pulse:vec4f,birth:vec4f};
@group(0)@binding(0)var<uniform>u:U;
${CORE_BREATH_WGSL}${CORE_STAR_WGSL}
struct Out{@builtin(position)position:vec4f,@location(0)local:vec2f,@location(1)glow:f32,@location(2)color:vec3f};
@vertex
fn vs(@builtin(vertex_index)vertex:u32,@builtin(instance_index)instance:u32)->Out{
let k=select(select(2u,1u,instance<${BODY + DUST}u),0u,instance<${BODY}u);
let i=f32(instance)-select(select(${BODY + DUST}.,${BODY}.,k==1u),0.,k==0u);
let n=select(${HEART}.,${BODY}.,k==0u);
let e0=fract(i*.7548776662);
let e1=fract(i*.569840291);
let y=1.-2.*(i+.5)/n;
let b=u.tint.w*cb(u.time,e0*.16+select(.04+(1.-y)*.07,.2,k==1u));
let q=ps(k,i,n,u.time,b,u.mode);
var p=q.xyz*${RADIUS}*mix(1.,cz(u.time),u.tint.w);
let v=.5+.5*sin(q.x*2.1+q.y*3.2+u.time*.33+1.7*sin(q.y*2.6-q.z*1.9+u.time*.21));
let star=step(.985,e0)*pow(.5+.5*sin(u.time*1.3+e0*900.),6.);
var br=mix(.55+.8*v*v,1.05,u.mode.x)+2.4*star;
var sb=1.+.7*star;
if(k==1u){br=.95+.9*v*v+.5*u.mode.y;sb=.9+.5*e1;}
if(k==2u){br=.7+.15*u.energy+.3*u.mode.y;sb=1.1;}
br*=(1.+1.5*q.w)*(1.-.26*abs(b));
let pr=length(p)-u.pulse.x;
let wv=u.pulse.y*exp(-pr*pr*36.);
p*=1.+.09*wv;
let dp=1./(2.2-p.z);
let cs=array<vec2f,4>(vec2f(-1.,-1.),vec2f(1.,-1.),vec2f(-1.,1.),vec2f(1.,1.));
let cn=cs[vertex];
let ow=fract(i*.6180339887+f32(k)*.37);
let asp=vec2f(u.aspect,1.);
let sk=mix(u.clip.xy,u.clip.zw,vec2f(fract(sin(i*12.9898)*4375.85),ow))*asp;
let tb=clamp((u.birth.x-.3*min(1.,length(sk)*.7)-.06*e1)/.64,0.,1.);
let lb=1.-(1.-tb*tb)*(1.-tb*tb);
let an=2.1*lb*(1.-lb);
let m=mix(sk,vec2f(p.x*dp,-p.y*dp)*${(1.9 / SPREAD).toFixed(3)}*u.scale,lb);
let c=vec2f(m.x*cos(an)-m.y*sin(an),m.x*sin(an)+m.y*cos(an))/asp;
let ed=min(c-u.clip.xy,u.clip.zw-c)/u.feather.xy;
let fd=(1.-lb*smoothstep(.62,.97,length(c*asp)))*smoothstep(0.,1.,min(ed.x,ed.y));
let size=(.004+.0065*fract(i*.317))*(1.+u.energy*.5)*u.scale*sb*${(1 / SPREAD).toFixed(3)}*(.35+.65*fd)*(.55+.45*lb);
let ro=fract(i*.1414213+.3);
let cool=mix(u.tint.rgb,select(vec3f(.6,.42,1.),vec3f(.3,.5,1.),ro<.92),.88*u.pulse.z);
var out:Out;
out.position=select(vec4f(c+cn*vec2f(size/u.aspect,size),0.,1.),vec4f(0.,0.,2.,1.),fd<.002);
out.local=cn;
out.glow=(.3+.7*clamp(p.z/${RADIUS}*.5+.5,0.,1.))*(.95+.15*u.energy)*max(br,0.)*fd*u.pulse.w*(1.+1.4*wv)*(.16+.84*lb)*min(1.,u.birth.x*12.);
out.color=mix(select(select(cool,u.tint.rgb,ro<.68),vec3f(.92,1.,1.),ro<.24),vec3f(.92,1.,1.),max(.4*f32(k==2u),.9*star));
return out;
}
@fragment
fn fs(ip:Out)->@location(0)vec4f{
let d=dot(ip.local,ip.local);
if(d>1.){discard;}
let fo=(1.-smoothstep(.2,.55,d))*.85+exp(-d*5.)*.35;
return vec4f(ip.color*fo*ip.glow,fo*ip.glow);
}
`;

/** Area visibile del canvas in NDC [sinistra, basso, destra, alto] e sfumatura in NDC [x, y]. */
export type Clip = { rect: [number, number, number, number]; feather: [number, number] };
type Surface = HTMLCanvasElement | OffscreenCanvas;
/** Reazione del nucleo in un fotogramma: fronte e ampiezza dell'onda d'energia, tinta, ricchezza di colori e luce secondo lo stato del server. */
type Reaction = { front: number; amp: number; tint: [number, number, number]; cool: number; glow: number };
/** Forma dello stato in un fotogramma: la posa condivisa (0–1), con il giro che avanza e non si ricalcola mai. */
type Mode = CorePose;
type Renderer = { frame: (time: number, energy: number, breath: number, clip: Clip, react: Reaction, mode: Mode, birth: number) => void; resize: (width: number, height: number) => void; destroy: () => void };

// Tipi WebGPU minimi e locali: niente dipendenza @webgpu/types da installare.
/* eslint-disable @typescript-eslint/no-explicit-any */
type GpuAny = any;
const BUFFER_UNIFORM = 0x40;
const BUFFER_COPY_DST = 0x08;

async function webgpuRenderer(canvas: Surface): Promise<Renderer | null> {
  const gpu: GpuAny = (navigator as unknown as { gpu?: GpuAny }).gpu;
  if (!gpu) return null;
  const adapter: GpuAny = await gpu.requestAdapter({ powerPreference: 'low-power' }).catch(() => null);
  // Un adattatore finto lo calcola il processore: il disegno in Canvas costa molto meno.
  if (!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) return null;
  const device: GpuAny = await adapter.requestDevice().catch(() => null);
  if (!device) return null;
  const context: GpuAny = (canvas as HTMLCanvasElement).getContext('webgpu' as '2d');
  if (!context) return null;
  const format = gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'premultiplied' });
  const module = device.createShaderModule({ code: SHADER });
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } }] },
    primitive: { topology: 'triangle-strip' }
  });
  const uniforms = device.createBuffer({ size: 112, usage: BUFFER_UNIFORM | BUFFER_COPY_DST });
  const bindGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniforms } }] });
  const data = new Float32Array(28);
  let aspect = 1;
  let lost = false;
  device.lost.then(() => { lost = true; });
  return {
    resize: (width, height) => { aspect = width / Math.max(1, height); },
    frame: (time, energy, breath, clip, react, mode, birth) => {
      if (lost) return;
      const { tint } = react;
      data.set([time, energy, aspect, Math.min(1, aspect < 1 ? aspect * 1.25 : 1), tint[0], tint[1], tint[2], breath, ...clip.rect, ...clip.feather, 0, 0,
        mode.open, mode.voice, mode.out, mode.spun, react.front, react.amp, react.cool, react.glow, birth]);
      device.queue.writeBuffer(uniforms, 0, data);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.draw(4, PARTICLES);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },
    destroy: () => { uniforms.destroy(); device.destroy(); }
  };
}

function canvasRenderer(canvas: Surface, density: () => number): Renderer | null {
  const context = (canvas as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D | null;
  if (!context) return null;
  let width = 1; let height = 1;
  const point = { x: 0, y: 0, z: 0, wave: 0 };
  // I posti si calcolano una volta; una tinta per volta, così il colore cambia quattro volte a fotogramma e non mille.
  const stars = (['dust', 'body', 'heart'] as CoreKind[]).flatMap((kind) => Array.from({ length: FALLBACK[kind] }, (_, index) => ({ star: coreStar(kind, index, FALLBACK[kind]), grain: (index * 0.317) % 1, rank: 1 - 2 * (index + 0.5) / FALLBACK[kind] })))
    .sort((a, b) => a.star.tint - b.star.tint);
  const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  return {
    resize: (w, h) => { width = w; height = h; },
    frame: (time, energy, breath, clip, react, mode, birth) => {
      const inks = coreTints(react.tint, react.cool).map((ink) => `rgb(${ink.map((value) => Math.round(value * 255)).join(' ')})`);
      context.clearRect(0, 0, width, height);
      context.globalCompositeOperation = 'lighter';
      const zoom = 1 + (coreZoom(time) - 1) * breath;
      const half = Math.min(width, height) / 2;
      const radius = half * RADIUS * 1.9 / SPREAD * zoom;
      const dpr = density();
      // Stessa dissolvenza dello shader, in pixel del canvas.
      const [left, bottom, right, top] = clip.rect;
      const edgeX = clip.feather[0] * width / 2, edgeY = clip.feather[1] * height / 2;
      const fade = (x: number, y: number, landed: number) => (1 - landed * smooth(0.62, 0.97, Math.hypot(x - width / 2, y - height / 2) / half))
        * smooth(0, 1, Math.min((x - (left + 1) * width / 2) / edgeX, ((right + 1) * width / 2 - x) / edgeX, (y - (1 - top) * height / 2) / edgeY, ((1 - bottom) * height / 2 - y) / edgeY));
      let ink = -1;
      for (const { star, grain, rank } of stars) {
        if (star.tint !== ink) { ink = star.tint; context.fillStyle = inks[ink]; }
        // Stesso respiro e stessa luce del percorso WebGPU.
        const b = breath * coreBreath(time, star.seed * 0.16 + (star.kind === 'dust' ? 0.2 : 0.04 + (1 - rank) * 0.07));
        const p = placeStar(point, star, time, b, mode);
        const wv = react.amp > 0 ? pulseLift(Math.hypot(p.x, p.y, p.z) * RADIUS, react.front, react.amp) : 0;
        const depth = (1 + 0.09 * wv) / (2.2 - p.z * RADIUS);
        // Nascita: la stessa caduta dello shader.
        const own = (grain + star.seed * 0.618) % 1;
        const fromX = ((left + (right - left) * ((star.seed * 4375.85) % 1)) * width) / 2, fromY = (-(bottom + (top - bottom) * own) * height) / 2;
        const fell = Math.min(1, Math.max(0, (birth - 0.3 * Math.min(1, Math.hypot(fromX, fromY) / half * 0.7) - 0.06 * grain) / 0.64)) ** 2;
        const landed = 1 - (1 - fell) ** 2, turn = 2.1 * landed * (1 - landed), cos = Math.cos(turn), sin = Math.sin(turn);
        const mx = fromX + (p.x * radius * depth - fromX) * landed, my = fromY + (p.y * radius * depth - fromY) * landed;
        const sx = width / 2 + mx * cos + my * sin, sy = height / 2 - mx * sin + my * cos;
        const f = fade(sx, sy, landed);
        if (f < 0.002) continue;
        const front = Math.min(1, Math.max(0, p.z * 0.5 + 0.5));
        // Su una superficie ridotta un grano sotto il pixel si spegnerebbe: resta visibile.
        const size = Math.max(1.1 * (0.35 + 0.65 * f), (0.9 + 1.5 * grain + 0.7 * front) * dpr * (dpr < 1.5 ? 1.5 : 1) * (0.8 + 0.4 * energy) * (0.35 + 0.65 * f));
        const veil = 0.5 + 0.5 * Math.sin(p.x * 2.1 + p.y * 3.2 + time * 0.33);
        context.globalAlpha = Math.min(1, Math.max(0, (0.3 + 0.7 * front) * (0.7 + 0.4 * energy) * (0.65 + 0.6 * veil) * (1 + 1.5 * p.wave) * (1 - 0.26 * Math.abs(b)) * (1 + 1.4 * wv) * f * react.glow * (0.16 + 0.84 * landed) * Math.min(1, birth * 12)));
        context.fillRect(sx - size / 2, sy - size / 2, size, size);
      }
      context.globalAlpha = 1;
    },
    destroy: () => {}
  };
}

/** Messaggi dall'host al motore (uguali per worker e thread principale). */
export type CoreInput =
  /** `touch`: telefono o tablet (puntatore grossolano): densità al massimo 2× e superficie ~2,5 Mpx. */
  | { type: 'size'; width: number; height: number; dpr: number; touch?: boolean }
  | { type: 'clip'; clip: Clip }
  | { type: 'energy'; target: number }
  /** Stato e livello della voce (0–1): danno al nucleo la forma dell'azione in corso. */
  | { type: 'mode'; state: CoreState; level: number }
  | { type: 'reduced'; reduced: boolean }
  | { type: 'visible'; visible: boolean }
  | { type: 'pulse'; strength: number }
  | { type: 'mood'; offline: boolean }
  /** Colore dell'accento scelto e, con i temi stagionali, la deriva animata (vedi `seasonPalette`). */
  | { type: 'palette'; palette: CorePalette }
  /** Profilo leggero: densità al massimo 1,25×. Con `rest` (batteria, risparmio dati, scelta dell'utente) anche 30 fps. */
  | { type: 'power'; saver: boolean; rest?: boolean }
  /** Pagina senza nessuno davanti: il tempo rallenta fino a fermarsi (`awake` false) o riprende da dov'era. */
  | { type: 'doze'; awake: boolean; at: number }
  | { type: 'stats' };
/** Notizie dal motore all'host: backend scelto, qualità adattiva, istante QA disegnato, intervalli tra fotogrammi. */
export type CoreOutput = { type: 'info'; backend?: string; quality?: string; qa?: 'ready' } | { type: 'stats'; intervals: number[] };

/**
 * Avvia il motore su `canvas`. `startedAt` è un tempo assoluto (timeOrigin + now) condiviso con l'host,
 * così il respiro del nucleo e quello della UI (--core-breath) restano allineati anche tra thread.
 * `still` (secondi reali, da `?nxs-qa-time`): un solo istante fisso, energia assestata, nessuna onda d'energia.
 */
export function startCoreEngine(canvas: Surface, startedAt: number, energy0: number, reduced0: boolean, emit: (message: CoreOutput) => void, still: number | null = null) {
  const now = () => performance.timeOrigin + performance.now();
  let renderer: Renderer | null = null;
  // Onda d'energia: istante d'avvio e intensità dell'ultima (una nuova più forte sostituisce quella in corso).
  const pulse = { at: -Infinity, strength: 0 };
  let offlineTarget = 0, offline = 0, lastMood = 0;
  // Tavolozza: il colore corrente insegue quello dell'accento con lo stesso passo dello stato del server.
  let palette: CorePalette = { base: [...CORE_TINT_ONLINE], drift: null, depth: 0 };
  const accentTint: [number, number, number] = [...CORE_TINT_ONLINE];
  const react: Reaction = { front: 0, amp: 0, tint: coreMood(0).tint, cool: 1, glow: 1 };
  let backend = 'webgpu';
  let disposed = false;
  let frame = 0;
  let energy = energy0, target = energy0;
  // Il giro avanza con l'energia (integrale nel tempo): tempo × energia faceva schizzare la sfera a ogni cambio di stato.
  const mode: Mode = { open: 0, voice: 0, out: 0, spun: 0 };
  let state: CoreState = 'idle', level = 0;
  let focus = 0; // quanto il nucleo è impegnato: più lo è, meno si disperde nel respiro e più la sua forma si legge
  let reduced = reduced0, visible = true;
  let clip: Clip = { rect: [-1, -1, 1, 1], feather: [0.08, 0.08] };
  let size: { width: number; height: number; dpr: number; touch?: boolean } = { width: 1, height: 1, dpr: 1 };
  // Risoluzione adattiva: densità reale dello schermo (fino a 3× in WebGPU, 2× in Canvas),
  // al massimo ~4K di pixel; se i fotogrammi rallentano scende, quando torna fluido risale.
  let quality = 1;
  let throttle = false; // ultima risorsa, a densità già minima: un fotogramma sì e uno no
  let saver = false, rest = false; // profilo leggero: densità contenuta; a riposo (batteria, scelta) anche ritmo dimezzato
  let calm = 0; // finestre fluide di fila: si risale solo dopo qualche secondo, senza altalena
  const apply = () => {
    // Sui telefoni (iPhone 3×, ProMotion 120 Hz) i grani sono già nitidi a 2×: oltre si pagava solo riempimento.
    // Senza WebGPU disegna spesso il processore: un pixel del nucleo per ogni pixel della pagina.
    const plain = backend === 'canvas' && !size.touch;
    const cap = plain ? 0.8 : saver ? 1.25 : size.touch ? 2 : 3;
    // Limite di qualità: almeno 1 pixel reale per pixel CSS; sugli schermi a densità semplice, 7 su 10.
    let ratio = Math.max(Math.min(size.dpr, cap) * quality, plain ? 0.5 : size.dpr > 1 ? 1 : 0.7);
    const budget = size.touch ? 2_500_000 : 3840 * 2160;
    if (size.width * size.height * ratio * ratio > budget) ratio = Math.sqrt(budget / Math.max(1, size.width * size.height));
    const width = Math.max(1, Math.round(size.width * ratio)), height = Math.max(1, Math.round(size.height * ratio));
    // Assegnare width/height rialloca la superficie anche a valori invariati: solo se cambiano davvero.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    renderer?.resize(canvas.width, canvas.height);
    emit({ type: 'info', quality: quality.toFixed(2) });
  };
  let last = 0;
  const spans: number[] = [];
  let previous = 0;
  const intervals: number[] = [];
  const adapt = (at: number) => {
    if (previous && intervals.length < 40_000) intervals.push(at - previous);
    previous = at;
    if (last && at - last < 250) spans.push(at - last); // salta pause e cambi scheda
    last = at;
    // ~0,5 s a 120 Hz: il nucleo si adatta prima che lo scatto si noti.
    if (spans.length < 60) return;
    const average = spans.reduce((sum, value) => sum + value, 0) / spans.length;
    const beat = spans.sort((a, b) => a - b)[6];
    spans.length = 0;
    const next = adaptQuality({ quality, throttle }, average, beat);
    const better = next.quality > quality || (throttle && !next.throttle);
    calm = better ? calm + 1 : 0;
    if (better && calm < 6) return;
    calm = 0;
    throttle = next.throttle;
    if (Math.abs(next.quality - quality) > 0.01) { quality = next.quality; apply(); }
  };
  let tick = 0;
  // Fermo: movimento ridotto o istante QA. Il loop non gira, ogni cambiamento ridisegna un fotogramma.
  const halted = () => reduced || still !== null;
  const living = livingClock(startedAt);
  // Niente da animare adesso: ogni cambiamento ridisegna un fotogramma e basta.
  const parked = () => halted() || living.stopped(now());
  let qaAnnounced = false;
  let birth = 0; // il nucleo si forma una volta sola, dalle stelle che ha attorno
  const loop = (at: number) => {
    if (disposed || !renderer) return;
    adapt(at);
    const clock = now();
    // Stato del server: transizione a tempo (~0,6 s), istantanea quando il nucleo è fermo.
    const elapsed = lastMood ? Math.min(0.25, (clock - lastMood) / 1000) : 0;
    const moodStep = halted() || !lastMood ? 1 : 1 - Math.exp(-elapsed * 3.5);
    lastMood = clock;
    offline += (offlineTarget - offline) * moodStep;
    // Stesso passo a 30, 60 o 240 Hz.
    const ease = (rate: number) => halted() ? 1 : 1 - Math.exp(-elapsed * rate);
    energy += (target - energy) * ease(2.6);
    birth = halted() ? 1 : Math.min(1, birth + Math.min(elapsed, 0.034) / BIRTH_SECONDS);
    const time = still ?? (reduced ? 0 : living.time(clock) / 1000);
    const talks = state === 'speaking' || state === 'responding';
    mode.spun = halted() ? time * 0.12 : mode.spun + elapsed * living.pace(clock) * (0.08 + 0.22 * energy + 0.3 * mode.voice);
    const loud = state === 'listening' || state === 'speaking' ? 0.22 + 0.78 * level : state === 'responding' ? 0.3 : 0;
    mode.voice += (loud - mode.voice) * ease(9);
    mode.out += ((talks ? 1 : 0) - mode.out) * ease(4);
    mode.open += ((state === 'thinking' ? 1 : 0) - mode.open) * ease(state === 'thinking' ? 2.6 : 3.6);
    focus += ((state === 'idle' || state === 'error' ? 0 : 1) - focus) * ease(2.4);
    const wanted = paletteTint(palette, time, halted());
    for (let index = 0; index < 3; index += 1) accentTint[index] += (wanted[index] - accentTint[index]) * moodStep;
    const mood = coreMood(offline, accentTint);
    // Il respiro entra piano (~3 s) dopo l'avvio; con movimento ridotto il nucleo resta composto.
    const ramp = reduced ? 0 : Math.min(1, Math.max(0, (time - 1.2) / 3));
    const breath = ramp * ramp * (3 - 2 * ramp) * (1 - 0.86 * focus);
    const wave = halted() ? { front: 0, amp: 0 } : corePulse((clock - pulse.at) / 1000, pulse.strength);
    react.front = wave.front; react.amp = wave.amp;
    react.tint = mood.tint; react.cool = mood.cool; react.glow = mood.glow;
    // Fotogrammi pieni (60/120/144/240 Hz): sotto sforzo cala prima la densità, il ritmo solo per ultimo.
    tick += 1;
    if (!((throttle || rest) && tick % 2 === 1 && !halted())) renderer.frame(time, Math.min(energy, mood.energyCap), breath, clip, react, mode, birth);
    if (still !== null && !qaAnnounced) { qaAnnounced = true; emit({ type: 'info', qa: 'ready' }); }
    if (visible && !parked()) frame = requestAnimationFrame(loop);
  };
  const wake = () => { cancelAnimationFrame(frame); last = 0; previous = 0; if (visible) frame = requestAnimationFrame(loop); };
  (async () => {
    renderer = await webgpuRenderer(canvas).catch(() => null);
    if (!renderer) { backend = 'canvas'; renderer = canvasRenderer(canvas, () => canvas.width / Math.max(1, size.width)); }
    if (disposed || !renderer) { renderer?.destroy(); return; }
    emit({ type: 'info', backend });
    apply();
    wake();
  })();
  return {
    send(message: CoreInput) {
      switch (message.type) {
        case 'size': size = message; apply(); if (parked()) wake(); break;
        case 'clip': clip = message.clip; if (parked()) wake(); break;
        // A nucleo fermo un cambio di stato ridisegna un frame.
        case 'energy': target = message.target; if (halted()) { energy = target; wake(); } break;
        case 'mode': state = message.state; level = Math.min(1, Math.max(0, message.level)); if (halted()) wake(); break;
        case 'reduced': reduced = message.reduced; wake(); break;
        case 'visible': visible = message.visible; wake(); break;
        case 'pulse': if (!halted()) {
          // Un'onda leggera (scrittura) non interrompe una più forte ancora visibile.
          const running = corePulse((now() - pulse.at) / 1000, pulse.strength).amp;
          if (message.strength >= running) { pulse.at = now(); pulse.strength = Math.max(0, Math.min(1, message.strength)); }
        } break;
        case 'doze': living.turn(message.awake, message.at); wake(); break;
        case 'power': saver = message.saver; rest = saver && message.rest === true; apply(); break;
        case 'mood': offlineTarget = message.offline ? 1 : 0; if (parked()) wake(); break;
        case 'palette': palette = message.palette; if (parked()) wake(); break;
        case 'stats': emit({ type: 'stats', intervals: intervals.splice(0) }); break;
      }
    },
    destroy() { disposed = true; cancelAnimationFrame(frame); renderer?.destroy(); }
  };
}
