/**
 * @module tests/model-storage
 * @description Copie veloci dei modelli: confronto con la copia portatile, stato del generatore immagini,
 * selezione dei pesi immagini nel launcher, riallineamento verificato che non cancella nulla e dati verso Control
 * senza percorsi.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { compareLibraries, imageStorage, createModelStorageReporter } = require('../src/ai/model-storage');

const root = path.resolve(__dirname, '..');
const windows = process.platform === 'win32';
const temporaryDirectory = (t, prefix) => { const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); t.after(() => fs.rmSync(directory, { recursive: true, force: true })); return directory; };
const blobName = (content) => `sha256-${crypto.createHash('sha256').update(content).digest('hex')}`;

function library(directory, { blobs = [], manifests = {} } = {}) {
  fs.mkdirSync(path.join(directory, 'blobs'), { recursive: true });
  fs.mkdirSync(path.join(directory, 'manifests'), { recursive: true });
  for (const content of blobs) fs.writeFileSync(path.join(directory, 'blobs', blobName(content)), content);
  for (const [relative, content] of Object.entries(manifests)) {
    const file = path.join(directory, 'manifests', ...relative.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return directory;
}

// #region Confronto e rapporto

test('il confronto conta modelli e pesi mancanti nella copia portatile', (t) => {
  const base = temporaryDirectory(t, 'nexus-storage-');
  const manifest = 'registry.ollama.ai/library/qwen3/14b';
  const fast = library(path.join(base, 'fast'), { blobs: ['peso-a', 'peso-b'], manifests: { [manifest]: '{"v":2}', 'registry.ollama.ai/library/nuovo/latest': '{}' } });
  const portable = library(path.join(base, 'portable'), { blobs: ['peso-a'], manifests: { [manifest]: '{"v":1}' } });
  assert.deepEqual(compareLibraries(fast, portable), { missingModels: 2, missingBlobs: 1, missingBytes: Buffer.byteLength('peso-b') });
  assert.deepEqual(compareLibraries(fast, fast), { missingModels: 0, missingBlobs: 0, missingBytes: 0 });
});

test('il rapporto distingue disco veloce e portatile e rifà il confronto solo dopo la scadenza', (t) => {
  const base = temporaryDirectory(t, 'nexus-storage-');
  const fast = library(path.join(base, 'fast'), { blobs: ['peso'], manifests: { 'r/l/m/t': '{}' } });
  const portable = library(path.join(base, 'portable'));
  const statePath = path.join(base, 'state.json');
  const pidPath = path.join(base, 'image.pid');
  fs.writeFileSync(statePath, JSON.stringify({ schemaVersion: 1, storage: 'fast', pid: 42 }));
  fs.writeFileSync(pidPath, '42');
  let clock = 1_000;
  const report = createModelStorageReporter({ activeLibrary: fast, portableLibrary: portable, imageStatePath: statePath, imagePidPath: pidPath, now: () => clock, ttlMs: 100 });
  assert.deepEqual(report(), { chat: 'fast', images: 'fast', portableInSync: false, missingModels: 1, missingBytes: Buffer.byteLength('peso'), checkedAt: 1_000 });
  library(portable, { blobs: ['peso'], manifests: { 'r/l/m/t': '{}' } });
  clock = 1_050;
  assert.equal(report().portableInSync, false, 'ancora in cache');
  clock = 1_200;
  assert.equal(report().portableInSync, true);
  const single = createModelStorageReporter({ activeLibrary: portable, portableLibrary: portable, imageStatePath: statePath, imagePidPath: pidPath });
  assert.equal(single().chat, 'portable');
  assert.equal(single().portableInSync, true);
});

test('lo stato immagini vale solo per il processo che l\'ha scritto', (t) => {
  const base = temporaryDirectory(t, 'nexus-storage-');
  const statePath = path.join(base, 'state.json');
  const pidPath = path.join(base, 'image.pid');
  fs.writeFileSync(statePath, JSON.stringify({ schemaVersion: 1, storage: 'portable', pid: 7 }));
  fs.writeFileSync(pidPath, '7\n');
  assert.equal(imageStorage({ statePath, pidPath }), 'portable');
  fs.writeFileSync(pidPath, '8');
  assert.equal(imageStorage({ statePath, pidPath }), 'unknown', 'servizio riavviato senza nuovo stato');
  fs.writeFileSync(statePath, JSON.stringify({ schemaVersion: 1, storage: 'D:\\percorso', pid: 8 }));
  assert.equal(imageStorage({ statePath, pidPath }), 'unknown');
  assert.equal(imageStorage({ statePath: path.join(base, 'assente'), pidPath }), 'unknown');
});

test('verso Control escono solo etichette e conteggi, mai percorsi', () => {
  const gateway = fs.readFileSync(path.join(root, 'src/remote/remote-session-gateway.js'), 'utf8');
  const start = gateway.indexOf('function sanitizeRuntimeHealth');
  const sanitizer = gateway.slice(start, gateway.indexOf('\n}\n', start));
  assert.match(sanitizer, /chat: label\(raw\.storage\.chat, \['fast', 'portable'\]\)/);
  assert.match(sanitizer, /images: label\(raw\.storage\.images, \['fast', 'portable'\]\)/);
  assert.doesNotMatch(sanitizer.slice(sanitizer.indexOf('raw.storage')), /path|directory|library/i);
  const control = fs.readFileSync(path.join(root, 'android/NexusConsole/app/src/main/java/local/nexus/console/SystemSection.java'), 'utf8');
  assert.match(control, /infoRow\("Archivio modelli", modelStorage\(runtime\)\)/);
  assert.match(control, /setTaggedText\("value:Archivio modelli", modelStorage\(runtime\)\)/);
  assert.match(control, /riserva indietro/);
});

// #endregion

// #region Launcher e riallineamento (PowerShell)

function pwsh(script) {
  return spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
}
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const developmentPaths = path.join(root, 'scripts/lib/development-paths.ps1');

test('i pesi immagini veloci valgono solo completi e con la dimensione esatta', { skip: !windows }, (t) => {
  const base = temporaryDirectory(t, 'nexus-image-models-');
  const fast = path.join(base, 'fast');
  for (const [folder, size] of [['diffusion_models', 10], ['vae', 4]]) {
    fs.mkdirSync(path.join(fast, folder), { recursive: true });
    fs.writeFileSync(path.join(fast, folder, 'peso.safetensors'), Buffer.alloc(size));
  }
  fs.mkdirSync(path.join(base, 'data', 'runtime'), { recursive: true });
  fs.writeFileSync(path.join(base, 'data', 'runtime', 'model-library.json'), JSON.stringify({ schemaVersion: 1, imageModelDirectory: fast }));
  const yamlPath = path.join(base, 'data', 'runtime', 'comfyui-model-paths.yaml');
  const result = pwsh(`. ${quote(developmentPaths)};
    $layout=@{DataRoot=${quote(path.join(base, 'data'))}};
    $ok=Resolve-NexusImageModelRoot -Layout $layout -Components @(@{Relative='diffusion_models\\peso.safetensors';Bytes=10},@{Relative='vae\\peso.safetensors';Bytes=4});
    $wrong=Resolve-NexusImageModelRoot -Layout $layout -Components @(@{Relative='diffusion_models\\peso.safetensors';Bytes=11}) 3>$null;
    $missing=Resolve-NexusImageModelRoot -Layout $layout -Components @(@{Relative='text_encoders\\x.safetensors';Bytes=1}) 3>$null;
    Write-NexusComfyModelPaths -ModelRoot $ok -Path ${quote(yamlPath)};
    @{ok=[string]$ok;wrong=[string]$wrong;missing=[string]$missing}|ConvertTo-Json -Compress`);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { ok: fast, wrong: '', missing: '' });
  const yaml = fs.readFileSync(yamlPath, 'utf8');
  assert.match(yaml, /is_default: true/);
  assert.ok(yaml.includes(`base_path: '${fast.replaceAll('\\', '/')}'`));
  const manager = fs.readFileSync(path.join(root, 'scripts/manage-local-image-service.ps1'), 'utf8');
  assert.match(manager, /--extra-model-paths-config/);
  assert.match(manager, /elseif \(Test-Path -LiteralPath \$modelPathsConfig\) \{ \[IO\.File\]::Delete\(\$modelPathsConfig\) \}/, 'senza copia veloce il file dei percorsi viene tolto');
});

test('models:mirror aggiunge e verifica, non cancella mai e scarta le copie non integre', { skip: !windows }, (t) => {
  const base = temporaryDirectory(t, 'nexus-mirror-');
  const fast = library(path.join(base, 'fast'), { blobs: ['peso-nuovo', 'peso-comune'], manifests: { 'r/l/m/t': '{"nuovo":true}' } });
  const portable = library(path.join(base, 'portable'), { blobs: ['peso-comune', 'solo-portatile'], manifests: { 'r/l/vecchio/t': '{}' } });
  const script = path.join(root, 'scripts/mirror-model-library.ps1');
  const run = (extra = '') => pwsh(`& ${quote(script)} -FastLibrary ${quote(fast)} -PortableLibrary ${quote(portable)} ${extra}`);
  const preview = run('-WhatIf');
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /Da copiare: 1 pesi/);
  assert.equal(fs.existsSync(path.join(portable, 'blobs', blobName('peso-nuovo'))), false, '-WhatIf non scrive');
  const applied = run();
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, /Copiati: 1 pesi[\s\S]*1 manifest/);
  assert.equal(fs.readFileSync(path.join(portable, 'blobs', blobName('peso-nuovo')), 'utf8'), 'peso-nuovo');
  assert.equal(fs.readFileSync(path.join(portable, 'manifests', 'r', 'l', 'm', 't'), 'utf8'), '{"nuovo":true}');
  assert.ok(fs.existsSync(path.join(portable, 'blobs', blobName('solo-portatile'))), 'nulla viene cancellato');
  assert.ok(fs.existsSync(path.join(portable, 'manifests', 'r', 'l', 'vecchio', 't')));
  // Un peso il cui contenuto non corrisponde al nome non diventa mai definitivo.
  const forged = `sha256-${'0'.repeat(64)}`;
  fs.writeFileSync(path.join(fast, 'blobs', forged), 'contenuto diverso');
  const corrupt = run();
  assert.notEqual(corrupt.status, 0);
  assert.equal(fs.existsSync(path.join(portable, 'blobs', forged)), false);
  assert.equal(fs.existsSync(path.join(portable, 'blobs', `${forged}.partial`)), false);
});

// #endregion
