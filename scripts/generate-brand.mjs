#!/usr/bin/env node
/**
 * @module scripts/generate-brand
 * @description Il marchio NexusNXS, uno solo per sito, web app, app per PC, installer, Control e orologio: il nucleo stesso, una
 * sfera col cuore acceso e il suo anello di polvere, inclinati come nel corpo vivo (web/src/nexus-core.ts). La geometria nasce
 * qui una volta e diventa PNG, ICO, WebP e vettori Android. Uso: node scripts/generate-brand.mjs, poi npm run brand:sync e
 * node scripts/generate-installer-art.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// #region Geometria

/** Inclinazione dell'anello, la stessa del nucleo; raggi in unità della sfera. */
const LEAN = 0.36;
const OUTER = { rx: 1.66, ry: 0.6, y: 0 };
/** Il bordo interno si avvicina a quello esterno dietro la sfera: l'anello lì si assottiglia fino a sparire. */
const FINE = { rx: 1.5, ry: 0.5, y: -0.078 };
/** In piccolo l'anello è più pieno, o svanirebbe. */
const BOLD = { rx: 1.4, ry: 0.41, y: -0.105 };
const STEPS = 72;
const COS = Math.cos(LEAN), SIN = Math.sin(LEAN);

const on = (ring, turn, grow = 0) => {
  const x = Math.cos(turn) * (ring.rx + grow), y = Math.sin(turn) * (ring.ry + grow) + ring.y;
  return [x * COS - y * SIN, x * SIN + y * COS];
};
const walk = (from, to, point) => Array.from({ length: STEPS + 1 }, (_, i) => point(from + (to - from) * i / STEPS));
/** Istante in cui la curva attraversa il cerchio di raggio `radius`, tra `from` (fuori) e `to` (dentro). */
const crossing = (ring, radius, from, to, grow = 0) => {
  let out = from, inside = to;
  for (let i = 0; i < 40; i += 1) { const middle = (out + inside) / 2; if (Math.hypot(...on(ring, middle, grow)) > radius) out = middle; else inside = middle; }
  return (out + inside) / 2;
};

/** Le tre parti piene del marchio, in unità della sfera: calotta sopra l'anello, calotta sotto, anello che passa davanti e dietro. */
export function brandShapes(gap = 0.07, INNER = FINE) {
  const cap = (ring, grow, upper) => {
    // Il bordo dell'anello che attraversa la sfera davanti, staccato di `gap`.
    const right = crossing(ring, 1, 0, Math.PI / 2, grow), left = crossing(ring, 1, Math.PI, Math.PI / 2, grow);
    const edge = walk(left, right, (turn) => on(ring, turn, grow));
    const start = Math.atan2(edge.at(-1)[1], edge.at(-1)[0]); let end = Math.atan2(edge[0][1], edge[0][0]);
    if (upper) { while (end > start) end -= Math.PI * 2; } else { while (end < start) end += Math.PI * 2; }
    return [...edge, ...walk(start, end, (angle) => [Math.cos(angle), Math.sin(angle)]).slice(1, -1)];
  };
  const hidden = 1 + gap, back = (ring) => [crossing(ring, hidden, 0, -Math.PI / 2), crossing(ring, hidden, -Math.PI, -Math.PI / 2)];
  const [outRight, outLeft] = back(OUTER), [inRight, inLeft] = back(INNER);
  const ring = [...walk(outRight, outLeft + Math.PI * 2, (turn) => on(OUTER, turn)), ...walk(inLeft + Math.PI * 2, inRight, (turn) => on(INNER, turn))];
  return { above: cap(INNER, -gap, true), below: cap(OUTER, gap, false), ring };
}

/** Un solco dell'anello, da 0 (bordo esterno) a 1 (interno), aperto dove passa dietro la sfera. */
export function brandGroove(t, gap = 0.07) {
  const ring = Object.fromEntries(['rx', 'ry', 'y'].map((key) => [key, OUTER[key] + (FINE[key] - OUTER[key]) * t]));
  return walk(crossing(ring, 1 + gap, 0, -Math.PI / 2), crossing(ring, 1 + gap, -Math.PI, -Math.PI / 2) + Math.PI * 2, (turn) => on(ring, turn));
}

/** Tracciato SVG e Android: `cx`, `cy` centro, `radius` raggio della sfera. */
export const outline = (points, cx, cy, radius, digits = 2) => `M${points.map(([x, y]) => `${+(cx + x * radius).toFixed(digits)},${+(cy + y * radius).toFixed(digits)}`).join('L')}z`;

const within = (points, x, y) => points.reduce((inside, [ax, ay], i) => { const [bx, by] = points[(i || points.length) - 1]; return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !inside : inside; }, false);

/** Le stelle del corpo vero, solo quelle che cadono per intero nella sfera o nell'anello. */
export async function brandStars(count = 460) {
  const { coreStar, placeStar } = await import(pathToFileURL(path.join(root, 'web/src/nexus-core.ts')).href);
  const { above, below, ring } = brandShapes(), out = { x: 0, y: 0, z: 0, wave: 0 }, stars = [];
  for (const [kind, many] of [['body', count], ['dust', Math.round(count * 0.8)]]) for (let i = 0; i < many; i += 1) {
    const star = coreStar(kind, i, many);
    placeStar(out, star, 0, 0, { open: 0, voice: 0, out: 0, spun: 0.4 });
    const near = kind === 'body' ? 2.2 / (2.2 - 0.3 * out.z) * 0.9 : 1, x = out.x * near, y = out.y * near, size = (0.005 + 0.013 * star.seed ** 2 + 0.005 * out.z) * (kind === 'dust' ? 0.8 : 1);
    if (kind === 'body' && (out.z < -0.3 || Math.hypot(x, y) < 0.2)) continue;
    if (![[size, 0], [-size, 0], [0, size], [0, -size]].every(([dx, dy]) => (kind === 'body' ? [above, below] : [ring]).some((shape) => within(shape, x + dx, y + dy)))) continue;
    stars.push({ x, y, size, tint: star.tint, front: Math.min(1, 0.45 + 0.55 * out.z) });
  }
  return stars;
}

// #endregion
// #region Disegno

const INKS = ['#FFFFFF', '#D6FFFF', '#9DC0FF', '#D0B8FF'];
/** Vetro scuro col cuore acceso e un filo di luce sul bordo; in piccolo, dove il vetro sarebbe un buco, un corpo pieno. */
const GLASS = [[0, '#FFFFFF'], [0.07, '#D2FFFF'], [0.17, '#4BE7E9'], [0.36, '#14707F'], [0.68, '#0B3A4F'], [0.92, '#114B73'], [1, '#3FA9D6']];
const SOLID = [[0, '#FFFFFF'], [0.24, '#A6F9F9'], [0.62, '#35BFCF'], [1, '#1F6FA6']];
const RING = [[0, '#EAFFFF'], [0.34, '#5FEDEE'], [0.72, '#5B8CFF'], [1, '#A07BFF']];
const stops = (list) => list.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join('');

/** Sotto `detailed` px le stelle sarebbero sporco: resta il segno pieno, con l'aria tra anello e sfera più larga. */
async function svg(size, { radius, plate = false, detailed = size >= 96 }) {
  const middle = size / 2, r = size * radius, { above, below, ring } = brandShapes(size <= 32 ? 0.15 : size < 96 ? 0.12 : 0.07, detailed ? FINE : BOLD);
  const line = (t) => outline(brandGroove(t), middle, middle, r).slice(0, -1);
  const plain = (id, list) => `<radialGradient id="${id}" cx="50%" cy="50%" r="50%">${list.map(([at, color, alpha]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${alpha}"/>`).join('')}</radialGradient>`;
  // Il cielo dietro il marchio: poche stelle lontane, sempre le stesse.
  const sky = plate && detailed ? Array.from({ length: 46 }, (_, i) => { const x = ((i * 0.7548777) % 1) * 0.86 + 0.07, y = ((i * 0.5698403) % 1) * 0.86 + 0.07; return Math.hypot(x - 0.5, y - 0.5) < 0.27 ? '' : `<circle cx="${(x * size).toFixed(1)}" cy="${(y * size).toFixed(1)}" r="${(size * (0.0007 + 0.0011 * ((i * 0.317) % 1))).toFixed(2)}" fill="${INKS[i % 4]}" fill-opacity="${(0.18 + 0.4 * ((i * 0.618) % 1)).toFixed(2)}"/>`; }).join('') : '';
  const stars = detailed ? (await brandStars()).map((s) => `<circle cx="${(middle + s.x * r).toFixed(2)}" cy="${(middle + s.y * r).toFixed(2)}" r="${(s.size * r).toFixed(2)}" fill="${INKS[s.tint]}" fill-opacity="${(0.3 + 0.65 * Math.max(0, s.front)).toFixed(2)}"/>`).join('') : '';
  const edge = size * 0.031, corner = size * 0.2344;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>
<radialGradient id="b" gradientUnits="userSpaceOnUse" cx="${middle}" cy="${middle}" r="${r}">${stops(detailed ? GLASS : SOLID)}</radialGradient>
<linearGradient id="r" gradientUnits="userSpaceOnUse" x1="${middle - 1.6 * r}" y1="${middle - 0.6 * r}" x2="${middle + 1.6 * r}" y2="${middle + 0.6 * r}">${stops(RING)}</linearGradient>
<radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#4BE7E9" stop-opacity=".34"/><stop offset="1" stop-color="#4BE7E9" stop-opacity="0"/></radialGradient>
${plain('h', [[0, '#FFFFFF', 1], [0.12, '#E6FFFF', 0.95], [0.3, '#4BE7E9', 0.5], [1, '#4BE7E9', 0]])}${plain('v', [[0, '#7A5CFF', 0.34], [1, '#4D80FF', 0]])}
<radialGradient id="s" gradientUnits="userSpaceOnUse" cx="${middle - 0.3 * r}" cy="${middle - 0.36 * r}" r="${1.5 * r}"><stop offset=".45" stop-color="#01060C" stop-opacity="0"/><stop offset="1" stop-color="#01060C" stop-opacity=".78"/></radialGradient>
<radialGradient id="e" gradientUnits="userSpaceOnUse" cx="${middle + 0.13 * r}" cy="${middle + 0.17 * r}" r="${1.2 * r}"><stop offset=".8" stop-color="#8FF6FF" stop-opacity="0"/><stop offset=".97" stop-color="#8FF6FF" stop-opacity=".62"/><stop offset="1" stop-color="#FFFFFF" stop-opacity=".95"/></radialGradient>
<filter id="f" x="-60%" y="-90%" width="220%" height="280%"><feGaussianBlur stdDeviation="${size * 0.022}"/></filter><filter id="n" x="-60%" y="-90%" width="220%" height="280%"><feGaussianBlur stdDeviation="${size * 0.006}"/></filter>
<clipPath id="c"><path d="${outline(ring, middle, middle, r)}"/></clipPath>
<radialGradient id="p" cx="50%" cy="42%" r="74%"><stop offset="0" stop-color="#0C3336"/><stop offset=".6" stop-color="#051315"/><stop offset="1" stop-color="#020405"/></radialGradient></defs>
${plate ? `<rect x="${edge}" y="${edge}" width="${size - edge * 2}" height="${size - edge * 2}" rx="${corner}" fill="url(#p)"/>` : ''}${sky}${detailed ? `<circle cx="${middle + r * 0.36}" cy="${middle + r * 0.3}" r="${r * 1.36}" fill="url(#v)"/><circle cx="${middle}" cy="${middle}" r="${r * 1.7}" fill="url(#g)"/><path d="${outline(ring, middle, middle, r)}" fill="url(#r)" opacity=".6" filter="url(#f)"/><path d="${outline(ring, middle, middle, r)}" fill="url(#r)" opacity=".55" filter="url(#n)"/>` : ''}
<path d="${outline(above, middle, middle, r)}${outline(below, middle, middle, r)}" fill="url(#b)"/>${detailed ? ['s', 'e'].map((id) => `<path d="${outline(above, middle, middle, r)}${outline(below, middle, middle, r)}" fill="url(#${id})"/>`).join('') + `<circle cx="${middle}" cy="${middle}" r="${r * 0.42}" fill="url(#h)"/>` : ''}<path d="${outline(ring, middle, middle, r)}" fill="url(#r)"/>${detailed ? `<g clip-path="url(#c)" fill="none">${[[0.06, '#FFFFFF', 0.75, 0.02], [0.3, '#02121C', 0.3, 0.012], [0.46, '#FFFFFF', 0.3, 0.008], [0.62, '#02121C', 0.36, 0.02], [0.82, '#FFFFFF', 0.24, 0.008]].map(([t, color, alpha, wide]) => `<path d="${line(t)}" stroke="${color}" stroke-opacity="${alpha}" stroke-width="${(wide * r).toFixed(2)}"/>`).join('')}</g>` : ''}${stars}</svg>`);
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
const plainPath = () => { const { above, below, ring } = brandShapes(0.15, BOLD); return [above, below, ring].map((shape) => outline(shape, 12, 12, 6.3)).join(''); };
const plain = () => `    <path android:fillColor="#FFFFFFFF"\n        android:pathData="${plainPath()}" />\n`;

async function launcher() {
  const r = 18.2, { above, below, ring } = brandShapes(0.09, { rx: 1.45, ry: 0.455, y: -0.09 }), at = (shape) => outline(shape, 54, 54, r);
  const item = ([offset, color]) => `                <item android:offset="${offset}" android:color="${color}" />\n`;
  const groups = new Map();
  for (const s of await brandStars(190)) { const key = `${INKS[s.tint]}" android:fillAlpha="${s.front > 0.7 ? 0.95 : 0.55}`; groups.set(key, (groups.get(key) || '') + dot(54 + s.x * r, 54 + s.y * r, s.size * r * 1.5)); }
  return `    <path android:pathData="${dot(54, 54, 31)}">
        <aapt:attr name="android:fillColor">
            <gradient android:type="radial" android:centerX="54" android:centerY="54" android:gradientRadius="31"
                android:startColor="#574BE7E9" android:endColor="#004BE7E9" />
        </aapt:attr>
    </path>
    <path android:pathData="${at(above)}${at(below)}">
        <aapt:attr name="android:fillColor">
            <gradient android:type="radial" android:centerX="54" android:centerY="54" android:gradientRadius="${r}">
${GLASS.map(item).join('')}            </gradient>
        </aapt:attr>
    </path>
    <path android:pathData="${at(above)}${at(below)}">
        <aapt:attr name="android:fillColor">
            <gradient android:type="radial" android:centerX="${N(54 + 0.13 * r)}" android:centerY="${N(54 + 0.17 * r)}" android:gradientRadius="${N(1.2 * r)}">
                <item android:offset="0.8" android:color="#008FF6FF" />
                <item android:offset="0.97" android:color="#9E8FF6FF" />
                <item android:offset="1" android:color="#F2FFFFFF" />
            </gradient>
        </aapt:attr>
    </path>
    <path android:pathData="${at(ring)}">
        <aapt:attr name="android:fillColor">
            <gradient android:type="linear" android:startX="${N(54 - 1.6 * r)}" android:startY="${N(54 - 0.6 * r)}" android:endX="${N(54 + 1.6 * r)}" android:endY="${N(54 + 0.6 * r)}">
${RING.map(item).join('')}            </gradient>
        </aapt:attr>
    </path>
${[[0.07, '#FFFFFF', 0.75, 0.4], [0.32, '#02121C', 0.3, 0.22], [0.62, '#02121C', 0.34, 0.3]].map(([t, color, alpha, wide]) => `    <path android:strokeColor="${color}" android:strokeAlpha="${alpha}" android:strokeWidth="${wide}"\n        android:pathData="${at(brandGroove(t, 0.09)).slice(0, -1)}" />\n`).join('')}${[...groups].map(([key, d]) => `    <path android:fillColor="${key}"\n        android:pathData="${d}" />\n`).join('')}`;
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
  const mark = { radius: 0.29 }, icon = { radius: 0.245, plate: true };
  const png = async (size, look) => sharp(await svg(size, look)).png({ compressionLevel: 9, palette: look.plate === true && size > 512, quality: 100, effort: 10, dither: 1 }).toBuffer();
  save('build/branding/nexus-mark.png', await png(1024, mark));
  save('build/icon.png', await png(1024, icon));
  // Nella barra della web app il segno è largo una ventina di pixel: quello pieno, nitido anche raddoppiato.
  save('web/src/assets/nexus-mark-ui.png', await png(128, { ...mark, detailed: false }));
  const images = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
    const look = size <= 48 ? { radius: 0.27, plate: true } : icon;
    images.push(size > 64 ? { size, png: await png(size, look) } : { size, rgba: await sharp(await svg(size, look)).ensureAlpha().raw().toBuffer() });
  }
  save('build/icon.ico', toIco(images));
  const site = [path.join(root, '..', '.SITE'), path.join(root, '..', '..', '.SITE')].find((folder) => fs.existsSync(path.join(folder, 'public')));
  if (site) fs.writeFileSync(path.join(site, 'public', 'nexus-mark.webp'), await sharp(await svg(184, mark)).webp({ quality: 92, alphaQuality: 100 }).toBuffer());
  const shared = 'android/shared-console/src/main/res/drawable/';
  save(`${shared}ic_control_foreground.xml`, vector(108, await launcher(), '<!-- Il marchio NexusNXS, lo stesso di web, PC e sito: generato da scripts/generate-brand.mjs, non modificare a mano. -->\n'));
  save(`${shared}ic_control_monochrome.xml`, vector(24, plain()));
  save('android/shared-console/src/main/java/local/nexus/console/ui/NexusMark.java', `package local.nexus.console.ui;\n\n/** Il marchio a una tinta, griglia 24. Generato da scripts/generate-brand.mjs: non modificare a mano. */\nfinal class NexusMark {\n    static final String PATH = "${plainPath()}";\n\n    private NexusMark() { }\n}\n`);
  save('android/NexusConsole/wear/src/main/res/drawable/ic_face_off.xml', vector(24, plain(), '<!-- Il marchio a luce bassa: AI spenta o PC che non risponde. -->\n', ' android:alpha="0.35"'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await write();

// #endregion