/**
 * @module web/core-render
 * @description Motore del nucleo di particelle: WebGPU nativo (posizioni calcolate nello shader WGSL), fallback
 * Canvas 2D, ritmo e risoluzione adattivi. Gira identico in un worker (OffscreenCanvas, indipendente dal
 * thread della pagina: il nucleo non si ferma quando la UI rende, scorre o compone) o sul thread principale.
 * Nessun accesso al DOM: dimensioni, area visibile, movimento ridotto e visibilità arrivano dall'host (Core.tsx).
 */
import { adaptQuality } from './adaptive-quality';
import { breatheCorePoint, coreBreath, coreZoom, CORE_BREATH_WGSL } from './core-breath';
import { CORE_ENERGY, CORE_TINT_ONLINE, coreMood, corePulse, paletteTint, pulseLift, type CorePalette, type CoreState } from './nexus-core';

export type { CoreState } from './nexus-core';
/** Energie degli stati: dal modulo condiviso `nexus-core` (stesse del sito e di Control). */
export const ENERGY = CORE_ENERGY;

// Tre popolazioni: guscio sferico, due anelli orbitali "HUD" a segmenti, nucleo interno.
const SPHERE = 5_200;
const RING = 900;
const INNER = 500;
const PARTICLES = SPHERE + RING * 2 + INNER;
const FALLBACK_PARTICLES = 1_600;
// Il canvas è SPREAD volte il riquadro del nucleo (styles.css): nella fioritura le particelle arrivano
// a ~2,7× il raggio e prima venivano tagliate di netto dal bordo del canvas ("chiuso in un box").
const SPREAD = 2;

// Ogni istanza è un quad; la posizione nasce da un hash dell'indice (distribuzione
// di Fibonacci sulla sfera, oppure orbite inclinate) e da onde dipendenti da tempo ed energia.
// Popolazioni: sfera di Fibonacci; anelli orbitali su piani inclinati opposti, segmenti
// luminosi che scorrono come dati; nucleo interno denso e più bianco che pulsa con l'energia.
// Respiro: tint.w è l'ampiezza (0 con movimento ridotto, sale piano all'avvio); `g` sfasa
// ogni particella, così il nucleo si scompone a onda (fiorisce o collassa) e si ricompone.
// Frammento: punto nitido con bordo antialias più un alone leggero, mai una macchia.
// Dissolvenza: oltre ~0,6 del canvas (cerchio) e a FEATHER px dai bordi visibili (u.clip, in NDC)
// la particella perde luce e dimensione fino a sparire nel vuoto; mai un taglio netto.
// Reazione (u.pulse): x = raggio del fronte d'onda, y = ampiezza (0 senza onda), w = luce (più bassa con il server
// non raggiungibile). L'onda parte dal cuore: i grani sul fronte si sollevano appena e si accendono, poi tutto torna composto.
// Forma di ogni stato (u.mode): x = energia accumulata nel tempo (le fasi avanzano, non si ricalcolano: un cambio di stato
// accelera il nucleo senza farlo saltare), y = ascolto (onde che entrano dal volto della sfera), z = pensiero (bracci a
// spirale che scorrono), w = voce (onde che partono dall'equatore). Gli ultimi tre valgono 0–1 e si mescolano.
// A riposo: veli di luce lenti sulla superficie, qualche grano che brilla, una cometa in testa a ogni anello.
// (I commenti stanno fuori dalla stringa: il testo WGSL entra intero nel bundle.)
const SHADER = /* wgsl */ `
struct U{time:f32,energy:f32,aspect:f32,scale:f32,tint:vec4f,clip:vec4f,feather:vec4f,mode:vec4f,pulse:vec4f};
@group(0)@binding(0)var<uniform>u:U;
${CORE_BREATH_WGSL}
struct Out{@builtin(position)position:vec4f,@location(0)local:vec2f,@location(1)glow:f32,@location(2)white:f32};
fn hash(n:f32)->f32{return fract(sin(n*12.9898)*43758.5453);}
fn rotY(p:vec3f,a:f32)->vec3f{let c=cos(a);let s=sin(a);return vec3f(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
fn rotX(p:vec3f,a:f32)->vec3f{let c=cos(a);let s=sin(a);return vec3f(p.x,c*p.y-s*p.z,s*p.y+c*p.z);}
fn rotZ(p:vec3f,a:f32)->vec3f{let c=cos(a);let s=sin(a);return vec3f(c*p.x-s*p.y,s*p.x+c*p.y,p.z);}
@vertex
fn vs(@builtin(vertex_index)vertex:u32,@builtin(instance_index)instance:u32)->Out{
let i=f32(instance);
let e0=hash(i);
var p:vec3f;
var br=1.;
var white=0.;
var sb=1.;
var g=0.;
if(instance<${SPHERE}u){
let ct=f32(${SPHERE});
let y=1.-(i/(ct-1.))*2.;
let ring=sqrt(max(0.,1.-y*y));
let th=2.39996323*i;
let wave=sin(u.time*.6+u.mode.x*1.4+e0*6.2831+y*4.);
var rd=.62+.05*wave*(.4+u.energy)+.05*(e0-.5)*u.energy;
let an=u.time*.08+u.mode.x*.22+u.mode.z*.35*sin(y*3.+u.time*.5);
let q=rotY(vec3f(cos(th)*ring,y,sin(th)*ring),an);
let hear=sin((1.-q.z)*8.+u.time*6.);
let say=sin(abs(y)*9.-u.time*8.)*(1.-y*y);
rd+=.075*u.mode.y*hear*smoothstep(-.4,.9,q.z)+.09*u.mode.w*say;
let veil=.5+.5*sin(q.x*2.1+q.y*3.2+u.time*.33+1.7*sin(q.y*2.6-q.z*1.9+u.time*.21));
let arm=pow(.5+.5*sin((th+an)*3.+y*7.-u.time*2.2),3.);
br=mix(.6+.85*veil*veil,.3+2.1*arm,u.mode.z)*(1.+.7*u.mode.y*hear*max(q.z,0.)+.8*u.mode.w*say);
rd+=.07*u.mode.z*(arm-.3);
let star=step(.985,e0)*pow(.5+.5*sin(u.time*1.3+e0*900.),6.);
p=q*rd;
br+=2.4*star;
white=max(.9*star,.35*u.mode.z*arm);
sb=1.+.7*star;
g=.04+(1.-y)*.07;
}else if(instance<${SPHERE + RING * 2}u){
let k=i-f32(${SPHERE});
let sd=k>=f32(${RING});
let j=select(k,k-f32(${RING}),sd);
let a=j/f32(${RING})*6.2831853;
let dir=select(1.,-1.,sd);
let sp=dir*(u.time*.12+u.mode.x*.35);
let rd=select(.88,.97,sd)+.012*(e0-.5);
p=vec3f(cos(a+sp)*rd,.006*(e0-.5),sin(a+sp)*rd);
p=rotX(p,select(.22,-.3,sd));
p=rotZ(p,select(.38,-.5,sd));
let da=fract(a*select(9.,14.,sd)/6.2831853-u.time*.15*dir);
let co=pow(fract(dir*a/6.2831853-u.time*.045-u.mode.x*.1),22.);
br=select(.25,1.7,da<select(.55,.35,sd))*(.6+.4*u.energy)+3.*co;
white=.4+.6*co;
sb=1.1+.9*co;
g=.17+j/f32(${RING})*.1;
}else{
let k=i-f32(${SPHERE + RING * 2});
let y=1.-(k/f32(${INNER - 1}))*2.;
let ring=sqrt(max(0.,1.-y*y));
let th=2.39996323*k;
let pu=(1.+.18*sin(u.time*1.2+u.mode.x*2.4+e0*3.)*(.3+u.energy))*(1.+.3*u.mode.y+.55*u.mode.w-.22*u.mode.z);
p=rotY(vec3f(cos(th)*ring,y,sin(th)*ring)*(.14+.1*e0)*pu,-u.time*.4);
white=.7;
br=.8+.6*u.energy;
sb=1.3;
}
let b=u.tint.w*cb(u.time,e0*.16+g);
p=bp(p,b,hash(i+3.),u.time)*mix(1.,cz(u.time),u.tint.w);
br*=1.-.26*abs(b);
let pr=length(p)-u.pulse.x;
let wv=u.pulse.y*exp(-pr*pr*36.);
p*=1.+.09*wv;
p=rotX(p,.35);
let dp=1./(2.2-p.z);
let cs=array<vec2f,4>(vec2f(-1.,-1.),vec2f(1.,-1.),vec2f(-1.,1.),vec2f(1.,1.));
let cn=cs[vertex];
let c=vec2f(p.x*dp/u.aspect,p.y*dp)*${(1.9 / SPREAD).toFixed(3)}*u.scale;
let ed=min(c-u.clip.xy,u.clip.zw-c)/u.feather.xy;
let fd=(1.-smoothstep(.56,.97,length(c*vec2f(u.aspect,1.))))*smoothstep(0.,1.,min(ed.x,ed.y));
let size=(.0035+.006*hash(i+7.))*(1.+u.energy*.6)*u.scale*sb*${(1 / SPREAD).toFixed(3)}*(.35+.65*fd);
var out:Out;
out.position=select(vec4f(c+cn*vec2f(size/u.aspect,size),0.,1.),vec4f(0.,0.,2.,1.),fd<.002);
out.local=cn;
out.glow=(.35+.65*(p.z*.5+.5))*(.55+.45*u.energy)*br*fd*u.pulse.w*(1.+1.4*wv);
out.white=white;
return out;
}
@fragment
fn fs(ip:Out)->@location(0)vec4f{
let d=dot(ip.local,ip.local);
if(d>1.){discard;}
let fo=(1.-smoothstep(.2,.55,d))*.85+exp(-d*5.)*.35;
let co=mix(u.tint.rgb,vec3f(.92,1.,1.),ip.white);
return vec4f(co*fo*ip.glow,fo*ip.glow);
}
`;

/** Area visibile del canvas in NDC [sinistra, basso, destra, alto] e sfumatura in NDC [x, y]. */
export type Clip = { rect: [number, number, number, number]; feather: [number, number] };
type Surface = HTMLCanvasElement | OffscreenCanvas;
/** Reazione del nucleo in un fotogramma: fronte e ampiezza dell'onda d'energia, tinta e luce secondo lo stato del server. */
type Reaction = { front: number; amp: number; tint: [number, number, number]; glow: number };
/** Forma dello stato in un fotogramma: energia accumulata e peso di ascolto, pensiero e voce (0–1). */
type Mode = { phase: number; listen: number; think: number; speak: number };
type Renderer = { frame: (time: number, energy: number, breath: number, clip: Clip, react: Reaction, mode: Mode) => void; resize: (width: number, height: number) => void; destroy: () => void };

// Tipi WebGPU minimi e locali: niente dipendenza @webgpu/types da installare.
/* eslint-disable @typescript-eslint/no-explicit-any */
type GpuAny = any;
const BUFFER_UNIFORM = 0x40;
const BUFFER_COPY_DST = 0x08;

async function webgpuRenderer(canvas: Surface): Promise<Renderer | null> {
  const gpu: GpuAny = (navigator as unknown as { gpu?: GpuAny }).gpu;
  if (!gpu) return null;
  const adapter: GpuAny = await gpu.requestAdapter({ powerPreference: 'low-power' }).catch(() => null);
  if (!adapter) return null;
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
  const uniforms = device.createBuffer({ size: 96, usage: BUFFER_UNIFORM | BUFFER_COPY_DST });
  const bindGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniforms } }] });
  const data = new Float32Array(24);
  let aspect = 1;
  let lost = false;
  device.lost.then(() => { lost = true; });
  return {
    resize: (width, height) => { aspect = width / Math.max(1, height); },
    frame: (time, energy, breath, clip, react, mode) => {
      if (lost) return;
      const { tint } = react;
      data.set([time, energy, aspect, Math.min(1, aspect < 1 ? aspect * 1.25 : 1), tint[0], tint[1], tint[2], breath, ...clip.rect, ...clip.feather, 0, 0,
        mode.phase, mode.listen, mode.think, mode.speak, react.front, react.amp, 0, react.glow]);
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
  const point = { x: 0, y: 0, z: 0 };
  const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  return {
    resize: (w, h) => { width = w; height = h; },
    frame: (time, energy, breath, clip, react, mode) => {
      const color = `rgb(${react.tint.map((value) => Math.round(value * 255)).join(' ')})`;
      context.clearRect(0, 0, width, height);
      context.fillStyle = color;
      context.globalCompositeOperation = 'lighter';
      const zoom = 1 + (coreZoom(time) - 1) * breath;
      const half = Math.min(width, height) / 2;
      const radius = half * 0.6 / SPREAD * zoom;
      const dpr = density();
      // Stessa dissolvenza dello shader, in pixel del canvas.
      const [left, bottom, right, top] = clip.rect;
      const edgeX = clip.feather[0] * width / 2, edgeY = clip.feather[1] * height / 2;
      const fade = (x: number, y: number) => (1 - smooth(0.56, 0.97, Math.hypot(x - width / 2, y - height / 2) / half))
        * smooth(0, 1, Math.min((x - (left + 1) * width / 2) / edgeX, ((right + 1) * width / 2 - x) / edgeX, (y - (1 - top) * height / 2) / edgeY, ((1 - bottom) * height / 2 - y) / edgeY));
      const angle = time * 0.08 + mode.phase * 0.22;
      for (let i = 0; i < FALLBACK_PARTICLES; i += 1) {
        const y = 1 - (i / (FALLBACK_PARTICLES - 1)) * 2;
        const ring = Math.sqrt(1 - y * y);
        const theta = 2.39996323 * i + angle;
        const seed = (i * 0.7548776662) % 1;
        // Stesso respiro del percorso WebGPU: scomposizione a onda dall'alto verso il basso.
        const b = breath * coreBreath(time, seed * 0.16 + 0.04 + (1 - y) * 0.07);
        const p = breatheCorePoint(point, Math.cos(theta) * ring, y, Math.sin(theta) * ring, b, seed, time);
        // Stessa onda d'energia dello shader: i grani sul fronte si sollevano e si accendono.
        const wv = react.amp > 0 ? pulseLift(Math.hypot(p.x, p.y, p.z) * 0.62, react.front, react.amp) : 0;
        if (wv > 0) { const lift = 1 + 0.09 * wv; p.x *= lift; p.y *= lift; p.z *= lift; }
        // Forma dello stato, come nello shader: ascolto dal volto della sfera, voce dall'equatore, pensiero a bracci.
        const hear = mode.listen * Math.sin((1 - p.z) * 8 + time * 6) * Math.max(0, p.z), say = mode.speak * Math.sin(Math.abs(y) * 9 - time * 8) * (1 - y * y);
        const wave = 1 + 0.06 * Math.sin(time * 0.6 + mode.phase * 1.4 + i + y * 4) * (0.4 + energy) + 0.12 * hear + 0.14 * say;
        const arm = mode.think > 0.01 ? 1 + mode.think * (1.4 * (0.5 + 0.5 * Math.sin(theta * 3 + y * 7 - time * 2.2)) ** 3 - 0.6) : 1;
        const depth = 1 / (2.2 - p.z);
        // Stessa resa del percorso WebGPU: particelle vicine più grandi e luminose.
        const front = Math.min(1, Math.max(0, p.z * 0.5 + 0.5));
        const sx = width / 2 + p.x * radius * wave * depth * 1.7, sy = height / 2 + p.y * radius * wave * depth * 1.7;
        const f = fade(sx, sy);
        if (f < 0.002) continue;
        const size = (1.2 + 2.4 * front) * dpr * (0.8 + 0.4 * energy) * (0.35 + 0.65 * f);
        const lift = react.glow * (1 + 1.4 * wv);
        context.globalAlpha = Math.min(1, (0.35 + 0.65 * front) * (0.6 + 0.4 * energy) * (1 - 0.26 * Math.abs(b)) * f * lift * arm * (1 + 0.6 * (hear + say)));
        context.fillRect(sx - size / 2, sy - size / 2, size, size);
      }
      // Anelli orbitali a segmenti, come nel percorso WebGPU.
      context.strokeStyle = color;
      context.lineWidth = Math.max(1, dpr * 1.2);
      for (const [index, [scale, tilt, dash]] of ([[1.42, 0.42, 9], [1.56, -0.55, 14]] as const).entries()) {
        const direction = index ? -1 : 1;
        const circumference = Math.PI * 2 * radius * scale;
        context.globalAlpha = (0.35 + 0.35 * energy) * react.glow;
        context.setLineDash([circumference / dash * 0.5, circumference / dash * 0.5]);
        context.lineDashOffset = -direction * 40 * (time * 0.3 + mode.phase);
        context.beginPath();
        context.ellipse(width / 2, height / 2, radius * scale, radius * scale * 0.34, tilt, 0, Math.PI * 2);
        context.stroke();
      }
      context.setLineDash([]);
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
  const react: Reaction = { front: 0, amp: 0, tint: coreMood(0).tint, glow: 1 };
  let backend = 'webgpu';
  let disposed = false;
  let frame = 0;
  let energy = energy0, target = energy0;
  // Le fasi avanzano con l'energia (integrale nel tempo): tempo × energia faceva schizzare la sfera a ogni cambio di stato.
  const mode: Mode = { phase: 0, listen: 0, think: 0, speak: 0 };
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
    const cap = saver ? 1.25 : backend === 'canvas' || size.touch ? 2 : 3;
    // Limite di qualità: almeno 1 pixel reale per pixel CSS; sugli schermi a densità semplice, 7 su 10.
    let ratio = Math.max(Math.min(size.dpr, cap) * quality, size.dpr > 1 ? 1 : 0.7);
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
  let qaAnnounced = false;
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
    const time = still ?? (reduced ? 0 : (clock - startedAt) / 1000);
    mode.phase = halted() ? time * energy : mode.phase + elapsed * energy;
    const voiced = 0.22 + 0.78 * level;
    mode.listen += ((state === 'listening' ? voiced : 0) - mode.listen) * ease(9);
    mode.speak += ((state === 'speaking' ? voiced : 0) - mode.speak) * ease(9);
    mode.think += ((state === 'thinking' ? 1 : state === 'responding' ? 0.6 : 0) - mode.think) * ease(2.2);
    focus += ((state === 'idle' || state === 'error' ? 0 : 1) - focus) * ease(2.4);
    const wanted = paletteTint(palette, time, halted());
    for (let index = 0; index < 3; index += 1) accentTint[index] += (wanted[index] - accentTint[index]) * moodStep;
    const mood = coreMood(offline, accentTint);
    // Il respiro entra piano (~3 s) dopo l'avvio; con movimento ridotto il nucleo resta composto.
    const ramp = reduced ? 0 : Math.min(1, Math.max(0, (time - 1.2) / 3));
    const breath = ramp * ramp * (3 - 2 * ramp) * (1 - 0.86 * focus);
    const wave = halted() ? { front: 0, amp: 0 } : corePulse((clock - pulse.at) / 1000, pulse.strength);
    react.front = wave.front; react.amp = wave.amp;
    react.tint = mood.tint; react.glow = mood.glow;
    // Fotogrammi pieni (60/120/144/240 Hz): sotto sforzo cala prima la densità, il ritmo solo per ultimo.
    tick += 1;
    if (!((throttle || rest) && tick % 2 === 1 && !halted())) renderer.frame(time, Math.min(energy, mood.energyCap), breath, clip, react, mode);
    if (still !== null && !qaAnnounced) { qaAnnounced = true; emit({ type: 'info', qa: 'ready' }); }
    if (!halted() && visible) frame = requestAnimationFrame(loop);
  };
  const wake = () => { cancelAnimationFrame(frame); last = 0; previous = 0; if (visible) frame = requestAnimationFrame(loop); };
  (async () => {
    renderer = await webgpuRenderer(canvas).catch(() => null);
    if (!renderer) { backend = 'canvas'; renderer = canvasRenderer(canvas, () => size.dpr); }
    if (disposed || !renderer) { renderer?.destroy(); return; }
    emit({ type: 'info', backend });
    apply();
    wake();
  })();
  return {
    send(message: CoreInput) {
      switch (message.type) {
        case 'size': size = message; apply(); if (halted()) wake(); break;
        case 'clip': clip = message.clip; if (halted()) wake(); break;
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
        case 'power': saver = message.saver; rest = saver && message.rest === true; apply(); break;
        case 'mood': offlineTarget = message.offline ? 1 : 0; if (halted()) wake(); break;
        case 'palette': palette = message.palette; if (halted()) wake(); break;
        case 'stats': emit({ type: 'stats', intervals: intervals.splice(0) }); break;
      }
    },
    destroy() { disposed = true; cancelAnimationFrame(frame); renderer?.destroy(); }
  };
}
