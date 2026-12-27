/**
 * @module scripts/control-before-after
 * @description Le due immagini «prima e dopo» della scheda Novità di Control, da due schermate della stessa pagina.
 * Le schermate vanno fatte sull'emulatore con dati di esempio: le immagini finiscono nel repository pubblico.
 * Dopo averle rifatte si porta `WhatsNewCard.PICTURED` alla versione nuova.
 *
 *   npm run android:pictures -- prima.png dopo.png x,y,larghezza,altezza
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, loadPlaywright } from './visual/lib/browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'android', 'NexusConsole', 'app', 'src', 'main', 'res', 'drawable-nodpi');
/** Dalla migliore in giù, finché l'immagine non pesa troppo per un aggiornamento. */
const QUALITIES = [0.88, 0.8, 0.72, 0.64];
const HEAVIEST = 88_000;

const [before, after, area = ''] = process.argv.slice(2);
const [x, y, width, height] = area.split(',').map(Number);
if (!before || !after || !(width > 0) || !(height > 0)) {
  console.error('Uso: npm run android:pictures -- prima.png dopo.png x,y,larghezza,altezza');
  process.exit(1);
}

const browser = await launch(await loadPlaywright(root));
try {
  const page = await browser.newPage();
  for (const [name, file] of [['prima', before], ['dopo', after]]) {
    const source = `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
    const pictures = await page.evaluate(async (cut) => {
      const image = new Image();
      image.src = cut.source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = cut.width;
      canvas.height = cut.height;
      canvas.getContext('2d', { alpha: false }).drawImage(image, -cut.x, -cut.y);
      return cut.qualities.map((quality) => canvas.toDataURL('image/webp', quality).split(',')[1]);
    }, { source, x, y, width, height, qualities: QUALITIES });
    const tries = pictures.map((picture) => Buffer.from(picture, 'base64')), bytes = tries.find((entry) => entry.length <= HEAVIEST) || tries.at(-1);
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, `novita_${name}.webp`), bytes);
    console.log(`novita_${name}.webp ${bytes.length} byte`);
  }
} finally {
  await browser.close();
}