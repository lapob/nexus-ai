#!/usr/bin/env node
/**
 * Grafica dell'installer Windows (build/installer.nsh): pannello, campo cartella, pulsanti, interruttore e nucleo
 * animato, disegnati in un canvas con lo stile dell'app e scritti nei soli formati che Windows apre senza librerie:
 * BMP a 24 bit e AVI RLE8 (controllo SysAnimate32). Ogni ingrandimento ha immagini proprie: niente viene stirato.
 * Riproducibile: seme fisso. Uso: node scripts/generate-installer-art.mjs → build/installer/<scala>/
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const find = (relative) => [path.join(root, 'node_modules'), path.join(root, '..', '.SITE', 'node_modules'), path.join(root, '..', '..', '.SITE', 'node_modules')]
  .map((base) => path.join(base, relative)).find((file) => fs.existsSync(file));
const playwrightPath = find('playwright/index.mjs');
if (!playwrightPath) { console.error('Playwright non trovato (né qui né in ../.SITE).'); process.exit(2); }
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const font = fs.readFileSync(find('@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).toString('base64');

const SCALES = [100, 125, 150, 175, 200];
const FRAMES = 120;
const FPS = 24;
const CORE = 224;
const LABELS = {
  it: { install: 'Installa', update: 'Aggiorna', reinstall: 'Reinstalla', open: 'Apri NexusNXS', remove: 'Disinstalla', cancel: 'Annulla', close: 'Chiudi', browse: 'Cambia' },
  en: { install: 'Install', update: 'Update', reinstall: 'Reinstall', open: 'Open NexusNXS', remove: 'Uninstall', cancel: 'Cancel', close: 'Close', browse: 'Change' }
};
const WIDTHS = { primary: 156, ghost: 108, small: 84 };
const KINDS = { install: 'primary', update: 'primary', reinstall: 'primary', open: 'primary', remove: 'primary', cancel: 'ghost', close: 'ghost', browse: 'small' };

/** BMP 24 bit dal buffer RGBA del canvas (righe dal basso, allineate a 4 byte). */
function toBmp(width, height, rgba) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * height);
  out.write('BM', 0); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14); out.writeInt32LE(width, 18); out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28); out.writeUInt32LE(row * height, 34);
  out.writeInt32LE(2835, 38); out.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const source = (y * width + x) * 4; const target = 54 + (height - 1 - y) * row + x * 3;
      out[target] = rgba[source + 2]; out[target + 1] = rgba[source + 1]; out[target + 2] = rgba[source];
    }
  }
  return out;
}

// Tavolozza del nucleo: quattro tinte sfumate sul fondo. L'indice 0 è il fondo, identico al pannello.
const BACKGROUND = [5, 8, 13];
const PALETTE = [BACKGROUND];
for (const tint of [[111, 236, 240], [176, 140, 255], [240, 252, 255], [108, 164, 255]]) {
  for (let step = 1; step <= 40; step += 1) PALETTE.push(tint.map((value, i) => Math.round(BACKGROUND[i] + (value - BACKGROUND[i]) * step / 40)));
}
const nearest = new Map();
function paletteIndex(r, g, b) {
  const key = (r << 16) | (g << 8) | b;
  let best = nearest.get(key);
  if (best === undefined) {
    let distance = Infinity;
    PALETTE.forEach((color, index) => {
      const d = (color[0] - r) ** 2 + (color[1] - g) ** 2 + (color[2] - b) ** 2;
      if (d < distance) { distance = d; best = index; }
    });
    nearest.set(key, best);
  }
  return best;
}

/** Un fotogramma RLE8: sequenze ripetute codificate, tratti vari in modalità assoluta. */
function rleFrame(width, height, rgba) {
  const out = [];
  for (let y = height - 1; y >= 0; y -= 1) {
    const line = Array.from({ length: width }, (_, x) => { const i = (y * width + x) * 4; return paletteIndex(rgba[i], rgba[i + 1], rgba[i + 2]); });
    let last = width; while (last > 0 && line[last - 1] === 0) last -= 1;
    // La riga si scrive per intero: il fondo in coda è una sola coppia ogni 255 punti.
    let x = 0;
    while (x < width) {
      let run = 1; while (x + run < width && run < 255 && line[x + run] === line[x]) run += 1;
      if (run >= 3 || x >= last) { out.push(run, line[x]); x += run; continue; }
      let count = 0;
      while (x + count < width && count < 254 && !(line[x + count] === line[x + count + 1] && line[x + count] === line[x + count + 2])) count += 1;
      if (count < 3) { for (let i = 0; i < count; i += 1) out.push(1, line[x + i]); x += count; continue; }
      out.push(0, count, ...line.slice(x, x + count)); if (count % 2) out.push(0);
      x += count;
    }
    out.push(0, 0);
  }
  out.push(0, 1);
  return Buffer.from(out.length % 2 ? [...out, 0] : out);
}

const chunk = (id, body) => { const head = Buffer.alloc(8); head.write(id, 0, 'latin1'); head.writeUInt32LE(body.length, 4); return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]); };
const list = (id, ...parts) => chunk('LIST', Buffer.concat([Buffer.from(id, 'latin1'), ...parts]));

/** AVI muto con soli fotogrammi chiave RLE8: è ciò che SysAnimate32 sa riprodurre da sé. */
function toAvi(size, frames) {
  const largest = Math.max(...frames.map((frame) => frame.length));
  const avih = Buffer.alloc(56);
  avih.writeUInt32LE(Math.round(1e6 / FPS), 0); avih.writeUInt32LE(largest * FPS, 4); avih.writeUInt32LE(0x10, 12);
  avih.writeUInt32LE(frames.length, 16); avih.writeUInt32LE(1, 24); avih.writeUInt32LE(largest, 28); avih.writeUInt32LE(size, 32); avih.writeUInt32LE(size, 36);
  const strh = Buffer.alloc(56);
  strh.write('vids', 0, 'latin1'); strh.write('mrle', 4, 'latin1'); strh.writeUInt32LE(1, 20); strh.writeUInt32LE(FPS, 24);
  strh.writeUInt32LE(frames.length, 32); strh.writeUInt32LE(largest, 36); strh.writeUInt32LE(10_000, 40); strh.writeUInt16LE(size, 52); strh.writeUInt16LE(size, 54);
  const strf = Buffer.alloc(40 + 256 * 4);
  strf.writeUInt32LE(40, 0); strf.writeInt32LE(size, 4); strf.writeInt32LE(size, 8); strf.writeUInt16LE(1, 12); strf.writeUInt16LE(8, 14);
  strf.writeUInt32LE(1, 16); strf.writeUInt32LE(size * size, 20); strf.writeUInt32LE(256, 32);
  PALETTE.forEach(([r, g, b], i) => { strf[40 + i * 4] = b; strf[41 + i * 4] = g; strf[42 + i * 4] = r; });
  const index = Buffer.alloc(frames.length * 16); let offset = 4;
  frames.forEach((frame, i) => {
    index.write('00dc', i * 16, 'latin1'); index.writeUInt32LE(0x10, i * 16 + 4); index.writeUInt32LE(offset, i * 16 + 8); index.writeUInt32LE(frame.length, i * 16 + 12);
    offset += 8 + frame.length;
  });
  const body = Buffer.concat([Buffer.from('AVI ', 'latin1'), list('hdrl', chunk('avih', avih), list('strl', chunk('strh', strh), chunk('strf', strf))),
    list('movi', ...frames.map((frame) => chunk('00dc', frame))), chunk('idx1', index)]);
  return chunk('RIFF', body);
}

/** Eseguita nella pagina: prepara i pennelli e li lascia su window. */
function preparePainters({ core, stars, labels, widths, kinds }) {
  const BG = '#05080d';
  const make = (w, h, s) => { const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s); const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = BG; g.fillRect(0, 0, c.width, c.height); g.scale(s, s); return [c, g]; };
  const data = (c, g) => { const d = g.getImageData(0, 0, c.width, c.height).data; let text = ''; for (let i = 0; i < d.length; i += 32768) text += String.fromCharCode(...d.subarray(i, i + 32768)); return { width: c.width, height: c.height, rgba: btoa(text) }; };
  const random = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  window.panel = (s) => {
    const [c, g] = make(264, 440, s); const rand = random(11);
    for (let i = 0; i < 90; i += 1) {
      const x = rand() * 264; const y = rand() * 440; const r = rand() < 0.88 ? 0.5 : 0.95;
      const alpha = 0.12 + rand() * 0.45; const mint = rand() < 0.25;
      // Il riquadro del nucleo e delle scritte resta fondo pieno.
      if (x > 18 && x < 246 && y > 74 && y < 366) continue;
      g.globalAlpha = alpha * Math.min(1, (264 - x) / 60); g.fillStyle = mint ? '#9ff5ee' : '#fff';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1; g.textAlign = 'center';
    g.fillStyle = '#eaf6f8'; g.font = '600 22px Geist'; g.fillText('NexusNXS', 132, 334);
    g.fillStyle = '#9fb4bc'; g.font = '400 12.5px Geist'; g.fillText(window.lang === 'it' ? 'Assistente AI open source' : 'Open source AI assistant', 132, 356);
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(window.paintCore(s, 0)[0], Math.round(20 * s), Math.round(76 * s));
    return data(c, g);
  };

  // Il nucleo di stelle dell'app (web/src/nexus-core.ts). Ogni parte ripete sé stessa attorno all'asse: finito il ciclo
  // l'immagine coincide con la prima e la giunta non si vede. La polvere vicina gira più in fretta di quella lontana.
  const inks = ['#f0fcff', '#6fecf0', '#6ca4ff', '#b08cff'];
  window.paintCore = (s, progress) => {
    const [c, g] = make(core, core, s); const middle = core / 2; const radius = 58;
    const glow = g.createRadialGradient(middle, middle, 0, middle, middle, radius * 0.5);
    glow.addColorStop(0, 'rgba(111,236,240,.42)'); glow.addColorStop(1, 'rgba(111,236,240,0)');
    g.fillStyle = glow; g.fillRect(0, 0, core, core);
    const up = Math.cos(0.38); const down = Math.sin(0.38); const lean = 0.36;
    for (const [index, star] of stars.entries()) {
      const dust = star.kind === 'dust'; const folds = dust ? 2 : 3;
      for (let fold = 0; fold < folds; fold += 1) {
        const turn = (fold + (dust ? -progress : progress)) * Math.PI * 2 / folds;
        let x; let y; let z;
        if (dust) {
          const angle = star.arm + turn; const px = Math.cos(angle) * star.far;
          x = px * Math.cos(lean) - star.high * Math.sin(lean); y = px * Math.sin(lean) + star.high * Math.cos(lean); z = Math.sin(angle) * star.far;
        } else { x = star.x * Math.cos(turn) + star.z * Math.sin(turn); y = star.y; z = star.z * Math.cos(turn) - star.x * Math.sin(turn); }
        const rise = dust ? Math.cos(0.86) : up; const fall = dust ? Math.sin(0.86) : down; const high = y * rise - z * fall; const deep = (y * fall + z * rise) * (dust ? 0.3 : 1); const near = 2.2 / (2.2 - 0.62 * deep); const front = Math.min(1, Math.max(0, 0.5 + 0.5 * deep));
        g.globalAlpha = (star.kind === 'heart' ? 0.8 : (0.2 + 0.72 * front) * (0.86 + 0.14 * Math.sin((progress + star.seed) * Math.PI * 2)));
        g.fillStyle = inks[star.tint];
        g.beginPath(); g.arc(middle + x * near * radius, middle + high * near * radius, (dust ? 0.34 : 0.4) + 0.5 * front * (0.5 + (index * 0.317) % 1), 0, Math.PI * 2); g.fill();
      }
    }
    g.globalAlpha = 1; g.fillStyle = '#f0fcff'; g.beginPath(); g.arc(middle, middle, 3.4, 0, Math.PI * 2); g.fill();
    return [c, g];
  };
  window.coreFrame = (s, progress) => data(...window.paintCore(s, progress));

  // Margine di 4 per l'anello del fuoco da tastiera.
  window.button = (s, lang, id, state) => {
    const kind = kinds[id]; const w = widths[kind]; const h = kind === 'small' ? 32 : 40; const field = kind === 'small';
    const [c, g] = make(w + 8, h + 8, s);
    if (field) { g.fillStyle = '#0d141b'; g.fillRect(0, 0, w + 8, h + 8); }
    const radius = field ? 7 : 10;
    if (state === 'focus') { g.strokeStyle = '#eaf6f8'; g.lineWidth = 1.5; g.beginPath(); g.roundRect(1, 1, w + 6, h + 6, radius + 3); g.stroke(); }
    g.beginPath(); g.roundRect(4, 4, w, h, radius);
    if (kind === 'primary') {
      const fill = g.createLinearGradient(4, 0, w, 0); fill.addColorStop(0, state === 'hover' ? '#7bf3f6' : '#5ee5ea'); fill.addColorStop(1, state === 'hover' ? '#95f7cc' : '#7ef0ba');
      g.fillStyle = fill; g.fill();
    } else { g.fillStyle = state === 'hover' ? '#1c2933' : '#121b23'; g.fill(); g.strokeStyle = state === 'hover' ? '#3d5562' : '#263641'; g.lineWidth = 1; g.beginPath(); g.roundRect(4.5, 4.5, w - 1, h - 1, radius - 0.5); g.stroke(); }
    g.fillStyle = kind === 'primary' ? '#03181b' : '#dcebef'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${kind === 'primary' ? 600 : 500} ${field ? 13 : 14}px Geist`; g.fillText(labels[lang][id], 4 + w / 2, 4 + h / 2 + 0.5);
    return data(c, g);
  };
  window.toggle = (s, on, state) => {
    const [c, g] = make(48, 30, s);
    if (state === 'focus') { g.strokeStyle = '#eaf6f8'; g.lineWidth = 1.5; g.beginPath(); g.roundRect(1, 1, 46, 28, 14); g.stroke(); }
    g.fillStyle = on ? (state === 'hover' ? '#7bf3f6' : '#5ee5ea') : (state === 'hover' ? '#2c3f4b' : '#202e38');
    g.beginPath(); g.roundRect(4, 4, 40, 22, 11); g.fill();
    g.fillStyle = on ? '#03181b' : '#b9cbd2'; g.beginPath(); g.arc(on ? 33 : 15, 15, 7.5, 0, Math.PI * 2); g.fill();
    return data(c, g);
  };
  window.field = (s) => {
    const [c, g] = make(340, 44, s);
    g.fillStyle = '#0d141b'; g.beginPath(); g.roundRect(0, 0, 340, 44, 10); g.fill();
    g.strokeStyle = '#1f2d37'; g.lineWidth = 1; g.beginPath(); g.roundRect(0.5, 0.5, 339, 43, 9.5); g.stroke();
    g.strokeStyle = '#6fecf0'; g.lineWidth = 1.5; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(14, 17); g.lineTo(14, 28); g.quadraticCurveTo(14, 30, 16, 30); g.lineTo(28, 30); g.quadraticCurveTo(30, 30, 30, 28); g.lineTo(30, 19); g.quadraticCurveTo(30, 17, 28, 17); g.lineTo(22, 17); g.lineTo(20, 14); g.lineTo(16, 14); g.quadraticCurveTo(14, 14, 14, 16); g.closePath(); g.stroke();
    return data(c, g);
  };
}

const output = path.join(root, 'build', 'installer');
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
try {
  const page = await browser.newPage();
  await page.setContent(`<style>@font-face { font-family: Geist; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }</style>`);
  await page.evaluate(() => Promise.all([400, 500, 600].map((weight) => document.fonts.load(`${weight} 20px Geist`))));
  const { coreStar } = await import(pathToFileURL(path.join(root, 'web', 'src', 'nexus-core.ts')).href);
  const parts = { body: 300, dust: 150, heart: 52 };
  const stars = Object.entries(parts).flatMap(([kind, count]) => Array.from({ length: count }, (_, i) => coreStar(kind, i, count)));
  await page.evaluate(preparePainters, { core: CORE, stars, labels: LABELS, widths: WIDTHS, kinds: KINDS });
  let total = 0;
  for (const scale of SCALES) {
    const s = scale / 100; const folder = path.join(output, String(scale));
    fs.rmSync(folder, { recursive: true, force: true }); fs.mkdirSync(folder, { recursive: true });
    const save = (name, body) => { fs.writeFileSync(path.join(folder, name), body); total += body.length; };
    const bmp = (name, image) => save(`${name}.bmp`, toBmp(image.width, image.height, Buffer.from(image.rgba, 'base64')));
    for (const lang of ['it', 'en']) {
      bmp(`panel-${lang}`, await page.evaluate(([s2, l]) => { window.lang = l; return window.panel(s2); }, [s, lang]));
      for (const id of Object.keys(KINDS)) for (const state of ['rest', 'hover', 'focus']) {
        bmp(`${id}-${lang}-${state}`, await page.evaluate((args) => window.button(...args), [s, lang, id, state]));
      }
    }
    for (const on of [true, false]) for (const state of ['rest', 'hover', 'focus']) bmp(`${on ? 'on' : 'off'}-${state}`, await page.evaluate((args) => window.toggle(...args), [s, on, state]));
    bmp('field', await page.evaluate((s2) => window.field(s2), s));
    const frames = [];
    for (let i = 0; i < FRAMES; i += 1) {
      const image = await page.evaluate((args) => window.coreFrame(...args), [s, i / FRAMES]);
      frames.push(rleFrame(image.width, image.height, Buffer.from(image.rgba, 'base64')));
    }
    save('core.avi', toAvi(Math.round(CORE * s), frames));
    console.log(`${scale}% · nucleo ${(fs.statSync(path.join(folder, 'core.avi')).size / 1024).toFixed(0)} KiB`);
  }
  console.log(`build/installer: ${(total / 1048576).toFixed(1)} MiB`);
} finally { await browser.close(); }
