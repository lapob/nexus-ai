#!/usr/bin/env node
/**
 * @module scripts/generate-brand
 * @description Il marchio NexusNXS, uno solo per sito, web app, app per PC, installer, Control e orologio: il nucleo acceso e i
 * suoi due bracci di stelle, che girandogli attorno scrivono una N. Sono gli stessi bracci del corpo vivo (web/src/nexus-core.ts).
 * La geometria nasce qui una volta e diventa PNG, ICO, WebP e vettori Android. Uso: node scripts/generate-brand.mjs, poi
 * npm run brand:sync e node scripts/generate-installer-art.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// #region Geometria

/** Il braccio che sale dal nucleo, gira in alto a sinistra e scende assottigliandosi; l'altro è lo stesso, a mezzo giro. */
const ARM = [[[0, 0], [-0.27, -0.34], [-0.4, -1.03], [-0.71, -0.86]], [[-0.71, -0.86], [-1.1, -0.64], [-1.08, 0.42], [-0.5, 1]]];
/** Nucleo, aria che lo stacca dai bracci e mezzo spessore. In piccolo tutto è più pieno, o svanirebbe. */
const FINE = { core: 0.205, gap: 0.3, wide: 0.178 };
const BOLD = { core: 0.235, gap: 0.36, wide: 0.205 };
const STEPS = 56;

const bezier = ([a, b, c, d], t) => [0, 1].map((k) => (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * b[k] + 3 * (1 - t) * t * t * c[k] + t ** 3 * d[k]);
const SPINE = (() => {
  const points = ARM.flatMap((curve, i) => Array.from({ length: STEPS + (i ? 0 : 1) }, (_, k) => bezier(curve, (k + i) / STEPS))), far = [0];
  for (let i = 1; i < points.length; i += 1) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return points.map(([x, y], i) => {
    const [ax, ay] = points[Math.max(0, i - 1)], [bx, by] = points[Math.min(points.length - 1, i + 1)], long = Math.hypot(bx - ax, by - ay), at = far[i] / far.at(-1);
    return { x, y, nx: -(by - ay) / long, ny: (bx - ax) / long, wide: Math.max(0, 1 - at ** 2) ** 0.82 * (0.6 + 0.4 * Math.min(1, at / 0.42)) };
  });
})();

/** Una linea che corre lungo il braccio, da -1 (bordo interno) a 1 (esterno): comincia dove finisce l'aria attorno al nucleo. */
export function brandLine(across, look = FINE) {
  const line = SPINE.map((p) => [p.x + p.nx * p.wide * look.wide * across, p.y + p.ny * p.wide * look.wide * across]);
  const first = line.findIndex(([x, y]) => Math.hypot(x, y) >= look.gap), [ax, ay] = line[first - 1], [bx, by] = line[first];
  const from = Math.hypot(ax, ay), t = (look.gap - from) / (Math.hypot(bx, by) - from);
  return [[ax + (bx - ax) * t, ay + (by - ay) * t], ...line.slice(first)];
}

/** Il filo del braccio per chi lo compone di stelle: 33 posti, dal nucleo alla punta. */
const spine = () => { const line = SPINE.filter((p) => Math.hypot(p.x, p.y) >= FINE.gap); return Array.from({ length: 33 }, (_, i) => line[Math.round(i * (line.length - 1) / 32)]).flatMap((p) => [p.x, p.y, p.nx * p.wide * FINE.wide, p.ny * p.wide * FINE.wide]); };

const turned = (points) => points.map(([x, y]) => [-x, -y]);

/** Le parti piene del marchio, in unità del segno: i due bracci e il raggio del nucleo. */
export function brandShapes(look = FINE) {
  const one = brandLine(1, look), two = brandLine(-1, look), from = Math.atan2(two[0][1], two[0][0]), to = Math.atan2(one[0][1], one[0][0]);
  // La punta interna segue il nucleo: un arco, non un taglio.
  const cap = Array.from({ length: 9 }, (_, i) => from + (to - from) * (i + 1) / 10).map((angle) => [Math.cos(angle) * look.gap, Math.sin(angle) * look.gap]);
  const arm = [...one, ...two.reverse(), ...cap];
  return { arms: [arm, turned(arm)], core: look.core };
}

/** Tracciato SVG e Android: `cx`, `cy` centro, `radius` grandezza del segno. */
export const outline = (points, cx, cy, radius, digits = 2) => `M${points.map(([x, y]) => `${+(cx + x * radius).toFixed(digits)},${+(cy + y * radius).toFixed(digits)}`).join('L')}z`;

const frac = (value) => value - Math.floor(value);

/** Le stelle dei bracci: fitte sulla scia, sempre più rade verso fuori. Mai sul nucleo. */
export function brandStars(count = 1300) {
  const stars = [];
  for (let i = 0; i < count; i += 1) {
    const e0 = frac(i * 0.7548776662), e1 = frac(i * 0.569840291 + (i % 251) ** 2 * 0.0618034), e2 = frac(i * 0.381966 + (i % 241) ** 2 * 0.0437);
    const p = SPINE[Math.floor(e0 * SPINE.length)], away = (e1 < 0.5 ? -1 : 1) * (1 + 2.7 * e2 ** 2.6) * (p.wide * FINE.wide + 0.03), half = i % 2 ? 1 : -1;
    const x = half * (p.x + p.nx * away), y = half * (p.y + p.ny * away);
    if (Math.hypot(x, y) < FINE.gap) continue;
    stars.push({ x, y, size: 0.0032 + 0.0115 * frac(i * 0.137) ** 5, tint: i % 4, light: 0.2 + 0.7 * frac(i * 0.41) });
  }
  return stars;
}

/** Le scie di luce dentro un braccio: dove corrono, quanto sono chiare e larghe, da dove a dove. */
const STRANDS = Array.from({ length: 26 }, (_, j) => ({ across: -0.96 + 1.92 * frac(j * 0.618 + 0.13), light: (0.1 + 0.5 * frac(j * 0.37) ** 2) * (j % 3 ? 1 : 0.8), dark: j % 3 === 0, wide: 0.006 + 0.022 * frac(j * 0.71) ** 2, from: 0.35 * frac(j * 0.29), to: 1 - 0.3 * frac(j * 0.53) }));
const strand = ({ across, from, to }, half) => { const line = brandLine(across), part = line.slice(Math.floor(line.length * from), Math.ceil(line.length * to)); return half > 0 ? part : turned(part); };

// #endregion
// #region Disegno

const INKS = ['#FFFFFF', '#BFFFFF', '#9DC0FF', '#D0B8FF'];
const ARMS = [[0, '#25D6E4'], [0.34, '#7CF3FF'], [0.5, '#E9FDFF'], [0.66, '#6F9BFF'], [1, '#8E5BFF']];
const CORE = [[0, '#FFFFFF'], [0.62, '#FFFFFF'], [0.86, '#C9FAFF'], [1, '#7FE9FF']];
const stops = (list) => list.map(([at, color, alpha = 1]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${alpha}"/>`).join('');

/** Sotto `detailed` px scie e stelle sarebbero sporco: resta il segno pieno. */
function svg(size, { radius, plate = false, detailed = size >= 96 }) {
  const middle = size / 2, r = size * radius, { arms, core } = brandShapes(detailed ? FINE : BOLD), d = arms.map((arm) => outline(arm, middle, middle, r)).join('');
  const blur = (id, amount) => `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${r * amount}"/></filter>`;
  const trails = detailed ? [1, -1].flatMap((half) => STRANDS.map((s) => `<path d="${outline(strand(s, half), middle, middle, r).slice(0, -1)}" stroke="${s.dark ? '#031022' : '#FFFFFF'}" stroke-opacity="${s.light.toFixed(2)}" stroke-width="${(s.wide * r).toFixed(2)}"/>`)).join('') : '';
  const stars = detailed ? brandStars().map((s) => `<circle cx="${(middle + s.x * r).toFixed(1)}" cy="${(middle + s.y * r).toFixed(1)}" r="${(s.size * r).toFixed(2)}" fill="${INKS[s.tint]}" fill-opacity="${s.light.toFixed(2)}"/>`).join('') : '';
  const edge = size * 0.031;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>
<linearGradient id="a" gradientUnits="userSpaceOnUse" x1="${middle - r}" y1="${middle - 0.9 * r}" x2="${middle + r}" y2="${middle + 0.9 * r}">${stops(ARMS)}</linearGradient>
<radialGradient id="p" cx="50%" cy="48%" r="72%">${stops([[0, '#0D2A4A'], [0.5, '#070F20'], [1, '#020308']])}</radialGradient>
<radialGradient id="h">${stops([[0, '#C8FBFF', 0.75], [0.3, '#6DEBFF', 0.32], [1, '#4BE7E9', 0]])}</radialGradient><radialGradient id="c">${stops(CORE)}</radialGradient>
${blur('f', 0.15)}${blur('n', 0.04)}<clipPath id="i"><path d="${d}"/></clipPath></defs>
${plate ? `<rect x="${edge}" y="${edge}" width="${size - edge * 2}" height="${size - edge * 2}" rx="${size * 0.2344}" fill="url(#p)"/>` : ''}${detailed ? `<path d="${d}" fill="url(#a)" opacity=".6" filter="url(#f)"/><path d="${d}" fill="url(#a)" opacity=".7" filter="url(#n)"/>` : ''}
<path d="${d}" fill="url(#a)"/><g clip-path="url(#i)" fill="none" stroke-linecap="round">${trails}</g>${stars}${detailed ? `<circle cx="${middle}" cy="${middle}" r="${core * r * 3.6}" fill="url(#h)"/>` : ''}<circle cx="${middle}" cy="${middle}" r="${core * r}" fill="url(#c)"/></svg>`);
}

const N = (value) => +value.toFixed(2);
const dot = (x, y, r) => `M${N(x - r)},${N(y)}a${N(r)},${N(r)} 0 1,0 ${N(2 * r)},0a${N(r)},${N(r)} 0 1,0 -${N(2 * r)},0z`;
const HEAD = '<?xml version="1.0" encoding="utf-8"?>\n';
const vector = (side, inner, comment = '', extra = '') => `${HEAD}${comment}<vector xmlns:android="http://schemas.android.com/apk/res/android"${inner.includes('aapt:') ? '\n    xmlns:aapt="http://schemas.android.com/aapt"' : ''}
    android:width="${side}dp" android:height="${side}dp"
    android:viewportWidth="${side}" android:viewportHeight="${side}"${extra}>
${inner}</vector>
`;

/** Segno a una tinta per notifiche, scorciatoie, icone a tema e quadrante. */
const plainPath = () => { const { arms, core } = brandShapes(BOLD); return arms.map((arm) => outline(arm, 12, 12, 10.4)).join('') + dot(12, 12, core * 10.4); };
const plain = () => `    <path android:fillColor="#FFFFFFFF"\n        android:pathData="${plainPath()}" />\n`;

function launcher() {
  const r = 26.5, { arms, core } = brandShapes(), d = arms.map((arm) => outline(arm, 54, 54, r)).join('');
  const items = (list) => list.map(([offset, color]) => `                <item android:offset="${offset}" android:color="${color}" />\n`).join('');
  const linear = (alpha = '') => `<gradient android:type="linear" android:startX="${N(54 - r)}" android:startY="${N(54 - 0.9 * r)}" android:endX="${N(54 + r)}" android:endY="${N(54 + 0.9 * r)}">
${items(ARMS.map(([at, color]) => [at, color.replace('#', `#${alpha}`)]))}            </gradient>`;
  const radial = (radius, list) => `<gradient android:type="radial" android:centerX="54" android:centerY="54" android:gradientRadius="${N(radius)}">
${items(list)}            </gradient>`;
  const paint = (path, name, gradient, extra = '') => `    <path android:pathData="${path}"${extra}>
        <aapt:attr name="android:${name}">
            ${gradient}
        </aapt:attr>
    </path>\n`;
  // Un vettore non sfuma: l'alone sono bordi sempre più larghi e più tenui.
  const halo = [[7, '0B'], [4.6, '12'], [2.6, '1E'], [1.1, '40']].map(([wide, alpha]) => paint(d, 'strokeColor', linear(alpha), ` android:strokeWidth="${wide}" android:strokeLineJoin="round"`)).join('');
  const trails = STRANDS.filter((_, j) => j % 2 === 0).flatMap((s) => [1, -1].map((half) => `    <path android:strokeColor="${s.dark ? '#031022' : '#FFFFFF'}" android:strokeAlpha="${N(s.light)}" android:strokeWidth="${N(s.wide * r * 0.9)}" android:strokeLineCap="round"\n        android:pathData="${outline(strand({ ...s, across: s.across * 0.94 }, half), 54, 54, r).slice(0, -1)}" />\n`)).join('');
  const groups = new Map();
  for (const s of brandStars(520)) { const key = `${INKS[s.tint]}" android:fillAlpha="${s.light > 0.55 ? 0.85 : 0.4}`; groups.set(key, (groups.get(key) || '') + dot(54 + s.x * r, 54 + s.y * r, Math.max(0.09, s.size * r * 1.25))); }
  return `${halo}${paint(d, 'fillColor', linear())}${trails}${[...groups].map(([key, path]) => `    <path android:fillColor="${key}"\n        android:pathData="${path}" />\n`).join('')}${paint(dot(54, 54, core * r * 3.4), 'fillColor', radial(core * r * 3.4, [[0, '#BFC8FBFF'], [0.3, '#526DEBFF'], [1, '#004BE7E9']]))}${paint(dot(54, 54, core * r), 'fillColor', radial(core * r, CORE))}`;
}

// #endregion
// #region Scrittura

/** ICO per Windows: bitmap a 32 bit fino a 64 px, che ogni programma legge, PNG oltre. */
function toIco(images) {
  const bodies = images.map(({ size, rgba, png }) => {
    if (png) return png;
    const mask = Math.ceil(size / 32) * 4 * size, out = Buffer.alloc(40 + size * size * 4 + mask);
    out.writeUInt32LE(40, 0); out.writeInt32LE(size, 4); out.writeInt32LE(size * 2, 8); out.writeUInt16LE(1, 12); out.writeUInt16LE(32, 14); out.writeUInt32LE(size * size * 4 + mask, 20);
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
      const from = (y * size + x) * 4, to = 40 + ((size - 1 - y) * size + x) * 4;
      out[to] = rgba[from + 2]; out[to + 1] = rgba[from + 1]; out[to + 2] = rgba[from]; out[to + 3] = rgba[from + 3];
    }
    return out;
  });
  const head = Buffer.alloc(6 + 16 * images.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size }, i) => { const at = 6 + i * 16; head[at] = head[at + 1] = size % 256; head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6); head.writeUInt32LE(bodies[i].length, at + 8); head.writeUInt32LE(offset, at + 12); offset += bodies[i].length; });
  return Buffer.concat([head, ...bodies]);
}

async function write() {
  const library = [path.join(root, 'node_modules'), path.join(root, '..', '.SITE', 'node_modules'), path.join(root, '..', '..', '.SITE', 'node_modules')].map((base) => path.join(base, 'sharp', 'package.json')).find((file) => fs.existsSync(file));
  if (!library) throw new Error('sharp non trovato (né qui né in ../.SITE).');
  const { createRequire } = await import('node:module');
  const sharp = createRequire(library)(path.dirname(library));
  const save = (file, body) => { fs.writeFileSync(path.join(root, file), body); console.log(`${file} · ${(body.length / 1024).toFixed(1)} KiB`); };
  const mark = { radius: 0.37 }, icon = { radius: 0.31, plate: true };
  const png = async (size, look) => sharp(svg(size, look)).png({ compressionLevel: 9, palette: look.plate === true && size > 512, quality: 100, effort: 10, dither: 1 }).toBuffer();
  save('build/icon.png', await png(1024, icon));
  // Nella barra della web app il segno è largo una ventina di pixel: quello pieno, nitido anche raddoppiato.
  save('web/src/assets/nexus-mark-ui.png', await png(128, { radius: 0.45, detailed: false }));
  const images = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
    const look = size <= 48 ? { radius: size <= 24 ? 0.4 : 0.36, plate: true } : icon;
    images.push(size > 64 ? { size, png: await png(size, look) } : { size, rgba: await sharp(svg(size, look)).ensureAlpha().raw().toBuffer() });
  }
  save('build/icon.ico', toIco(images));
  const site = [path.join(root, '..', '.SITE'), path.join(root, '..', '..', '.SITE')].find((folder) => fs.existsSync(path.join(folder, 'public')));
  if (site) fs.writeFileSync(path.join(site, 'public', 'nexus-mark.webp'), await sharp(svg(184, mark)).webp({ quality: 92, alphaQuality: 100 }).toBuffer());
  const shared = 'android/shared-console/src/main/res/drawable/';
  save(`${shared}ic_control_foreground.xml`, vector(108, launcher(), '<!-- Il marchio NexusNXS, lo stesso di web, PC e sito: generato da scripts/generate-brand.mjs, non modificare a mano. -->\n'));
  save(`${shared}ic_control_monochrome.xml`, vector(24, plain()));
  save('android/shared-console/src/main/java/local/nexus/console/ui/NexusMark.java', `package local.nexus.console.ui;\n\n/** Il marchio a una tinta, griglia 24. Generato da scripts/generate-brand.mjs: non modificare a mano. */\nfinal class NexusMark {\n    static final String PATH = "${plainPath()}";\n    /** Il filo di un braccio, dal nucleo alla punta: posto e mezzo spessore (x, y, x, y) in unità del segno. */\n    static final float[] SPINE = { ${spine().map((value) => `${+value.toFixed(3)}f`).join(', ')} };\n\n    private NexusMark() { }\n}\n`);
  save('android/NexusConsole/wear/src/main/res/drawable/ic_face_off.xml', vector(24, plain(), '<!-- Il marchio a luce bassa: AI spenta o PC che non risponde. -->\n', ' android:alpha="0.35"'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await write();

// #endregion