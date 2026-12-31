/**
 * @module scripts/sync-brand-assets
 * @description Mantiene un'unica sorgente raster del marchio pubblico NexusNXS.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// #region Percorsi e impronte

const root = path.resolve(__dirname, '..');
const configPath = path.join(root, 'config', 'brand-assets.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

/** Il sito vero, riconosciuto dal suo package.json: accanto al progetto o un piano sopra. Mai una cartella con quel nome e basta. */
const siteRoot = [path.join(root, '..', '.SITE'), path.join(root, '..', '..', '.SITE')]
  .find((folder) => fs.existsSync(path.join(folder, 'package.json'))) || null;

/** «site:…» sta nel sito, tutto il resto nel progetto; null se il sito non c'è. */
function resolveAsset(relative) {
  const inSite = String(relative).startsWith('site:');
  const base = inSite ? siteRoot : root;
  if (!base) return null;
  const candidate = path.resolve(base, String(relative).replace(/^site:/, ''));
  if (!candidate.startsWith(base + path.sep)) throw new Error(`Asset fuori dal progetto: ${relative}`);
  return candidate;
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex').toUpperCase();
}

function pngDimensions(buffer) {
  if (buffer.length < 24 || buffer.subarray(1, 4).toString('ascii') !== 'PNG') return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// #endregion
// #region Copia e verifica

function run({ checkOnly = false } = {}) {
  const canonicalPath = resolveAsset(config.canonical);
  const canonical = fs.readFileSync(canonicalPath);
  const canonicalHash = sha256(canonical);
  const failures = [];

  for (const [source, copies] of [[config.canonical, config.exactCopies], [config.fullBleed, config.fullBleedCopies]]) {
    const sourcePath = resolveAsset(source), expected = sha256(fs.readFileSync(sourcePath));
    for (const relative of copies) {
      const destination = resolveAsset(relative);
      if (!destination) { failures.push(`${relative}: sito non trovato`); continue; }
      if (!checkOnly) fs.copyFileSync(sourcePath, destination);
      if (!fs.existsSync(destination)) failures.push(`${relative}: mancante`);
      else if (sha256(fs.readFileSync(destination)) !== expected) failures.push(`${relative}: non sincronizzato`);
    }
  }

  for (const variant of config.platformVariants || []) {
    const candidate = resolveAsset(variant.path);
    if (!fs.existsSync(candidate)) {
      failures.push(`${variant.path}: variante mancante`);
      continue;
    }
    if (variant.width || variant.height) {
      const dimensions = pngDimensions(fs.readFileSync(candidate));
      if (!dimensions || dimensions.width !== variant.width || dimensions.height !== variant.height) {
        failures.push(`${variant.path}: dimensioni non conformi`);
      }
    }
  }

  const gatewaySource = fs.readFileSync(path.join(root, 'src', 'remote', 'remote-session-gateway.js'), 'utf8');
  if (!gatewaySource.includes("../../build/icon.png")) failures.push('NexusNXS AI pubblica non usa build/icon.png');

  if (failures.length) {
    console.error(`Marchio NexusNXS non conforme:\n- ${failures.join('\n- ')}`);
    process.exitCode = 1;
  } else {
    console.log(`${checkOnly ? 'Marchio verificato' : 'Marchio sincronizzato'}: ${canonicalHash}`);
  }
  return { canonicalHash, failures };
}

// #endregion

if (require.main === module) run({ checkOnly: process.argv.includes('--check') });

module.exports = { pngDimensions, resolveAsset, run, sha256, siteRoot };
