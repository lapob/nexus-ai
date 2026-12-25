/**
 * @module tests/project-folders
 * @description Cartelle vive: che cosa entra nel progetto, che cosa resta fuori e l'aggiornamento quando un file cambia.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ProjectFolders, readFolder } = require('../src/application/project-folders');

const extractPdf = async () => ({ text: 'Testo del PDF' });
function folder(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-cartella-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); }
  return root;
}

test('entrano testi e PDF, restano fuori segreti, file generati e cartelle di servizio', async (t) => {
  const root = folder(t, { 'appunti.md': '# Uno', 'dati/tabella.csv': 'a,b', 'contratto.pdf': '%PDF', '.env': 'SEGRETO=1', 'chiave.pem': 'x', 'foto.png': 'x', 'package-lock.json': '{}', 'node_modules/x/index.js': '1', '.git/config': 'x', 'vuoto.txt': '  ', 'binario.txt': Buffer.from([1, 0, 2]) });
  const files = await readFolder(root, { extractPdf });
  assert.deepEqual(files.map((file) => file.name).sort(), ['appunti.md', 'contratto.pdf', 'dati/tabella.csv']);
  assert.equal(files.find((file) => file.name === 'contratto.pdf').text, 'Testo del PDF');
  assert.ok(files.every((file) => /^d-[a-f0-9]{12}-[a-f0-9]{8}$/.test(file.id)));
});

test('al massimo venti file, prima quelli in alto', async (t) => {
  const root = folder(t, Object.fromEntries([...Array.from({ length: 30 }, (_, i) => [`sotto/f${i}.txt`, `t${i}`]), ['indice.md', 'Indice']]));
  const files = await readFolder(root, { extractPdf });
  assert.equal(files.length, 20);
  assert.equal(files[0].name, 'indice.md');
});

test('una modifica arriva da sola, il collegamento sopravvive al riavvio e il percorso non esce', async (t) => {
  const root = folder(t, { 'a.txt': 'uno' });
  const filePath = path.join(folder(t, {}), 'project-folders.json');
  const changes = [];
  let wake = () => {};
  const next = async (count) => { const limit = Date.now() + 8_000; while (changes.length < count && Date.now() < limit) await new Promise((resolve) => { wake = resolve; setTimeout(resolve, 100); }); assert.ok(changes.length >= count, 'cambiamento non arrivato'); };
  const folders = new ProjectFolders({ filePath, extractPdf, onFiles: (change) => { changes.push(change); wake(); } });
  t.after(() => folders.close());
  assert.equal(await folders.link('p1', root), path.basename(root));
  await next(1);
  fs.writeFileSync(path.join(root, 'a.txt'), 'due');
  await next(2);
  assert.equal(changes[1].files[0].text, 'due');
  assert.notEqual(changes[0].files[0].id, changes[1].files[0].id, 'stessa lunghezza, contenuto diverso');
  assert.ok(!JSON.stringify(changes).includes(JSON.stringify(path.dirname(root)).slice(1, -1)), 'solo il nome della cartella');
  const again = new ProjectFolders({ filePath, extractPdf, onFiles: () => {} });
  assert.deepEqual(again.list(), { p1: path.basename(root) });
  assert.equal(again.unlink('p1'), true);
  again.close();
  assert.deepEqual(new ProjectFolders({ filePath, extractPdf, onFiles: () => {} }).list(), {});
  await assert.rejects(folders.link('../x', root), /non valido/);
  await assert.rejects(folders.link('p2', path.join(root, 'a.txt')), /cartella/);
});
