#!/usr/bin/env node
/**
 * Immagini dell'installer Windows (NSIS): barra laterale 164×314 per benvenuto/fine e disinstallazione, intestazione
 * 150×57 per le pagine interne. Disegnate in un canvas (stesso stile cosmico dell'app: spazio profondo, stelle,
 * marchio NexusNXS, Geist) e scritte come BMP 24 bit, l'unico formato che NSIS accetta. Riproducibili: seme fisso.
 * Uso: node scripts/generate-installer-art.mjs  → build/installer-sidebar.bmp, build/installer-header.bmp
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const find = (relative) => [path.join(root, 'node_modules'), path.join(root, '..', '.SITE', 'node_modules')].map((base) => path.join(base, relative)).find((file) => fs.existsSync(file));
const playwrightPath = find('playwright/index.mjs');
if (!playwrightPath) { console.error('Playwright non trovato (né qui né in ../.SITE).'); process.exit(2); }
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const mark = fs.readFileSync(path.join(root, 'build', 'branding', 'nexus-mark.png')).toString('base64');
const font = fs.readFileSync(find('@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')).toString('base64');

/** BMP 24 bit dal buffer RGBA del canvas (righe dal basso, padding a 4 byte). */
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

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
try {
  const page = await browser.newPage();
  await page.setContent(`<style>@font-face { font-family: Geist; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }</style><img id="mark" src="data:image/png;base64,${mark}">`);
  await page.evaluate(() => document.fonts.load('600 20px Geist'));
  await page.waitForFunction(() => document.getElementById('mark').complete);
  const draw = (spec) => page.evaluate(({ width, height, kind }) => {
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const g = canvas.getContext('2d');
    let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // Spazio profondo con una nebulosa ciano che sale dal basso.
    g.fillStyle = '#04070b'; g.fillRect(0, 0, width, height);
    const neb = g.createRadialGradient(width * .5, height * (kind === 'side' ? .38 : .5), 0, width * .5, height * (kind === 'side' ? .38 : .5), Math.max(width, height) * .75);
    neb.addColorStop(0, 'rgba(75,231,233,.20)'); neb.addColorStop(.45, 'rgba(60,120,200,.08)'); neb.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = neb; g.fillRect(0, 0, width, height);
    for (let i = 0; i < (kind === 'side' ? 140 : 40); i += 1) {
      const r = rand() < .9 ? .5 : 1.1; g.globalAlpha = .25 + rand() * .65;
      g.fillStyle = rand() < .2 ? '#bff8ff' : '#ffffff'; g.beginPath(); g.arc(rand() * width, rand() * height, r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    const mark = document.getElementById('mark');
    if (kind === 'side') {
      // Anello orbitale dietro il marchio.
      g.strokeStyle = 'rgba(75,231,233,.35)'; g.lineWidth = 1; g.setLineDash([3, 5]);
      g.beginPath(); g.ellipse(width / 2, 118, 70, 22, -.18, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.shadowColor = 'rgba(75,231,233,.7)'; g.shadowBlur = 24;
      g.drawImage(mark, width / 2 - 40, 78, 80, 80);
      g.shadowBlur = 0;
      g.fillStyle = '#eafcff'; g.font = '600 21px Geist'; g.textAlign = 'center'; g.fillText('NexusNXS', width / 2, 200);
      g.fillStyle = 'rgba(190,240,245,.72)'; g.font = '400 11px Geist'; g.fillText('Assistente AI open source', width / 2, 221);
      const line = g.createLinearGradient(30, 0, width - 30, 0); line.addColorStop(0, 'rgba(75,231,233,0)'); line.addColorStop(.5, 'rgba(75,231,233,.8)'); line.addColorStop(1, 'rgba(75,231,233,0)');
      g.fillStyle = line; g.fillRect(30, 238, width - 60, 1);
      g.fillStyle = 'rgba(190,240,245,.5)'; g.font = '400 9.5px Geist'; g.fillText('Licenza AGPL-3.0', width / 2, height - 18);
    } else {
      g.shadowColor = 'rgba(75,231,233,.6)'; g.shadowBlur = 12;
      g.drawImage(mark, width - 50, 9, 40, 40); g.shadowBlur = 0;
    }
    return Array.from(g.getImageData(0, 0, width, height).data);
  }, spec);
  for (const [file, spec] of [['installer-sidebar.bmp', { width: 164, height: 314, kind: 'side' }], ['installer-header.bmp', { width: 150, height: 57, kind: 'head' }]]) {
    const pixels = await draw(spec);
    fs.writeFileSync(path.join(root, 'build', file), toBmp(spec.width, spec.height, pixels));
    console.log(`build/${file} ${spec.width}×${spec.height}`);
  }
} finally { await browser.close(); }
