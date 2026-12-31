const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { ImageSwitch } = require('../src/ai/image-switch');
const { ImageGenerationService, buildComfyWorkflow, buildDesignWorkflow, buildPaintWorkflow, buildUpscaleWorkflow, cleanEndpoint, detectImageMime, needsPrecision, markSynthetic, stripPngMetadata } = require('../src/ai/image-generation-service');

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

function providerStream({ length, chunkSize = 64 * 1024, declaredLength, stalled = false, status = 200 }) {
  let produced = 0; let cancelled = false;
  const body = new ReadableStream({
    pull(controller) {
      if (stalled) return;
      if (produced >= length) { controller.close(); return; }
      const count = Math.min(chunkSize, length - produced);
      produced += count;
      controller.enqueue(new Uint8Array(count));
    },
    cancel() { cancelled = true; }
  });
  return { response: new Response(body, { status, headers: declaredLength ? { 'content-length': String(declaredLength) } : {} }),
    produced: () => produced, cancelled: () => cancelled };
}

function imageService(fetchImpl, extra = {}) {
  return new ImageGenerationService({ endpoint: 'http://127.0.0.1:8188/', model: 'model.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors', fetchImpl, ...extra });
}

test('image provider accepts HTTPS and loopback but rejects unsafe endpoints', () => {
  assert.equal(cleanEndpoint('https://images.example/v1/images/generations'), 'https://images.example/v1/images/generations');
  assert.equal(cleanEndpoint('http://127.0.0.1:8188/v1/images/generations'), 'http://127.0.0.1:8188/v1/images/generations');
  assert.throws(() => cleanEndpoint('http://images.example/v1/images/generations'));
  assert.throws(() => cleanEndpoint('https://user:secret@images.example/v1/images/generations'));
});

test('unconfigured image generation fails closed', async () => {
  const service = new ImageGenerationService();
  assert.equal(service.capabilities().available, false);
  assert.deepEqual(service.capabilityState(), { state: 'unavailable', mode: 'off' });
  await assert.rejects(() => service.generate({ prompt: 'Nebulosa turchese' }), { code: 'IMAGE_BACKEND_UNAVAILABLE' });
});

test('image generation sends credentials only server-side and validates bytes', async () => {
  let request;
  const service = new ImageGenerationService({
    endpoint: 'https://images.example/v1/images/generations', apiKey: 'server-secret', model: 'nexus-image',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    }
  });
  const result = await service.generate({ prompt: 'Un nucleo cosmico', size: '512x512' });
  assert.equal(request.options.headers.Authorization, 'Bearer server-secret');
  assert.equal(JSON.parse(request.options.body).model, 'nexus-image');
  assert.equal(result.mimeType, 'image/png');
  assert.deepEqual(result.image, png);
  assert.equal(detectImageMime(result.image), 'image/png');
  assert.deepEqual(service.capabilityState(), { state: 'available', mode: 'server-side' });
});

test('image provider reports a retrying state after a real failure', async () => {
  let now = 1_000;
  const service = new ImageGenerationService({
    endpoint: 'https://images.example/v1/images/generations', apiKey: 'server-secret', model: 'nexus-image', now: () => now,
    fetchImpl: async () => new Response('', { status: 503 })
  });
  await assert.rejects(() => service.generate({ prompt: 'Nebulosa' }), { code: 'IMAGE_PROVIDER_ERROR' });
  assert.deepEqual(service.capabilityState(), { state: 'degraded', mode: 'retrying' });
  now += 301_000;
  assert.deepEqual(service.capabilityState(), { state: 'available', mode: 'server-side' });
});

test('il generatore immagini locale funziona senza chiave e non eredita provider esterni', () => {
  const off = ImageGenerationService.fromEnvironment({ OPENAI_API_KEY: 'server-secret', NEXUS_IMAGE_MODEL: 'image-model' });
  assert.equal(off.available, false, 'nessun endpoint esterno viene attivato implicitamente');
  const local = ImageGenerationService.fromEnvironment({
    NEXUS_IMAGE_API_URL: 'http://127.0.0.1:8188/v1/images/generations',
    NEXUS_IMAGE_MODEL: 'nexus-image'
  });
  assert.equal(local.available, true);
  const remoteWithoutKey = ImageGenerationService.fromEnvironment({
    NEXUS_IMAGE_API_URL: 'https://images.example/v1/images/generations',
    NEXUS_IMAGE_MODEL: 'nexus-image'
  });
  assert.equal(remoteWithoutKey.available, false, 'un endpoint remoto non autenticato resta disabilitato');
});

test('ComfyUI usa un workflow locale e recupera il file generato', async () => {
  const requests = [];
  const service = new ImageGenerationService({
    endpoint: 'http://127.0.0.1:8188/',
    model: 'flux.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors',
    protocol: 'comfyui',
    sleep: async () => {},
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, options });
      if (url.endsWith('/prompt')) return Response.json({ prompt_id: 'job-1' });
      if (url.endsWith('/history/job-1')) return Response.json({ 'job-1': { status: { completed: true }, outputs: { 9: { images: [{ filename: 'nexus.png', subfolder: '', type: 'output' }] } } } });
      if (url.includes('/view?')) return new Response(png);
      throw new Error(`Richiesta inattesa: ${url}`);
    }
  });
  const result = await service.generate({ prompt: 'Un nucleo cosmico', size: '768x768' });
  const workflow = JSON.parse(requests[0].options.body).prompt;
  assert.equal(workflow[1].inputs.unet_name, 'flux.safetensors');
  assert.equal(workflow[7].inputs.width, 768);
  assert.equal(workflow[5].inputs.text, 'Un nucleo cosmico');
  assert.equal(result.mimeType, 'image/png');
  assert.equal(requests.length, 3);
});

test('ComfyUI resta confinato al loopback', () => {
  const remote = new ImageGenerationService({ endpoint: 'https://images.example/', model: 'model.safetensors', protocol: 'comfyui', apiKey: 'ignored' });
  assert.equal(remote.available, false);
  const workflow = buildComfyWorkflow({ prompt: 'Nebulosa', size: '512x512', model: 'model.safetensors', seed: 42 });
  assert.equal(workflow[8].inputs.seed, 42);
  assert.equal(workflow[7].inputs.height, 512);
});

test('ComfyUI elimina soltanto il proprio output locale dopo averlo letto', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-image-output-'));
  const generated = path.join(root, 'nexus.png');
  fs.writeFileSync(generated, png);
  const service = new ImageGenerationService({
    endpoint: 'http://127.0.0.1:8188/', model: 'model.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors', protocol: 'comfyui', outputRoot: root,
    sleep: async () => {},
    fetchImpl: async (url) => {
      if (url.endsWith('/prompt')) return Response.json({ prompt_id: 'job-1' });
      if (url.endsWith('/history/job-1')) return Response.json({ 'job-1': { status: { completed: true }, outputs: { 9: { images: [{ filename: 'nexus.png', subfolder: '', type: 'output' }] } } } });
      return new Response(png);
    }
  });
  try {
    await service.generate({ prompt: 'Nucleo', size: '512x512' });
    assert.equal(fs.existsSync(generated), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('chunked image JSON is rejected before an oversized body is materialized', async () => {
  const fixture = providerStream({ length: 48 * 1024 * 1024 });
  await assert.rejects(imageService(async () => fixture.response).generate({ prompt: 'Core' }), { code: 'IMAGE_RESPONSE_INVALID' });
  assert.ok(fixture.produced() < 34 * 1024 * 1024);
  assert.equal(fixture.cancelled(), true);
});

test('declared oversized JSON and HTTP failure cancel unread bodies', async () => {
  for (const options of [{ declaredLength: 64 * 1024 * 1024, status: 200 }, { status: 503 }]) {
    const fixture = providerStream({ length: 64 * 1024 * 1024, ...options });
    await assert.rejects(imageService(async () => fixture.response).generate({ prompt: 'Core' }), {
      code: options.status === 503 ? 'IMAGE_PROVIDER_ERROR' : 'IMAGE_RESPONSE_INVALID'
    });
    assert.equal(fixture.cancelled(), true);
    assert.ok(fixture.produced() <= 64 * 1024);
  }
});

test('caller cancellation releases a stalled provider body without degrading capability', async () => {
  const fixture = providerStream({ stalled: true });
  const service = imageService(async () => fixture.response);
  const controller = new AbortController();
  const result = service.generate({ prompt: 'Core', signal: controller.signal });
  setImmediate(() => controller.abort());
  await assert.rejects(result, { name: 'AbortError', code: 'IMAGE_CANCELLED' });
  assert.equal(fixture.cancelled(), true);
  assert.deepEqual(service.capabilityState(), { state: 'available', mode: 'server-side' });
});

test('an already cancelled request never contacts the image provider', async () => {
  let requests = 0;
  const controller = new AbortController(); controller.abort();
  await assert.rejects(imageService(async () => { requests++; return Response.json({}); }).generate({ prompt: 'Core', signal: controller.signal }), { code: 'IMAGE_CANCELLED' });
  assert.equal(requests, 0);
});

test('ComfyUI queue and history metadata enforce their own smaller cap', async () => {
  for (const stage of ['queue', 'history']) {
    const fixture = providerStream({ length: 8 * 1024 * 1024 });
    let requests = 0;
    const service = imageService(async () => {
      requests++;
      return stage === 'queue' || requests > 1 ? fixture.response : Response.json({ prompt_id: 'job-1' });
    }, { protocol: 'comfyui', sleep: async () => {} });
    await assert.rejects(service.generate({ prompt: 'Core' }), { code: 'IMAGE_RESPONSE_INVALID' });
    assert.ok(fixture.produced() < 3 * 1024 * 1024);
    assert.equal(fixture.cancelled(), true);
  }
});

test('ComfyUI rejects an oversized binary stream and removes only its described output', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-image-output-'));
  const output = path.join(root, 'nexus.png'); const unrelated = path.join(root, 'keep.png');
  fs.writeFileSync(output, png); fs.writeFileSync(unrelated, png);
  const fixture = providerStream({ length: 48 * 1024 * 1024 });
  const service = imageService(async (url) => {
    if (url.endsWith('/prompt')) return Response.json({ prompt_id: 'job-1' });
    if (url.endsWith('/history/job-1')) return Response.json({ 'job-1': { outputs: { 9: { images: [{ filename: 'nexus.png', type: 'output' }] } } } });
    return fixture.response;
  }, { protocol: 'comfyui', sleep: async () => {}, outputRoot: root });
  try {
    await assert.rejects(service.generate({ prompt: 'Core' }), { code: 'IMAGE_RESPONSE_INVALID' });
    assert.equal(fixture.cancelled(), true);
    assert.ok(fixture.produced() < 26 * 1024 * 1024);
    assert.equal(fs.existsSync(output), false);
    assert.equal(fs.existsSync(unrelated), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('FLUX.2 klein: workflow e disponibilità solo con encoder e VAE validi', () => {
  const workflow = buildComfyWorkflow({ prompt: 'Faro', size: '1024x1536', model: 'flux-2-klein-4b-fp8.safetensors', textEncoder: 'qwen_3_4b_fp8_mixed.safetensors', vae: 'flux2-vae.safetensors', seed: 7 });
  assert.equal(workflow[1].inputs.unet_name, 'flux-2-klein-4b-fp8.safetensors');
  assert.deepEqual([workflow[2].inputs.clip_name, workflow[2].inputs.type], ['qwen_3_4b_fp8_mixed.safetensors', 'flux2']);
  assert.deepEqual([workflow[7].inputs.width, workflow[7].inputs.height], [1024, 1536]);
  assert.deepEqual([workflow[8].inputs.steps, workflow[8].inputs.cfg, workflow[8].inputs.sampler_name, workflow[8].inputs.seed], [4, 1, 'euler', 7]);
  const base = { endpoint: 'http://127.0.0.1:8188/', protocol: 'comfyui', model: 'flux-2-klein-4b-fp8.safetensors' };
  assert.equal(new ImageGenerationService({ ...base, textEncoder: 'qwen_3_4b_fp8_mixed.safetensors', vae: 'flux2-vae.safetensors' }).available, true);
  assert.equal(new ImageGenerationService({ ...base, textEncoder: '../segreto.safetensors', vae: 'flux2-vae.safetensors' }).available, false, 'niente percorsi');
  assert.equal(new ImageGenerationService({ ...base, vae: 'flux2-vae.safetensors' }).available, false, 'encoder obbligatorio');
});

test('pesi in fp8: il tipo dei pesi arriva al loader, valori sconosciuti tornano a default', () => {
  const fp8 = buildComfyWorkflow({ prompt: 'x', size: '512x512', model: 'z.safetensors', textEncoder: 'q.safetensors', vae: 'ae.safetensors', weightDtype: 'fp8_e4m3fn' });
  assert.equal(fp8[1].inputs.weight_dtype, 'fp8_e4m3fn');
  const odd = buildComfyWorkflow({ prompt: 'x', size: '512x512', model: 'z.safetensors', textEncoder: 'q.safetensors', vae: 'ae.safetensors', weightDtype: '; rm' });
  assert.equal(odd[1].inputs.weight_dtype, 'default');
  assert.equal(new ImageGenerationService({ weightDtype: 'int3' }).weightDtype, 'default');
});

const zBase = { endpoint: 'http://127.0.0.1:8188/', protocol: 'comfyui', model: 'z.safetensors', textEncoder: 'q.safetensors', vae: 'ae.safetensors' };

test('ingrandimento 4K: un passo solo, colori dell originale, e senza il suo modello resta quello a 2K', () => {
  const flow = buildUpscaleWorkflow({ source: 'in.png', model: 's.safetensors', vae: 'v.safetensors', seed: 7 }), kinds = Object.values(flow).map((node) => node.class_type);
  assert.ok(flow[2].inputs.megapixels > 8);
  assert.equal(flow[8].inputs.steps, 1);
  // Con «lab» su questa scheda video l'immagine esce a pezzi (visto dal vero il 28/12/2026).
  assert.equal(flow[10].inputs.color_correction_method, 'wavelet');
  assert.deepEqual(kinds.filter((kind) => /^VAE(?:En|De)code/.test(kind)), ['VAEEncodeTiled', 'VAEDecodeTiled'], 'a riquadri: la scheda video non trabocca');
  assert.ok(!kinds.includes('CLIPTextEncode'), 'nessuna descrizione: il soggetto non si reinventa');
  const base = { endpoint: 'http://127.0.0.1:8188/', protocol: 'comfyui', model: 'z.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors' };
  assert.equal(new ImageGenerationService(base).upscaler, null);
  assert.equal(new ImageGenerationService({ ...base, upscaleModel: '../x.safetensors', upscaleVae: 'v.safetensors' }).upscaler, null);
  assert.deepEqual(new ImageGenerationService({ ...base, upscaleModel: 's.safetensors', upscaleVae: 'w.safetensors' }).upscaler, { model: 's.safetensors', vae: 'w.safetensors' });
});

test('ingrandimento 4K: se il suo modello non è installato riesce lo stesso, una volta sola', async () => {
  for (const [status, sent] of [[400, 2], [500, 1]]) {
    const kinds = [];
    const service = new ImageGenerationService({ ...zBase, upscaleModel: 's.safetensors', upscaleVae: 'w.safetensors', sleep: async () => {}, fetchImpl: async (url, init) => {
      if (url.endsWith('/upload/image')) return Response.json({ name: 'in.png', subfolder: '', type: 'input' });
      if (url.endsWith('/prompt')) {
        kinds.push(Object.values(JSON.parse(init.body).prompt).some((node) => /^SeedVR2/.test(node.class_type)) ? '4k' : '2k');
        return kinds.at(-1) === '4k' ? Response.json({ error: 'manca' }, { status }) : Response.json({ prompt_id: 'job-4' });
      }
      if (url.endsWith('/history/job-4')) return Response.json({ 'job-4': { outputs: { 10: { images: [{ filename: 'out.png', type: 'output' }] } } } });
      return new Response(png, { headers: { 'content-type': 'image/png' } });
    } });
    const outcome = service.generate({ prompt: 'x', mode: 'upscale', source: png });
    if (status === 400) assert.equal((await outcome).mimeType, 'image/png'); else await assert.rejects(outcome);
    assert.deepEqual(kinds, ['4k', '2k'].slice(0, sent));
  }
});

test('modifica e 2K: il workflow parte dall immagine caricata e ridisegna solo in parte', () => {
  const zArgs = { prompt: 'notte', size: '1024x1024', model: 'z.safetensors', textEncoder: 'q.safetensors', vae: 'ae.safetensors' };
  const edit = buildComfyWorkflow({ ...zArgs, mode: 'edit', source: 'in.png', strength: 2 });
  assert.equal(edit[11].inputs.image, 'in.png');
  assert.equal(edit[12].inputs.megapixels, 1);
  assert.equal(edit[7].class_type, 'VAEEncode');
  assert.deepEqual(edit[7].inputs.pixels, ['12', 0]);
  assert.equal(edit[8].inputs.denoise, 0.85, 'intensità limitata');
  const upscale = buildComfyWorkflow({ ...zArgs, mode: 'upscale', source: 'in.png' });
  assert.equal(upscale[12].inputs.megapixels, 4);
  assert.equal(buildComfyWorkflow({ ...zArgs, mode: 'edit', source: 'in.png' })[8].inputs.denoise, 0.75, 'intensità predefinita');
  assert.deepEqual([upscale[8].inputs.steps, upscale[8].inputs.denoise], [5, 0.33]);
  assert.equal(buildComfyWorkflow({ ...zArgs, mode: 'edit' })[11], undefined, 'senza sorgente resta una creazione');
});

test('modifica: capability "edit" solo con FLUX.2 klein su ComfyUI, sorgente validata prima di contattare il provider', async () => {
  let requests = 0;
  const service = new ImageGenerationService({ ...zBase, fetchImpl: async () => { requests++; return Response.json({}); } });
  assert.deepEqual(service.capabilityState(), { state: 'available', mode: 'edit' });
  assert.equal(imageService(async () => Response.json({})).editable, false);
  await assert.rejects(service.generate({ prompt: 'notte', mode: 'edit', source: Buffer.from('non immagine') }), { code: 'IMAGE_SOURCE_INVALID' });
  await assert.rejects(service.generate({ prompt: 'notte', mode: 'rubare' }), { code: 'IMAGE_MODE_INVALID' });
  await assert.rejects(imageService(async () => Response.json({})).generate({ prompt: 'notte', mode: 'edit', source: png }), { code: 'IMAGE_EDIT_UNAVAILABLE' });
  assert.equal(requests, 0);
});

test('modifica: carica la sorgente, usa il nome restituito e la cancella dall input', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-image-edit-'));
  const outputRoot = path.join(root, 'output'); const inputRoot = path.join(root, 'input');
  fs.mkdirSync(outputRoot); fs.mkdirSync(inputRoot);
  let workflow = null; let uploadedName = '';
  const service = new ImageGenerationService({ ...zBase, outputRoot, sleep: async () => {}, fetchImpl: async (url, init) => {
    if (url.endsWith('/upload/image')) {
      const file = init.body.get('image');
      uploadedName = file.name;
      fs.writeFileSync(path.join(inputRoot, uploadedName), png);
      return Response.json({ name: uploadedName, subfolder: '', type: 'input' });
    }
    if (url.endsWith('/prompt')) { workflow = JSON.parse(init.body).prompt; return Response.json({ prompt_id: 'job-2' }); }
    if (url.endsWith('/history/job-2')) return Response.json({ 'job-2': { outputs: { 10: { images: [{ filename: 'out.png', type: 'output' }] } } } });
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  } });
  try {
    const result = await service.generate({ prompt: 'notte', mode: 'edit', source: png, strength: 0.5 });
    assert.equal(result.mimeType, 'image/png');
    assert.match(uploadedName, /^nexusnxs-source-[\w-]+\.png$/);
    assert.equal(workflow[11].inputs.image, uploadedName);
    assert.equal(workflow[8].inputs.denoise, 0.5);
    assert.equal(fs.existsSync(path.join(inputRoot, uploadedName)), false, 'sorgente rimossa');
    assert.equal(service.active, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('modifica: un nome di upload con percorso viene rifiutato', async () => {
  const service = new ImageGenerationService({ ...zBase, sleep: async () => {}, fetchImpl: async () => Response.json({ name: '../escape.png' }) });
  await assert.rejects(service.generate({ prompt: 'notte', mode: 'edit', source: png }), { code: 'IMAGE_PROVIDER_ERROR' });
});

test('preriscaldamento: un passo leggero, mai in parallelo né più di uno ogni 30 s', async () => {
  let clock = 1_000_000; const workflows = [];
  const service = new ImageGenerationService({ ...zBase, now: () => clock, freeMemory: () => Infinity, sleep: async () => {}, fetchImpl: async (url, init) => {
    if (url.endsWith('/prompt')) { workflows.push(JSON.parse(init.body).prompt); return Response.json({ prompt_id: 'warm' }); }
    if (url.endsWith('/history/warm')) return Response.json({ warm: { outputs: { 10: { images: [{ filename: 'w.png', type: 'output' }] } } } });
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  } });
  assert.equal(service.warm(), true);
  assert.equal(service.warm(), false, 'già in corso');
  await service.warming;
  assert.equal(workflows.length, 1);
  assert.deepEqual([workflows[0][7].inputs.width, workflows[0][8].inputs.steps], [512, 1]);
  assert.equal(service.warm(), false, 'limite di 30 s');
  clock += 31_000;
  service.active = 1;
  assert.equal(service.warm(), false, 'mai durante una generazione');
  service.active = 0;
  assert.equal(service.warm(), true);
  await service.warming;
  assert.equal(imageService(async () => Response.json({})).warm(), false, 'solo ComfyUI');
});

test('preriscaldamento fallito non degrada la capability', async () => {
  // RAM libera simulata: il test non deve dipendere dalla memoria reale del PC (sotto 6 GB il preriscaldamento è saltato).
  const service = new ImageGenerationService({ ...zBase, freeMemory: () => 64 * 1024 ** 3, sleep: async () => {}, fetchImpl: async () => new Response('no', { status: 503 }) });
  assert.equal(service.warm(), true);
  await service.warming;
  assert.deepEqual(service.capabilityState(), { state: 'available', mode: 'edit' });
});

test('arbitro GPU: libera la VRAM della chat prima di disegnare, poi restituisce quella di ComfyUI e ricarica la chat', async () => {
  const events = [];
  const service = new ImageGenerationService({ ...zBase, gpuGraceMs: 0, sleep: async () => {}, fetchImpl: async (url) => {
    if (url.endsWith('/free')) { events.push('comfy-free'); return Response.json({}); }
    if (url.endsWith('/prompt')) { events.push('render'); return Response.json({ prompt_id: 'g' }); }
    if (url.endsWith('/history/g')) return Response.json({ g: { outputs: { 10: { images: [{ filename: 'g.png', type: 'output' }] } } } });
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  } });
  let restored;
  const restoredOnce = new Promise((resolve) => { restored = resolve; });
  service.releaseChatMemory = async () => { events.push('chat-release'); };
  service.restoreChatMemory = () => { events.push('chat-restore'); restored(); };
  await service.generate({ prompt: 'faro' });
  await restoredOnce;
  assert.deepEqual(events, ['chat-release', 'render', 'comfy-free', 'chat-restore']);
});

function graceService(events, gpuGraceMs) {
  const service = new ImageGenerationService({ ...zBase, gpuGraceMs, sleep: async () => {}, fetchImpl: async (url) => {
    if (url.endsWith('/free')) { events.push('comfy-free'); return Response.json({}); }
    if (url.endsWith('/prompt')) { events.push('render'); return Response.json({ prompt_id: 'w' }); }
    if (url.endsWith('/history/w')) return Response.json({ w: { outputs: { 10: { images: [{ filename: 'w.png', type: 'output' }] } } } });
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  } });
  service.releaseChatMemory = async () => { events.push('chat-release'); };
  return service;
}

test('finestra immagini: immagini ravvicinate non rimbalzano col modello linguistico, poi la chat torna', async () => {
  const events = [];
  const service = graceService(events, 40);
  let restored;
  const restoredOnce = new Promise((resolve) => { restored = resolve; });
  service.restoreChatMemory = () => { events.push('chat-restore'); restored(); };
  await service.generate({ prompt: 'faro' });
  assert.equal(service.holdingGpu, true, 'la GPU resta alle immagini durante la finestra');
  await service.generate({ prompt: 'volpe' });
  assert.deepEqual(events, ['chat-release', 'render', 'render'], 'un solo rilascio, nessun /free tra le due');
  await restoredOnce;
  assert.deepEqual(events.slice(3), ['comfy-free', 'chat-restore']);
  assert.equal(service.holdingGpu, false);
});

test('finestra immagini: una risposta in arrivo riprende subito la GPU senza doppio caricamento', async () => {
  const events = [];
  const service = graceService(events, 60_000);
  service.restoreChatMemory = () => { events.push('chat-restore'); };
  await service.generate({ prompt: 'faro' });
  await service.yieldGpu({ restore: false });
  assert.equal(service.holdingGpu, false);
  assert.equal(service.graceTimer, null, 'finestra chiusa');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(events, ['chat-release', 'render', 'comfy-free'], 'la chat carica da sé il suo modello');
});

test('RAM: dopo l’inattività ComfyUI libera anche la RAM; una nuova immagine annulla il rilascio', async () => {
  const bodies = [];
  const service = new ImageGenerationService({ ...zBase, gpuGraceMs: 0, ramIdleMs: 400, sleep: async () => {}, fetchImpl: async (url, init) => {
    if (url.endsWith('/free')) { bodies.push(JSON.parse(init.body)); return Response.json({}); }
    if (url.endsWith('/prompt')) return Response.json({ prompt_id: 'w' });
    if (url.endsWith('/history/w')) return Response.json({ w: { outputs: { 10: { images: [{ filename: 'w.png', type: 'output' }] } } } });
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  } });
  service.releaseChatMemory = async () => {};
  service.restoreChatMemory = () => {};
  await service.generate({ prompt: 'faro' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(bodies, [{ unload_models: true }], 'subito: solo VRAM, i pesi restano in RAM per la prossima immagine');
  assert.ok(service.ramTimer, 'rilascio RAM programmato');
  await service.generate({ prompt: 'volpe' });
  for (let tries = 0; tries < 100 && !bodies.at(-1).free_memory; tries += 1) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(bodies.at(-1), { unload_models: true, free_memory: true }, 'dopo l’inattività: anche la RAM');
  assert.equal(bodies.filter((body) => body.free_memory).length, 1, 'un solo rilascio completo');
});

test('arbitro GPU: un rilascio bloccato o fallito non ferma la generazione', async () => {
  const service = new ImageGenerationService({ ...zBase, sleep: async () => {}, fetchImpl: async (url) => {
    if (url.endsWith('/prompt')) return Response.json({ prompt_id: 'h' });
    if (url.endsWith('/history/h')) return Response.json({ h: { outputs: { 10: { images: [{ filename: 'h.png', type: 'output' }] } } } });
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  } });
  service.releaseChatMemory = async () => { throw new Error('ollama spento'); };
  assert.equal((await service.generate({ prompt: 'faro' })).mimeType, 'image/png');
});

test('PNG: il workflow di ComfyUI e gli altri metadati testuali non lasciano il server', () => {
  const chunk = (type, data) => {
    const body = Buffer.from(data, 'latin1');
    const header = Buffer.alloc(8);
    header.writeUInt32BE(body.length, 0);
    header.write(type, 4, 'latin1');
    return Buffer.concat([header, body, Buffer.from([1, 2, 3, 4])]);
  };
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = chunk('IHDR', '\0\0\0\x01\0\0\0\x01\x08\x02\0\0\0');
  const idat = chunk('IDAT', 'pixels');
  const iend = chunk('IEND', '');
  const dirty = Buffer.concat([signature, ihdr, chunk('tEXt', 'prompt\0{"ckpt_name":"segreto.safetensors"}'), chunk('iTXt', 'workflow\0\0\0\0\0{}'), idat, chunk('tIME', '1234567'), iend]);
  const clean = stripPngMetadata(dirty);
  assert.deepEqual(clean, Buffer.concat([signature, ihdr, idat, iend]));
  assert.ok(!clean.includes('segreto'));
  const already = Buffer.concat([signature, ihdr, idat, iend]);
  assert.equal(stripPngMetadata(already), already, 'nessuna copia se non c’è nulla da togliere');
  assert.equal(stripPngMetadata(Buffer.concat([signature, ihdr.subarray(0, 10)])).length, 18, 'PNG troncato: invariato');
});
test('modifica di una zona: rumore solo nella maschera e ricomposizione sull’originale', () => {
  const base = { prompt: 'cielo al tramonto', size: '1024x1024', model: 'z.safetensors', textEncoder: 'q.safetensors', vae: 'ae.safetensors', mode: 'edit', source: 'src.png', seed: 1 };
  const plain = buildComfyWorkflow(base);
  assert.equal(plain[13], undefined, 'senza maschera il workflow di modifica non cambia');
  const zoned = buildComfyWorkflow({ ...base, mask: 'mask.png', strength: 0.5 });
  assert.deepEqual(zoned[13], { class_type: 'LoadImageMask', inputs: { image: 'mask.png', channel: 'red' } });
  assert.deepEqual(zoned[8].inputs.latent_image, ['14', 0]);
  assert.equal(zoned[8].inputs.denoise, 1, 'intensità piena al centro della zona');
  assert.deepEqual(zoned[14].inputs.mask, ['19', 0], 'il rumore segue la maschera sfumata');
  assert.equal(zoned[16].class_type, 'GrowMask');
  assert.equal(zoned[20].class_type, 'DifferentialDiffusion', 'intensità per pixel: la zona sfuma nei colori intorno');
  assert.deepEqual(zoned[8].inputs.model, ['20', 0]);
  assert.deepEqual(plain[8].inputs.model, ['1', 0], 'senza maschera il modello resta quello normale');
  assert.deepEqual(zoned[10].inputs.images, ['15', 0]);
  assert.deepEqual(zoned[15].inputs.destination, ['12', 0]);
  // Bordo sfumato: la fusione usa la maschera sfocata, non quella netta (niente bordo dritto visibile).
  assert.deepEqual(zoned[15].inputs.mask, ['19', 0]);
  assert.equal(zoned[18].class_type, 'ImageBlur');
  assert.ok(zoned[18].inputs.blur_radius <= 31, 'ImageBlur accetta al massimo 31 px');
  assert.equal(buildComfyWorkflow({ ...base, mode: 'upscale', mask: 'mask.png' })[13], undefined, 'la maschera vale solo per la modifica');
});
test('preriscaldamento: saltato se la RAM libera del PC è sotto la soglia (lo chiedono anche gli ospiti)', () => {
  let free = 2 * 1024 ** 3;
  const calls = [];
  const service = new ImageGenerationService({ ...zBase, freeMemory: () => free, sleep: async () => {}, fetchImpl: async (url) => { calls.push(url); return Response.json({}); } });
  assert.equal(service.warm(), false);
  assert.deepEqual(calls, [], 'nessun carico su ComfyUI');
  free = 12 * 1024 ** 3;
  assert.equal(service.warm(), true);
});
test('ComfyUI su richiesta: si ferma dopo l’inattività e si riaccende alla prima immagine, un solo avvio', async () => {
  let up = true; const actions = [];
  const service = new ImageGenerationService({ ...zBase, gpuGraceMs: 0, ramIdleMs: 0, sleep: async () => {}, fetchImpl: async (url) => {
    if (url.endsWith('/system_stats')) { if (!up) throw new Error('ECONNREFUSED'); return Response.json({}); }
    if (url.endsWith('/free')) return Response.json({});
    if (url.endsWith('/prompt')) return Response.json({ prompt_id: 'w' });
    if (url.endsWith('/history/w')) return Response.json({ w: { outputs: { 10: { images: [{ filename: 'w.png', type: 'output' }] } } } });
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  } });
  service.releaseChatMemory = async () => {};
  service.restoreChatMemory = () => {};
  service.attachProcessControl({ start: async () => { actions.push('start'); up = true; }, stop: async () => { actions.push('stop'); up = false; } }, { idleMs: 60_000 });
  assert.ok(service.serviceTimer, 'arresto programmato già all’avvio del server');
  assert.equal(await service.stopService(), true);
  assert.equal(service.capabilityState().state, 'available', 'spento per risparmio non è un guasto');
  await Promise.all([service.generate({ prompt: 'faro' }), service.generate({ prompt: 'volpe' })]);
  assert.deepEqual(actions, ['stop', 'start', 'stop'], 'una sola riaccensione anche con due richieste; finite, la memoria torna alla chat');
  service.active = 1;
  assert.equal(await service.stopService(), false, 'mai durante un disegno');
  service.active = 0;
  service.cancelServiceStop();
});

test('ComfyUI su richiesta: il preriscaldamento lo riaccende', async () => {
  let up = false; const actions = [];
  const service = new ImageGenerationService({ ...zBase, freeMemory: () => Infinity, sleep: async () => {}, fetchImpl: async (url) => {
    if (url.endsWith('/system_stats')) { if (!up) throw new Error('ECONNREFUSED'); return Response.json({}); }
    if (url.endsWith('/prompt')) return Response.json({ prompt_id: 'w' });
    if (url.endsWith('/history/w')) return Response.json({ w: { outputs: { 10: { images: [{ filename: 'w.png', type: 'output' }] } } } });
    return new Response(png, { headers: { 'content-type': 'image/png' } });
  } });
  service.attachProcessControl({ start: async () => { actions.push('start'); up = true; }, stop: async () => { actions.push('stop'); up = false; } });
  service.serviceDown = true;
  assert.equal(service.warm(), true);
  await service.warming;
  assert.deepEqual(actions, ['start']);
  assert.equal(service.serviceDown, false);
  service.cancelServiceStop();
});
test('ComfyUI non parte con il server: se all’avvio non risponde è spento, senza timer né guasti', async () => {
  const actions = [];
  const service = new ImageGenerationService({ ...zBase, fetchImpl: async (url) => {
    if (url.endsWith('/system_stats')) throw new Error('ECONNREFUSED');
    return Response.json({});
  } });
  service.attachProcessControl({ start: async () => { actions.push('start'); }, stop: async () => { actions.push('stop'); } }, { idleMs: 60_000 });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(service.serviceDown, true);
  assert.equal(service.serviceTimer, null, 'nothing to stop');
  assert.deepEqual([service.resourceState().state, service.resourceState().asleep], ['on', true], 'in attesa della prima richiesta, non spento');
  assert.equal(service.capabilityState().state, 'available');
  assert.deepEqual(actions, []);
});
test('resourceState: acceso, in attesa e al lavoro', () => {
  const service = new ImageGenerationService({ ...zBase });
  service.attachProcessControl({ start: async () => {}, stop: async () => {} }, { idleMs: 60_000 });
  assert.equal(service.resourceState().state, 'on');
  assert.ok(service.resourceState().stopsAt > 0);
  service.serviceDown = true;
  assert.deepEqual(service.resourceState(), { configured: true, state: 'on', asleep: true, onDemand: true, stopsAt: 0 });
  service.active = 1;
  assert.equal(service.resourceState().state, 'busy');
  service.active = 0;
  service.cancelServiceStop();
  assert.equal(new ImageGenerationService({}).resourceState().configured, false);
});
test('interruttore immagini: spento ferma ComfyUI a disegno finito e rifiuta le richieste, acceso resta acceso anche in attesa', async () => {
  const actions = [];
  const service = new ImageGenerationService({ ...zBase, fetchImpl: async () => Response.json({}) });
  service.attachProcessControl({ start: async () => { actions.push('start'); }, stop: async () => { actions.push('stop'); } }, { idleMs: 60_000 });
  service.active = 1;
  assert.equal(await service.setSwitch(false), false, 'un disegno in corso finisce');
  assert.ok(service.settleTimer, 'poi si riprova da solo');
  service.active = 0;
  assert.equal(await service.settleSwitch(), true);
  assert.deepEqual(actions, ['stop']);
  assert.equal(service.settleTimer, null);
  assert.equal(service.resourceState().state, 'off');
  assert.equal(service.resourceState().configured, true, 'Control continua a mostrare l’interruttore');
  assert.deepEqual(service.capabilityState(), { state: 'unavailable', mode: 'off' });
  assert.equal(service.warm(), false);
  await assert.rejects(service.generate({ prompt: 'faro' }), /spente in questo momento/);
  assert.equal(service.lastFailureAt, 0, 'spento non è un guasto');
  await service.setSwitch(true);
  assert.deepEqual([service.resourceState().state, service.resourceState().asleep], ['on', true]);
  assert.deepEqual(actions, ['stop'], 'accendere non occupa memoria: ComfyUI parte con la prima richiesta');
  service.cancelServiceStop();
});
test('interruttore immagini: segue il motore AI, ricorda la scelta fino al riavvio del PC', () => {
  const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-image-switch-')), 'image-switch.json');
  let ai = false;
  const options = { filePath, follows: () => ai, bootTimeMs: 1_000, now: () => 2_000 };
  const first = new ImageSwitch(options);
  assert.equal(first.on, false);
  ai = true;
  assert.equal(first.on, true);
  first.choose(false);
  assert.equal(first.on, false);
  assert.equal(new ImageSwitch(options).on, false, 'il riavvio del solo server conserva la scelta');
  assert.equal(new ImageSwitch({ ...options, bootTimeMs: 3_000 }).on, true, 'dopo un avvio del PC segue di nuovo il motore');
  first.choose(null);
  assert.equal(fs.existsSync(filePath), false);
  fs.writeFileSync(filePath, '{');
  assert.equal(new ImageSwitch(options).on, true, 'un file rovinato non blocca nulla');
  fs.rmSync(path.dirname(filePath), { recursive: true, force: true });
});
test('FLUX.2 klein: encoder flux2, latente FLUX.2, 4 passi euler, modifica e ingrandimento', () => {
  const generate = buildComfyWorkflow({ prompt: 'Lago', size: '1024x1024', model: 'flux-2-klein-4b-fp8.safetensors', textEncoder: 'qwen_3_4b_fp8_mixed.safetensors', vae: 'flux2-vae.safetensors', seed: 7 });
  assert.equal(generate[2].inputs.type, 'flux2');
  assert.equal(generate[4], undefined, 'niente ModelSamplingAuraFlow');
  assert.equal(generate[7].class_type, 'EmptyFlux2LatentImage');
  assert.deepEqual(generate[8].inputs.model, ['1', 0]);
  assert.equal(generate[8].inputs.steps, 4);
  assert.equal(generate[8].inputs.sampler_name, 'euler');
  const upscale = buildComfyWorkflow({ prompt: 'Lago', size: '1024x1024', model: 'k.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors', mode: 'upscale', source: 'in.png' });
  assert.equal(upscale[7].class_type, 'VAEEncode');
  assert.equal(upscale[8].inputs.denoise, 0.33);
  assert.equal(upscale[8].inputs.sampler_name, 'euler');
  const masked = buildComfyWorkflow({ prompt: 'Luna', size: '1024x1024', model: 'k.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors', mode: 'edit', source: 'in.png', mask: 'm.png' });
  assert.deepEqual(masked[20].inputs.model, ['1', 0]);
});

test('accensione anticipata: un solo avvio anche se il disegno arriva subito dopo', async () => {
  let up = false, starts = 0;
  const service = new ImageGenerationService({ endpoint: 'http://127.0.0.1:8188', model: 'm.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors', protocol: 'comfyui', fetchImpl: async () => { if (!up) throw new Error('chiuso'); return { ok: true, body: null }; } });
  service.attachProcessControl({ start: async () => { starts += 1; await new Promise((resolve) => setImmediate(resolve)); up = true; }, stop: async () => {} });
  service.wake();
  await Promise.all([service.ensureService(), service.ensureService()]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(starts, 1);
  assert.ok(service.serviceStopAt > 0, 'nessun disegno: si rispegne da solo');
  service.cancelServiceStop();
});

test('immagini spente ma motore rimasto acceso da prima: il server lo ferma appena parte', async () => {
  let up = true, stops = 0;
  const service = new ImageGenerationService({ endpoint: 'http://127.0.0.1:8188', model: 'm.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors', protocol: 'comfyui', fetchImpl: async () => { if (!up) throw new Error('chiuso'); return { ok: true, body: null }; } });
  service.ownerSwitch.choose(false);
  service.attachProcessControl({ start: async () => {}, stop: async () => { stops += 1; up = false; } });
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([stops, service.serviceDown], [1, true]);
  service.cancelServiceStop();
  // Prima risposta persa mentre il server si avvia: il secondo controllo lo trova lo stesso.
  let late = true;
  const slow = new ImageGenerationService({ endpoint: 'http://127.0.0.1:8188', model: 'm.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors', protocol: 'comfyui', fetchImpl: async () => { if (late) { late = false; throw new Error('tempo scaduto'); } return { ok: true, body: null }; } });
  slow.ownerSwitch.choose(false);
  slow.attachProcessControl({ start: async () => {}, stop: async () => { stops += 1; } }, { recheckMs: 5 });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(stops, 2);
  slow.cancelServiceStop();
});

test('la chat riprende: ComfyUI si chiude prima, e una nuova immagine aspetta che abbia finito', async () => {
  const actions = [], posts = []; let up = true, closed;
  const service = new ImageGenerationService({ endpoint: 'http://127.0.0.1:8188', model: 'm.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors', protocol: 'comfyui', gpuGraceMs: 0, freeMemory: () => Infinity, sleep: async () => {}, fetchImpl: async (url) => { posts.push(new URL(url).pathname); if (!up) throw new Error('chiuso'); return { ok: true, body: null }; } });
  service.releaseChatMemory = async () => { actions.push('libera'); };
  service.restoreChatMemory = async () => { actions.push('chat'); };
  service.attachProcessControl({ start: async () => { actions.push('accendi'); up = true; }, stop: () => new Promise((resolve) => { closed = () => { up = false; actions.push('chiuso'); resolve(); }; }) });
  assert.equal(service.warm(), true);
  await service.warming;
  assert.ok(!posts.includes('/prompt'), 'la chat occupa la memoria video: si accende solo il processo');
  await service.prepareGpu();
  const back = service.yieldGpu();
  await new Promise((resolve) => setImmediate(resolve));
  const next = service.ensureService();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(actions, ['libera'], 'nessuno parte finché non è chiuso');
  closed();
  await Promise.all([back, next]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(actions.slice(0, 2), ['libera', 'chiuso']);
  assert.deepEqual(actions.slice(2).sort(), ['accendi', 'chat']);
  assert.ok(!posts.includes('/free'), 'chiuderlo basta');
  service.cancelServiceStop(); service.cancelRamRelease();
});

test('le immagini dell\'AI lo dichiarano nel file, senza toccare i pixel né dire altro', () => {
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  for (const [composite, term] of [[false, '/trainedAlgorithmicMedia'], [true, '/compositeWithTrainedAlgorithmicMedia']]) {
    const marked = markSynthetic(pixel, { composite }), length = marked.readUInt32BE(33);
    assert.ok(marked.includes(term));
    assert.equal(marked.toString('latin1', 37, 41), 'iTXt');
    assert.equal(marked.readUInt32BE(41 + length), require('node:zlib').crc32(marked.subarray(37, 41 + length)));
    assert.deepEqual(stripPngMetadata(marked), pixel);
    assert.doesNotMatch(marked.toString('latin1'), /flux|qwen|comfy/i);
  }
  assert.deepEqual(markSynthetic(Buffer.from('RIFF')), Buffer.from('RIFF'));
});

test('il grafico: scritte e modifiche passano da lui, foto e zone disegnate restano al generatore', async () => {
  for (const text of ['A sign that reads "Forno del Borgo"', 'una locandina per la festa', 'A clean infographic about coffee', 'logo gufo', 'three red apples on a table', 'una nonna e due bambini', '3 cats']) assert.equal(needsPrecision(text), true, text);
  for (const text of ['A red fox on moss at dawn', 'un pescatore sul molo', 'A 24" monitor on a desk', 'an analogous landscape', 'portrait, 85 mm lens', 'a three quarters view', 'at f/2 with soft light', 'un sentiero nel bosco']) assert.equal(needsPrecision(text), false, text);
  const made = buildDesignWorkflow({ prompt: 'x', size: '1024x1536', model: 'm.safetensors', textEncoder: 't.safetensors', vae: 'v.safetensors' });
  assert.deepEqual([made[10].inputs.width, made[10].inputs.height, made[6].inputs.steps], [1024, 1536, 12]);
  assert.equal(made[4].inputs.vae, undefined);
  const changed = buildDesignWorkflow({ prompt: 'x', size: '1024x1024', source: 'in.png', model: 'm.safetensors', textEncoder: 't.safetensors', vae: 'v.safetensors' });
  assert.deepEqual(changed[4].inputs['images.image_1'], ['21', 0], 'l\'immagine si guarda, non si ricomincia');
  assert.deepEqual(changed[10].inputs.width, ['22', 0], 'stesse proporzioni di partenza');

  const names = { designModel: 'm.safetensors', designTextEncoder: 't.safetensors', designVae: 'v.safetensors' };
  const drawn = async (request, { status = 200, free = 24e9 } = {}) => {
    const seen = [];
    const service = new ImageGenerationService({ ...zBase, ...names, freeMemory: () => free, sleep: async () => {}, fetchImpl: async (url, init) => {
      if (url.endsWith('/upload/image')) return Response.json({ name: 'in.png', subfolder: '', type: 'input' });
      if (url.endsWith('/prompt')) {
        const flow = JSON.parse(init.body).prompt, designer = flow[4]?.class_type === 'TextEncodeMingImageEdit';
        seen.push(designer ? flow[4].inputs.prompt : 'generatore');
        return designer && status !== 200 ? Response.json({ error: 'manca' }, { status }) : Response.json({ prompt_id: 'job-5' });
      }
      if (url.endsWith('/history/job-5')) return Response.json({ 'job-5': { outputs: { 13: { images: [{ filename: 'out.png', type: 'output' }] } } } });
      return new Response(png, { headers: { 'content-type': 'image/png' } });
    } });
    await service.generate(request);
    return seen;
  };
  const edit = { prompt: 'scena intera', change: 'metti la neve', mode: 'edit', source: png };
  assert.deepEqual(await drawn({ prompt: 'A red fox' }), ['generatore']);
  assert.deepEqual(await drawn({ prompt: 'A sign "Bar"' }), ['A sign "Bar"']);
  assert.deepEqual(await drawn(edit), ['metti la neve. Keep everything else in the picture exactly the same.'], 'le parole di chi chiede, non la scena riscritta');
  assert.match((await drawn({ ...edit, strength: .55 }))[0], /subtly/);
  assert.match((await drawn({ ...edit, strength: .88 }))[0], /boldly/);
  assert.deepEqual(await drawn({ ...edit, mask: png }), ['generatore']);
  assert.deepEqual(await drawn(edit, { free: 6e9 }), ['generatore'], 'poca memoria libera: si resta leggeri');
  assert.equal((await drawn(edit, { status: 400 })).at(-1), 'generatore', 'non installato: l\'immagine riesce lo stesso');
});

test('il pittore: foto e scene passano da lui; con poca memoria o senza i suoi file resta il generatore', async () => {
  const painter = { model: 'p.safetensors', lora: 'l.safetensors', textEncoder: 'q.safetensors', vae: 'v.safetensors' };
  const flow = buildPaintWorkflow({ prompt: 'A fox', size: '1536x1024', ...painter });
  assert.deepEqual([flow[7].inputs.width, flow[7].inputs.height, flow[8].inputs.steps, flow[2].inputs.lora_name], [1536, 1024, 8, 'l.safetensors']);
  const names = { paintModel: painter.model, paintLora: painter.lora, paintTextEncoder: painter.textEncoder, paintVae: painter.vae };
  const drawn = async (request, { status = 200, free = 24e9, ...rest } = {}) => {
    const seen = [];
    const service = new ImageGenerationService({ ...zBase, ...names, ...rest, freeMemory: () => free, sleep: async () => {}, fetchImpl: async (url, init) => {
      if (url.endsWith('/upload/image')) return Response.json({ name: 'in.png', subfolder: '', type: 'input' });
      if (url.endsWith('/prompt')) {
        const kind = JSON.parse(init.body).prompt[2].class_type === 'LoraLoaderModelOnly' ? 'pittore' : 'generatore';
        seen.push(kind);
        return kind === 'pittore' && status !== 200 ? Response.json({ error: 'manca' }, { status }) : Response.json({ prompt_id: 'job-7' });
      }
      if (url.endsWith('/history/job-7')) return Response.json({ 'job-7': { outputs: { 10: { images: [{ filename: 'out.png', type: 'output' }] } } } });
      return new Response(png, { headers: { 'content-type': 'image/png' } });
    } });
    await service.generate(request);
    return seen;
  };
  assert.deepEqual(await drawn({ prompt: 'A red fox' }), ['pittore']);
  assert.deepEqual(await drawn({ prompt: 'x', mode: 'edit', source: png }), ['generatore']);
  assert.deepEqual(await drawn({ prompt: 'A red fox' }, { free: 4e9 }), ['generatore']);
  assert.deepEqual(await drawn({ prompt: 'A red fox' }, { paintLora: '' }), ['generatore']);
  assert.deepEqual(await drawn({ prompt: 'A red fox' }, { status: 400 }), ['pittore', 'generatore'], 'non installato: l\'immagine riesce lo stesso');
});

test('un errore di ComfyUI si dice subito, senza aspettare la scadenza', async () => {
  const service = new ImageGenerationService({ ...zBase, sleep: async () => {}, fetchImpl: async (url) => url.endsWith('/prompt') ? Response.json({ prompt_id: 'job-6' }) : Response.json({ 'job-6': { outputs: {}, status: { status_str: 'error', completed: false } } }) });
  await assert.rejects(service.generate({ prompt: 'x' }), { code: 'IMAGE_PROVIDER_ERROR' });
});