#!/usr/bin/env node
/**
 * @module scripts/generate-brand
 * @description Il marchio NexusNXS, uno solo per sito, web app, app per PC, installer, Control e orologio: il nucleo acceso e i
 * suoi due bracci, che girandogli attorno scrivono una N. Sono gli stessi bracci del corpo vivo (web/src/nexus-core.ts).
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
const FINE = { core: 0.21, gap: 0.345, wide: 0.182 };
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
function brandLine(across, look = FINE) {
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

// #endregion
// #region Disegno

const ARMS = [[0, '#2FD9E6'], [0.5, '#C9FBFF'], [1, '#8B6CFF']];
const PLATE = [[0, '#123A4B'], [0.6, '#0A1B2B'], [1, '#060E18']];
const HALO = [[0, '#7FEFFF', 0.56], [0.35, '#4BD8F0', 0.175], [1, '#4BD8F0', 0]];
/** Quanto è grande l'alone attorno al nucleo, in unità del segno. */
const HALO_SIZE = 1.15;
/** Grandezza del segno sulla parte visibile dell'icona: poco più di metà, col resto lasciato all'aria. */
const ON_PLATE = 0.288;
const stops = (list) => list.map(([at, color, alpha = 1]) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${alpha}"/>`).join('');

/** `plate`: fondo, 'round' ad angoli tondi (Windows, browser) o 'full' fino al bordo (il dispositivo lo ritaglia da sé). */
function svg(size, { radius, plate = '', small = size < 96 }) {
  const middle = size / 2, r = size * radius, { arms, core } = brandShapes(small ? BOLD : FINE), d = arms.map((arm) => outline(arm, middle, middle, r)).join('');
  const edge = plate === 'round' ? size * 0.031 : 0, side = size - edge * 2;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>
<linearGradient id="a" gradientUnits="userSpaceOnUse" x1="${middle - r}" y1="${middle - 0.9 * r}" x2="${middle + r}" y2="${middle + 0.9 * r}">${stops(ARMS)}</linearGradient>
<radialGradient id="p" cx="50%" cy="42%" r="75%">${stops(PLATE)}</radialGradient><radialGradient id="h">${stops(HALO)}</radialGradient></defs>
${plate ? `<rect x="${edge}" y="${edge}" width="${side}" height="${side}" rx="${plate === 'round' ? size * 0.2344 : 0}" fill="url(#p)"/>` : ''}${plate && !small ? `<circle cx="${middle}" cy="${middle}" r="${HALO_SIZE * r}" fill="url(#h)"/>` : ''}
<path d="${d}" fill="url(#a)"/><circle cx="${middle}" cy="${middle}" r="${core * r}" fill="#FFFFFF"/></svg>`);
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
const plainPath = () => { const { arms, core } = brandShapes(BOLD); return arms.map((arm) => outline(arm, 12, 12, 9.2)).join('') + dot(12, 12, core * 9.2); };
const plain = () => `    <path android:fillColor="#FFFFFFFF"\n        android:pathData="${plainPath()}" />\n`;

/** Icona Android: 108 di lato, 72 visibili; il telefono le dà la sua forma, l'orologio la fa tonda. */
const VISIBLE = 72;
const items = (list) => list.map(([at, color, alpha = 1]) => `                <item android:offset="${at}" android:color="#${Math.round(alpha * 255).toString(16).padStart(2, '0').toUpperCase()}${color.slice(1)}" />\n`).join('');
const paint = (pathData, gradient) => `    <path android:pathData="${pathData}">
        <aapt:attr name="android:fillColor">
            ${gradient}
        </aapt:attr>
    </path>\n`;
const radial = (y, radius, list) => `<gradient android:type="radial" android:centerX="54" android:centerY="${N(y)}" android:gradientRadius="${N(radius)}">
${items(list)}            </gradient>`;

const launcherPlate = () => paint('M0,0h108v108h-108z', radial(54 - 0.08 * VISIBLE, 0.75 * VISIBLE, PLATE));

function launcher() {
  const r = VISIBLE * ON_PLATE, { arms, core } = brandShapes();
  const linear = `<gradient android:type="linear" android:startX="${N(54 - r)}" android:startY="${N(54 - 0.9 * r)}" android:endX="${N(54 + r)}" android:endY="${N(54 + 0.9 * r)}">
${items(ARMS)}            </gradient>`;
  return `${paint(dot(54, 54, HALO_SIZE * r), radial(54, HALO_SIZE * r, HALO))}${paint(arms.map((arm) => outline(arm, 54, 54, r)).join(''), linear)}    <path android:fillColor="#FFFFFFFF"\n        android:pathData="${dot(54, 54, core * r)}" />\n`;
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
  const icon = { radius: ON_PLATE, plate: 'round' }, full = { radius: ON_PLATE, plate: 'full' };
  const png = async (size, look) => sharp(svg(size, look)).png({ compressionLevel: 9, palette: Boolean(look.plate) && size >= 512, quality: 100, effort: 10, dither: 1 }).toBuffer();
  save('build/icon.png', await png(1024, icon));
  // Per chi ritaglia l'icona da sé (schermata Home di telefoni e tablet): il fondo arriva al bordo.
  save('build/icon-full.png', await png(512, full));
  // Nella barra della web app il segno è largo una ventina di pixel: quello pieno, nitido anche raddoppiato.
  save('web/src/assets/nexus-mark-ui.png', await png(128, { radius: 0.43, small: true }));
  const images = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
    const look = size <= 48 ? { radius: size <= 24 ? 0.37 : 0.33, plate: 'round' } : icon;
    images.push(size > 64 ? { size, png: await png(size, look) } : { size, rgba: await sharp(svg(size, look)).ensureAlpha().raw().toBuffer() });
  }
  save('build/icon.ico', toIco(images));
  const site = [path.join(root, '..', '.SITE'), path.join(root, '..', '..', '.SITE')].find((folder) => fs.existsSync(path.join(folder, 'package.json')));
  if (!site) console.warn('sito non trovato: il suo logo resta quello di prima.');
  else save(path.relative(root, path.join(site, 'public', 'nexus-mark.webp')), await sharp(svg(184, { radius: 0.42 })).webp({ quality: 92, alphaQuality: 100 }).toBuffer());
  const shared = 'android/shared-console/src/main/res/drawable/';
  const note = '<!-- Il marchio NexusNXS, lo stesso di web, PC e sito: generato da scripts/generate-brand.mjs, non modificare a mano. -->\n';
  save(`${shared}ic_control_foreground.xml`, vector(108, launcher(), note));
  save(`${shared}ic_control_background.xml`, vector(108, launcherPlate(), note));
  save(`${shared}ic_control_monochrome.xml`, vector(24, plain()));
  save('android/shared-console/src/main/java/local/nexus/console/ui/NexusMark.java', `package local.nexus.console.ui;\n\n/** Il marchio a una tinta, griglia 24. Generato da scripts/generate-brand.mjs: non modificare a mano. */\nfinal class NexusMark {\n    static final String PATH = "${plainPath()}";\n    /** Il filo di un braccio, dal nucleo alla punta: posto e mezzo spessore (x, y, x, y) in unità del segno. */\n    static final float[] SPINE = { ${spine().map((value) => `${+value.toFixed(3)}f`).join(', ')} };\n\n    private NexusMark() { }\n}\n`);
  save('android/NexusConsole/wear/src/main/res/drawable/ic_face_off.xml', vector(24, plain(), '<!-- Il marchio a luce bassa: AI spenta o PC che non risponde. -->\n', ' android:alpha="0.35"'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await write();

// #endregion