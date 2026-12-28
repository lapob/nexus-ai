/**
 * @module scripts/provision-listening
 * @description Prepara i riconoscitori vocali descritti in config: scarica gli archivi ufficiali, ne controlla l'impronta e
 * tiene solo i file previsti. Con --check controlla e basta. Se il migliore non è disponibile, resta la riserva.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { hashFile } = require('../src/ai/file-hash');
const engines = [require('../config/cohere-runtime.json'), require('../config/parakeet-runtime.json')];

const sound = async (manifest, root, name) => fs.existsSync(path.join(root, name)) && await hashFile(path.join(root, name)) === manifest.files[name];
const missing = async (manifest, root) => { const names = []; for (const name of Object.keys(manifest.files)) if (!await sound(manifest, root, name)) names.push(name); return names; };

async function fetchArchive(entry, directory) {
  const target = path.join(directory, path.basename(new URL(entry.url).pathname));
  if (spawnSync('curl.exe', ['--fail', '--location', '--silent', '--show-error', '--max-time', '1800', '--output', target, entry.url], { stdio: 'inherit' }).status !== 0) throw new Error('Scaricamento non riuscito.');
  const [kind, expected, encoding] = entry.sha512 ? ['sha512', entry.sha512, 'base64'] : ['sha256', entry.sha256, 'hex'];
  const hash = crypto.createHash(kind);
  for await (const part of fs.createReadStream(target)) hash.update(part);
  if (hash.digest(encoding) !== expected) throw new Error(`Impronta diversa: ${path.basename(target)}`);
  if (spawnSync('tar.exe', ['-xf', target, '-C', directory], { stdio: 'inherit' }).status !== 0) throw new Error('Archivio non leggibile.');
}

async function prepare(manifest) {
  const root = path.join(__dirname, '..', manifest.runtimeDirectory);
  let wanted = await missing(manifest, root);
  if (wanted.length && process.argv.includes('--check')) throw new Error(`Mancano o sono cambiati: ${wanted.join(', ')}`);
  for (const entry of manifest.archives) {
    const names = wanted.filter((name) => name.startsWith(`${entry.folder}/`) && (!entry.only || entry.only.includes(path.basename(name))));
    if (!names.length) continue;
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-listening-'));
    try {
      await fetchArchive(entry, directory);
      const inner = fs.readdirSync(directory, { withFileTypes: true }).find((item) => item.isDirectory());
      for (const name of names) {
        fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
        fs.copyFileSync(path.join(directory, inner.name, entry.inner || '', path.basename(name)), path.join(root, name));
      }
    } finally { fs.rmSync(directory, { recursive: true, force: true }); }
  }
  wanted = await missing(manifest, root);
  if (wanted.length) throw new Error(`Non integri: ${wanted.join(', ')}`);
  process.stdout.write(`${manifest.name}: pronto.\n`);
}

(async () => {
  let ready = 0;
  for (const engine of engines) await prepare(engine).then(() => { ready += 1; }, (error) => process.stderr.write(`${engine.name}: ${error.message}\n`));
  if (!ready || (process.argv.includes('--check') && ready < engines.length)) process.exitCode = 1;
})();