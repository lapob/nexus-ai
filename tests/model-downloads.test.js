const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createModelDownloader } = require('../src/ai/model-downloads');

function library() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-downloads-'));
  const manifest = path.join(root, 'manifests', 'registry.ollama.ai', 'library', 'qwen3', '8b');
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  fs.writeFileSync(manifest, JSON.stringify({ layers: [{ digest: `sha256:${'a'.repeat(64)}`, size: 10 }] }));
  return root;
}

const catalog = () => [
  { id: 'qwen3:8b', name: 'NexusNXS Core', bytes: 5e9, role: 'chat' },
  { id: 'qwen3:14b', name: 'NexusNXS Prime', bytes: 9e9, role: 'chat' }
];

function harness({ pullLines, versionBusy = false } = {}) {
  const calls = { spawned: [], terminated: 0, pulls: [], used: [], notified: [] };
  let serving = false;
  const fetchImpl = async (url, options = {}) => {
    if (url.endsWith('/api/version')) return { ok: versionBusy || serving };
    calls.pulls.push(JSON.parse(options.body).model);
    return new Response(pullLines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  };
  const spawnImpl = (executable, args, options) => {
    calls.spawned.push({ executable, args, env: options.env });
    serving = true;
    return Object.assign(new EventEmitter(), { pid: 4242 });
  };
  return { calls, fetchImpl, spawnImpl, terminate: () => { calls.terminated += 1; serving = false; } };
}

async function settle(downloader) {
  for (let attempt = 0; attempt < 100 && downloader.status().state === 'running'; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  return downloader.status();
}

test('download: solo modelli del catalogo non installati, motore dedicato spento a fine download', async () => {
  const root = library();
  const pulls = [
    { status: 'pulling manifest' },
    { status: 'pulling', digest: 'sha256:1', total: 600, completed: 300 },
    { status: 'pulling', digest: 'sha256:2', total: 400, completed: 400 },
    { status: 'pulling', digest: 'sha256:1', total: 600, completed: 600 },
    { status: 'success' }
  ];
  const { calls, fetchImpl, spawnImpl, terminate } = harness({ pullLines: pulls });
  try {
    const downloader = createModelDownloader({
      library: root, executable: 'ollama.exe', securityCheck: async () => ({}), catalog, fetchImpl, spawnImpl, terminate,
      freeBytes: () => 100e9, onDownloaded: (model) => calls.used.push(model), notify: (kind) => calls.notified.push(kind)
    });
    assert.deepEqual(downloader.available().map((entry) => entry.id), ['qwen3:14b']);
    assert.throws(() => downloader.start('qwen3:8b'), { code: 'MODEL_NOT_OFFERED' });
    assert.throws(() => downloader.start('evil/model:latest'), { code: 'MODEL_NOT_OFFERED' });
    assert.equal(downloader.start('qwen3:14b').state, 'running');
    assert.throws(() => downloader.start('qwen3:14b'), { code: 'DOWNLOAD_IN_PROGRESS' });
    const status = await settle(downloader);
    assert.equal(status.state, 'done');
    assert.equal(status.percent, 100);
    assert.equal(status.completedBytes, 1000);
    assert.deepEqual(calls.pulls, ['qwen3:14b']);
    assert.equal(calls.spawned[0].env.OLLAMA_HOST, '127.0.0.1:11435');
    assert.equal(calls.spawned[0].env.OLLAMA_MODELS, root);
    assert.equal(calls.spawned[0].env.OLLAMA_NOPRUNE, '1');
    assert.equal(calls.terminated, 1);
    assert.deepEqual(calls.used, ['qwen3:14b']);
    assert.deepEqual(calls.notified, ['model-downloaded']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('download: gate di sicurezza, porta occupata, spazio insufficiente ed errore del registro', async () => {
  const root = library();
  try {
    const base = { library: root, executable: 'ollama.exe', catalog, freeBytes: () => 100e9 };
    const blocked = harness({ pullLines: [] });
    const gated = createModelDownloader({ ...base, ...blocked, securityCheck: async () => { throw Object.assign(new Error('bloccato'), { code: 'OLLAMA_SECURITY_BLOCKED' }); } });
    gated.start('qwen3:14b');
    assert.equal((await settle(gated)).code, 'OLLAMA_SECURITY_BLOCKED');
    assert.equal(blocked.calls.spawned.length, 0);

    const busy = harness({ pullLines: [], versionBusy: true });
    const occupied = createModelDownloader({ ...base, ...busy, securityCheck: async () => ({}) });
    occupied.start('qwen3:14b');
    assert.equal((await settle(occupied)).code, 'DOWNLOAD_BUSY');
    assert.equal(busy.calls.spawned.length, 0);

    const full = createModelDownloader({ ...base, ...harness({ pullLines: [] }), securityCheck: async () => ({}), freeBytes: () => 12e9 });
    assert.throws(() => full.start('qwen3:14b'), { code: 'DISK_LOW' });

    const failing = harness({ pullLines: [{ error: 'manifest unknown' }] });
    const failed = createModelDownloader({ ...base, ...failing, securityCheck: async () => ({}) });
    failed.start('qwen3:14b');
    const status = await settle(failed);
    assert.equal(status.state, 'error');
    assert.match(status.error, /manifest unknown/);
    assert.equal(failing.calls.terminated, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
