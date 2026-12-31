/**
 * @module tests/icon-paths
 * @description Icone Lucide compilate in un tracciato ciascuna: file generato aggiornato e unione dei tracciati
 * fedele (un `m` relativo iniziale non deve spostare la sotto-figura).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'generate-icon-paths.mjs')).href);

test('un m relativo iniziale diventa assoluto e le coppie seguenti restano relative', async () => {
  const { absoluteStart, elementToPath } = await load();
  assert.equal(absoluteStart('m19 9-5 5-4-4-3 3'), 'M19 9l-5 5-4-4-3 3');
  assert.equal(absoluteStart('m18 16 4-4-4-4'), 'M18 16l4-4-4-4');
  assert.equal(absoluteStart('m6 9 6 6 6-6'), 'M6 9l6 6 6-6');
  assert.equal(absoluteStart('m15 18-6-6 6-6'), 'M15 18l-6-6 6-6');
  assert.equal(absoluteStart('m2 2h3'), 'M2 2h3');
  assert.equal(absoluteStart('M3 3v16'), 'M3 3v16');
  assert.equal(elementToPath('circle', { cx: 12, cy: 12, r: 10 }), 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0');
  assert.equal(elementToPath('rect', { x: 3, y: 3, width: 18, height: 18 }), 'M3 3h18v18h-18Z');
});

test('web/src/icon-paths.ts corrisponde al set Lucide installato', async (t) => {
  if (!fs.existsSync(path.join(__dirname, '..', 'node_modules', 'lucide-react', 'dist', 'esm', 'icons'))) return t.skip('lucide-react non installato');
  const { buildIconSource } = await load();
  const current = fs.readFileSync(path.join(__dirname, '..', 'web', 'src', 'icon-paths.ts'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(current, await buildIconSource(), 'rigenerare con npm run icons:generate');
  // Nessuna sotto-figura relativa all'inizio dopo l'unione.
  assert.doesNotMatch(current, /: 'm/);
});

test('Control disegna la stessa famiglia, e ogni segno che usa esiste', async (t) => {
  if (!fs.existsSync(path.join(__dirname, '..', 'node_modules', 'lucide-react', 'dist', 'esm', 'icons'))) return t.skip('lucide-react non installato');
  const { buildControlSource, closedPart } = await load();
  const file = path.join(__dirname, '..', 'android/shared-motion/src/main/java/local/nexus/motion/NexusSymbolPaths.java'), current = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(current, await buildControlSource(), 'rigenerare con npm run icons:generate');
  for (const name of ['front', 'tuck', 'desk-clear', 'desk-back', 'close-app', 'power', 'restart']) assert.match(current, new RegExp(`case "${name}": return "M`), name);
  assert.ok(closedPart('M3 3h18v18h-18Z') && closedPart('M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0') && !closedPart('M12 4v9'));
});
