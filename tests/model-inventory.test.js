/**
 * @module tests/model-inventory
 * @description L'elenco per Control mostra solo i modelli in uso, senza percorsi.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createModelInventory } = require('../src/ai/model-inventory');

test('elenco modelli: solo quelli in uso, nei due formati di manifest, con immagini e voce', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-models-'));
  const digest = (seed) => seed.repeat(64);
  const add = (kind, host, name, tag, seed, size) => {
    const file = path.join(root, kind, host, 'library', name, tag);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ layers: [{ digest: `sha256:${digest(seed)}`, size }] }));
    fs.mkdirSync(path.join(root, 'blobs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'blobs', `sha256-${digest(seed)}`), Buffer.alloc(size));
  };
  try {
    add('manifests', 'registry.ollama.ai', 'gemma4', '26b-a4b-it-qat', 'a', 1000);
    add('manifests-v2', 'ollama.com', 'gemma4', '26b-a4b-it-qat', 'a', 1000);
    add('manifests', 'registry.ollama.ai', 'qwen3-vl', '8b', 'b', 600);
    add('manifests', 'registry.ollama.ai', 'qwen3', '14b', 'd', 900);
    const image = path.join(root, 'immagini');
    fs.mkdirSync(path.join(image, 'unet'), { recursive: true });
    fs.writeFileSync(path.join(image, 'unet', 'flux.safetensors'), Buffer.alloc(300));
    fs.writeFileSync(path.join(image, 'unet', 'ming_image.safetensors'), Buffer.alloc(200));
    fs.writeFileSync(path.join(image, 'note.txt'), 'non un peso');
    const inventory = createModelInventory({
      library: root, modelsInUse: () => ['Gemma4:26b-a4b-it-qat', 'qwen3-vl:8b', 'mai-installato:1b'],
      extras: [{ role: 'image', label: 'FLUX.2 klein 4B', directories: () => [image], only: (file) => !file.startsWith('ming') }, { role: 'design', label: 'Ming', directories: () => [image], only: (file) => file.startsWith('ming') }, { role: 'voice', label: 'Voce', directories: () => [path.join(root, 'assente')] }]
    })();
    assert.deepEqual(inventory.models.map((model) => [model.name, model.role, model.bytes]), [
      ['gemma4:26b-a4b-it-qat', 'chat', 1000], ['qwen3-vl:8b', 'vision', 600], ['FLUX.2 klein 4B', 'image', 300], ['Ming', 'design', 200]
    ]);
    assert.equal(inventory.models[0].label, 'Sirio 3.0');
    assert.equal(inventory.totalBytes, 2100);
    assert.ok(!JSON.stringify(inventory).includes(path.basename(root)), 'nessun percorso verso il telefono');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
