/**
 * @module ai/image-generation-service
 * @description Adapter server-side per un generatore immagini compatibile con il protocollo Nexus.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crc32 } = require('node:zlib');
const { setTimeout: sleepWithSignal } = require('node:timers/promises');
const { boundedResponseBytes, boundedResponseText } = require('../security/bounded-response');
const { ImageSwitch } = require('./image-switch');

const ALLOWED_SIZES = new Set(['512x512', '768x768', '1024x1024', '1024x1536', '1536x1024']);
// Un PNG 2048² fotografico arriva a ~10 MB; uno 4K, solo dall'ingrandimento, può superare i 20.
const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
const MAX_UPSCALED_BYTES = 32 * 1024 * 1024;
/** Immagine di partenza per modifica e ingrandimento. */
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const MAX_IMAGE_JSON_BYTES = Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 64 * 1024;
const MAX_METADATA_BYTES = 2 * 1024 * 1024;
const IMAGE_PROTOCOLS = new Set(['openai', 'comfyui']);

// #region 01 - Validazione endpoint e contenuti

function cleanEndpoint(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const endpoint = new URL(raw);
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname.toLowerCase());
  if ((endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && loopback))
    || endpoint.username || endpoint.password || endpoint.hash) {
    throw new Error('NEXUS_IMAGE_API_URL deve essere HTTPS oppure loopback HTTP e non contenere credenziali.');
  }
  return endpoint.toString();
}

function endpointIsLoopback(value) {
  if (!value) return false;
  const endpoint = new URL(value);
  return ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname.toLowerCase());
}

function detectImageMime(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return '';
}

/**
 * Chunk PNG che possono descrivere il server: ComfyUI scrive in `tEXt` l'intero workflow (nomi dei
 * modelli, prompt interno, seed). Tolti prima che l'immagine lasci il processo; i chunk di colore e
 * di pixel restano intatti, quindi CRC e resa non cambiano.
 */
const PNG_PRIVATE_CHUNKS = new Set(['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME']);

function stripPngMetadata(buffer) {
  if (!Buffer.isBuffer(buffer) || detectImageMime(buffer) !== 'image/png') return buffer;
  const kept = [buffer.subarray(0, 8)];
  let offset = 8;
  let removed = false;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > buffer.length) return buffer; // PNG troncato: lo valida chi lo usa, qui non si tocca.
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    if (PNG_PRIVATE_CHUNKS.has(type)) removed = true;
    else kept.push(buffer.subarray(offset, end));
    offset = end;
    if (type === 'IEND') break;
  }
  return removed ? Buffer.concat(kept) : buffer;
}

const COMPONENT_NAME = /^[\w.-]{1,160}\.safetensors$/;

/**
 * Le immagini create o cambiate dall'AI lo dichiarano nel file (XMP, vocabolario IPTC), come chiede l'articolo 50 del
 * Regolamento europeo sull'AI: lo leggono i programmi e i siti, e non dice altro.
 */
function markSynthetic(buffer, { composite = false } = {}) {
  if (!Buffer.isBuffer(buffer) || detectImageMime(buffer) !== 'image/png' || buffer.length < 45 || buffer.toString('latin1', 12, 16) !== 'IHDR') return buffer;
  const source = `http://cv.iptc.org/newscodes/digitalsourcetype/${composite ? 'compositeWithTrainedAlgorithmicMedia' : 'trainedAlgorithmicMedia'}`;
  const packet = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" Iptc4xmpExt:DigitalSourceType="${source}" xmp:CreatorTool="NexusNXS AI"/></rdf:RDF></x:xmpmeta>`;
  const body = Buffer.concat([Buffer.from('iTXtXML:com.adobe.xmp\0\0\0\0\0', 'latin1'), Buffer.from(packet, 'utf8')]);
  const size = Buffer.alloc(4), sum = Buffer.alloc(4);
  size.writeUInt32BE(body.length - 4); sum.writeUInt32BE(crc32(body));
  return Buffer.concat([buffer.subarray(0, 33), size, body, sum, buffer.subarray(33)]);
}

const WEIGHT_DTYPES = new Set(['default', 'fp8_e4m3fn', 'fp8_e5m2']);

const IMAGE_MODES = new Set(['generate', 'edit', 'upscale']);

/** Forza della modifica: 0.35 conserva la composizione, 0.85 la reinventa. */
// 0,75: cambia luce, stagione o stile mantenendo la composizione.
const clampStrength = (value) => Math.min(0.85, Math.max(0.35, Number(value) || 0.75));

/** Ingrandimento 4K fedele: SeedVR2 ricostruisce il dettaglio in un passo solo, senza ridisegnare il soggetto. */
const UPSCALE_MEGAPIXELS = 8.3;
// A riquadri: su 16 GB l'immagine intera arriva all'orlo e, traboccando nella RAM, passa da 40 a 166 secondi (28/12/2026).
const UPSCALE_TILES = { tile_size: 768, overlap: 128, temporal_size: 64, temporal_overlap: 8 };

function buildUpscaleWorkflow({ source, model, vae, seed = Math.floor(Math.random() * 2_147_483_647), megapixels = UPSCALE_MEGAPIXELS }) {
  return {
    1: { class_type: 'LoadImage', inputs: { image: source } },
    2: { class_type: 'ImageScaleToTotalPixels', inputs: { image: ['1', 0], upscale_method: 'lanczos', megapixels, resolution_steps: 16 } },
    3: { class_type: 'SeedVR2Preprocess', inputs: { resized_images: ['2', 0] } },
    4: { class_type: 'VAELoader', inputs: { vae_name: vae } },
    5: { class_type: 'VAEEncodeTiled', inputs: { pixels: ['3', 0], vae: ['4', 0], ...UPSCALE_TILES } },
    6: { class_type: 'UNETLoader', inputs: { unet_name: model, weight_dtype: 'default' } },
    7: { class_type: 'SeedVR2Conditioning', inputs: { model: ['6', 0], vae_conditioning: ['5', 0] } },
    8: { class_type: 'KSampler', inputs: { seed, steps: 1, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1, model: ['6', 0], positive: ['7', 0], negative: ['7', 1], latent_image: ['5', 0] } },
    9: { class_type: 'VAEDecodeTiled', inputs: { samples: ['8', 0], vae: ['4', 0], ...UPSCALE_TILES } },
    10: { class_type: 'SeedVR2PostProcessing', inputs: { images: ['9', 0], original_resized_images: ['2', 0], color_correction_method: 'wavelet' } },
    11: { class_type: 'SaveImage', inputs: { filename_prefix: 'NexusNXS', images: ['10', 0] } }
  };
}

function buildComfyWorkflow({ prompt, size, model, textEncoder = '', vae = '', weightDtype = 'default', mode = 'generate', source = '', mask = '', strength = 0.75, steps = null, seed = Math.floor(Math.random() * 2_147_483_647) }) {
  const [width, height] = size.split('x').map(Number);
  // FLUX.2 [klein] 4B distillato: encoder Qwen3-4B (tipo flux2), VAE FLUX.2, 4 passi euler senza CFG.
  // Misurato su RX 9070 XT a 1024²: 7–12 s contro 36–107 s del precedente Z-Image-Turbo, qualità pari o migliore.
  const sampled = ['1', 0];
  const workflow = {
    1: { class_type: 'UNETLoader', inputs: { unet_name: model, weight_dtype: WEIGHT_DTYPES.has(weightDtype) ? weightDtype : 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: textEncoder, type: 'flux2', device: 'default' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: vae } },
    5: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['2', 0] } },
    6: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['5', 0] } },
    7: { class_type: 'EmptyFlux2LatentImage', inputs: { width, height, batch_size: 1 } },
    8: { class_type: 'KSampler', inputs: { seed, steps: steps || 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1, model: sampled, positive: ['5', 0], negative: ['6', 0], latent_image: ['7', 0] } },
    9: { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    10: { class_type: 'SaveImage', inputs: { filename_prefix: 'NexusNXS', images: ['9', 0] } }
  };
  if ((mode === 'edit' || mode === 'upscale') && source) {
    // Immagine di partenza caricata nell'input di ComfyUI: ridimensionata (≈1 MP per la modifica, ≈4 MP
    // per l'ingrandimento), codificata nel latente e ridisegnata solo in parte.
    workflow[11] = { class_type: 'LoadImage', inputs: { image: source } };
    workflow[12] = { class_type: 'ImageScaleToTotalPixels', inputs: { image: ['11', 0], upscale_method: 'lanczos', megapixels: mode === 'upscale' ? 4 : 1, resolution_steps: 1 } };
    workflow[7] = { class_type: 'VAEEncode', inputs: { pixels: ['12', 0], vae: ['3', 0] } };
    Object.assign(workflow[8].inputs, mode === 'upscale'
      ? { steps: 5, denoise: 0.33 }
      : { denoise: clampStrength(strength) });
    if (mode === 'edit' && mask) {
      // Modifica di una zona: il rumore entra solo dove il proprietario ha disegnato (bianco = cambia),
      // poi la zona ridisegnata si ricompone sull'originale, così fuori dalla maschera i pixel restano identici.
      // Provato sul telefono: con denoise 0,85 la zona conservava i colori di prima (la luna chiesta non
      // compariva) e la maschera netta lasciava un bordo dritto; con denoise 1 la luna compariva ma la
      // zona perdeva la tinta del cielo (riquadro notturno su un tramonto), anche a 0,93. Ora Differential
      // Diffusion usa la maschera sfumata come intensità per pixel: piena al centro, sempre più debole verso
      // il bordo, così la zona nuova sfuma nei colori di quella intorno. La zona è un po' allargata
      // (maschera → immagine → sfocatura → maschera) e la stessa maschera sfumata ricompone l'originale.
      workflow[13] = { class_type: 'LoadImageMask', inputs: { image: mask, channel: 'red' } };
      workflow[16] = { class_type: 'GrowMask', inputs: { mask: ['13', 0], expand: 12, tapered_corners: true } };
      workflow[20] = { class_type: 'DifferentialDiffusion', inputs: { model: sampled, strength: 1 } };
      workflow[14] = { class_type: 'SetLatentNoiseMask', inputs: { samples: ['7', 0], mask: ['19', 0] } };
      workflow[8].inputs.model = ['20', 0];
      workflow[8].inputs.latent_image = ['14', 0];
      workflow[8].inputs.denoise = 1;
      workflow[17] = { class_type: 'MaskToImage', inputs: { mask: ['16', 0] } };
      workflow[18] = { class_type: 'ImageBlur', inputs: { image: ['17', 0], blur_radius: 24, sigma: 8 } };
      workflow[19] = { class_type: 'ImageToMask', inputs: { image: ['18', 0], channel: 'red' } };
      workflow[15] = { class_type: 'ImageCompositeMasked', inputs: { destination: ['12', 0], source: ['9', 0], x: 0, y: 0, resize_source: false, mask: ['19', 0] } };
      workflow[10].inputs.images = ['15', 0];
    }
  }
  return workflow;
}

// Una scritta fra virgolette, o un lavoro da grafico: insegne, locandine, schermate, infografiche.
const LETTERING = /["“«][^"”»]*\p{L}[^"”»]*["”»]|(?<!\p{L})(?:poster|flyer|leaflet|brochure|infographic|logo|lettering|typography|headline|billboard|banner|signboard|menu board|user interface|app screen|website design|book cover|album cover|business card|greeting card|invitation|label design|diagram|locandina|volantino|infografica|insegna|scritta|manifesto|copertina|biglietto|invito|etichetta|schermata|interfaccia|diagramma)(?!\p{L})/iu;
const DESIGN_STEPS = 12;
/** Sotto questa RAM libera resta il generatore leggero: il grafico ne chiede circa dieci, il pittore meno. */
const DESIGN_FREE_BYTES = 11 * 1024 ** 3;
const PAINT_FREE_BYTES = 6 * 1024 ** 3;
const PAINT_STEPS = 8;
// Una quantità precisa di cose: «due bambini», «3 apples». Il pittore ne aggiunge volentieri una, il grafico conta.
const COUNTED = /(?<!\p{L})(?:two|three|four|five|six|seven|eight|nine|ten|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|(?<![\d.,/:])(?:[2-9]|10))\s+(?!(?:quarters?|quarti|thirds?|terzi|mm|cm|km|pm|am)\b)\p{L}{3,}/iu;

const needsPrecision = (prompt) => LETTERING.test(String(prompt || '')) || COUNTED.test(String(prompt || ''));

/** Richiesta di modifica così come l'ha scritta la persona: il grafico guarda l'immagine e cambia solo quello. */
function designChange(change, strength) {
  const amount = Number(strength) || 0;
  const how = amount && amount < 0.7 ? ' Apply the change subtly.' : amount > 0.8 ? ' Apply the change boldly.' : '';
  return `${String(change).trim().replace(/([^.!?])$/, '$1.')}${how} Keep everything else in the picture exactly the same.`;
}

/** Il pittore (MOSS-Image, distillato a 8 passi): foto, persone, luce e scene. Senza CFG il testo negativo non serve. */
function buildPaintWorkflow({ prompt, size, model, lora, textEncoder, vae, steps = PAINT_STEPS, seed = Math.floor(Math.random() * 2_147_483_647) }) {
  const [width, height] = size.split('x').map(Number);
  return {
    1: { class_type: 'UNETLoader', inputs: { unet_name: model, weight_dtype: 'default' } },
    2: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: lora, strength_model: 1 } },
    3: { class_type: 'CLIPLoader', inputs: { clip_name: textEncoder, type: 'moss_image', device: 'default' } },
    4: { class_type: 'VAELoader', inputs: { vae_name: vae } },
    5: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['3', 0] } },
    6: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['5', 0] } },
    7: { class_type: 'EmptyFlux2LatentImage', inputs: { width, height, batch_size: 1 } },
    8: { class_type: 'KSampler', inputs: { seed, steps, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1, model: ['2', 0], positive: ['5', 0], negative: ['6', 0], latent_image: ['7', 0] } },
    9: { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['4', 0] } },
    10: { class_type: 'SaveImage', inputs: { filename_prefix: 'NexusNXS', images: ['9', 0] } }
  };
}

/** Il grafico (Ming-Image 0.2 Design): scrive giusto, conta giusto e modifica un'immagine senza ridisegnarla. */
function buildDesignWorkflow({ prompt, size, model, textEncoder, vae, source = '', steps = DESIGN_STEPS, seed = Math.floor(Math.random() * 2_147_483_647) }) {
  const [width, height] = source ? [['22', 0], ['22', 1]] : size.split('x').map(Number);
  return {
    1: { class_type: 'UNETLoader', inputs: { unet_name: model, weight_dtype: 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: textEncoder, type: 'qwen_image', device: 'default' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: vae } },
    4: { class_type: 'TextEncodeMingImageEdit', inputs: { clip: ['2', 0], prompt, ...(source ? { vae: ['3', 0], 'images.image_1': ['21', 0] } : {}) } },
    5: { class_type: 'ModelSamplingFlux', inputs: { model: ['1', 0], max_shift: 1.15, base_shift: 0.5, width, height } },
    6: { class_type: 'BasicScheduler', inputs: { model: ['5', 0], scheduler: 'simple', steps, denoise: 1 } },
    7: { class_type: 'SamplerLCM', inputs: { s_noise: 1.02, s_noise_end: 1, noise_clip_std: 0 } },
    8: { class_type: 'BasicGuider', inputs: { model: ['5', 0], conditioning: ['4', 0] } },
    9: { class_type: 'RandomNoise', inputs: { noise_seed: seed } },
    10: { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: 1 } },
    11: { class_type: 'SamplerCustomAdvanced', inputs: { noise: ['9', 0], guider: ['8', 0], sampler: ['7', 0], sigmas: ['6', 0], latent_image: ['10', 0] } },
    12: { class_type: 'VAEDecode', inputs: { samples: ['11', 0], vae: ['3', 0] } },
    13: { class_type: 'SaveImage', inputs: { filename_prefix: 'NexusNXS', images: ['12', 0] } },
    ...(source ? {
      20: { class_type: 'LoadImage', inputs: { image: source } },
      21: { class_type: 'ImageScaleToTotalPixels', inputs: { image: ['20', 0], upscale_method: 'lanczos', megapixels: 1, resolution_steps: 16 } },
      22: { class_type: 'GetImageSize', inputs: { image: ['21', 0] } }
    } : {})
  };
}

function endpointUrl(endpoint, relativePath) {
  const base = new URL(endpoint);
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return new URL(relativePath, base).toString();
}

// #endregion
// #region 02 - Adapter provider

class ImageGenerationService {
  constructor({ endpoint = '', apiKey = '', model = '', protocol = 'openai', textEncoder = '', vae = '', weightDtype = 'default', upscaleModel = '', upscaleVae = '', designModel = '', designTextEncoder = '', designVae = '', paintModel = '', paintLora = '', paintTextEncoder = '', paintVae = '', outputRoot = '', timeoutMs = 90_000, retryWindowMs = 300_000, gpuGraceMs = 60_000, ramIdleMs = 3 * 60_000, warmMinFreeBytes = 6 * 1024 ** 3, freeMemory = () => os.freemem(), fetchImpl = globalThis.fetch, now = () => Date.now(), sleep = null } = {}) {
    this.endpoint = cleanEndpoint(endpoint);
    this.apiKey = String(apiKey || '').trim();
    this.model = String(model || '').trim().slice(0, 160);
    this.protocol = IMAGE_PROTOCOLS.has(String(protocol || '').trim().toLowerCase())
      ? String(protocol).trim().toLowerCase()
      : 'openai';
    // Famiglia del modello ComfyUI: componenti separati (encoder, VAE) solo con nomi file semplici.
    this.textEncoder = COMPONENT_NAME.test(String(textEncoder || '').trim()) ? String(textEncoder).trim() : '';
    this.vae = COMPONENT_NAME.test(String(vae || '').trim()) ? String(vae).trim() : '';
    // Ingrandimento 4K: senza i suoi due file resta quello a 2K del generatore.
    this.upscaler = [upscaleModel, upscaleVae].every((name) => COMPONENT_NAME.test(String(name || '').trim())) ? { model: String(upscaleModel).trim(), vae: String(upscaleVae).trim() } : null;
    // Il grafico: senza i suoi tre file scritte e modifiche restano al generatore.
    this.designer = [designModel, designTextEncoder, designVae].every((name) => COMPONENT_NAME.test(String(name || '').trim())) ? { model: String(designModel).trim(), textEncoder: String(designTextEncoder).trim(), vae: String(designVae).trim() } : null;
    // Il pittore: senza i suoi quattro file le scene restano al generatore.
    this.painter = [paintModel, paintLora, paintTextEncoder, paintVae].every((name) => COMPONENT_NAME.test(String(name || '').trim())) ? { model: String(paintModel).trim(), lora: String(paintLora).trim(), textEncoder: String(paintTextEncoder).trim(), vae: String(paintVae).trim() } : null;
    // fp8: dimezza la VRAM del modello di diffusione, così convive con il modello linguistico nei 16 GB.
    this.weightDtype = WEIGHT_DTYPES.has(String(weightDtype || '').trim()) ? String(weightDtype).trim() : 'default';
    this.outputRoot = String(outputRoot || '').trim() ? path.resolve(String(outputRoot).trim()) : '';
    this.timeoutMs = Math.max(5_000, Math.min(180_000, Number(timeoutMs) || 90_000));
    this.retryWindowMs = Math.max(10_000, Math.min(900_000, Number(retryWindowMs) || 300_000));
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.sleep = sleep || ((milliseconds, signal) => sleepWithSignal(milliseconds, undefined, { signal }));
    this.lastFailureAt = 0;
    this.active = 0;
    this.lastWarmAt = 0;
    this.warming = null;
    // Arbitro GPU (facoltativo): libera la VRAM del modello linguistico prima di disegnare e
    // restituisce quella di ComfyUI subito dopo, così chat e immagini girano entrambe a piena velocità.
    this.releaseChatMemory = null;
    this.restoreChatMemory = null;
    // Finestra immagini: dopo un'immagine la GPU resta a ComfyUI per qualche secondo, così una
    // variante o una modifica partono subito invece di rimbalzare col modello linguistico.
    this.gpuGraceMs = Math.max(0, Math.min(300_000, Number(gpuGraceMs) || 0));
    this.graceTimer = null;
    this.chatReleased = false;
    // Dopo la finestra immagini i pesi restano in RAM (cache dei nodi, fino a ~14 GiB): utili per
    // un'altra immagine a breve, ma sul PC tenevano la RAM sopra l'80% per sempre. Dopo questo tempo senza
    // immagini ComfyUI li libera del tutto; la prossima immagine li ricarica dal disco (qualche secondo in più).
    this.ramIdleMs = Math.max(0, Math.min(3_600_000, Number(ramIdleMs) || 0));
    this.ramTimer = null;
    // Il preriscaldamento lo chiede anche un ospite del sito pubblico: è un'ottimizzazione, quindi si salta se la RAM
    // libera del PC è già poca (caricare ~14 GiB di pesi la porterebbe vicino al 100%).
    this.warmMinFreeBytes = Math.max(0, Number(warmMinFreeBytes) || 0);
    this.freeMemory = freeMemory;
    /** Interruttore del proprietario: acceso = disponibili, anche se ComfyUI dorme in attesa della prima richiesta. */
    this.ownerSwitch = new ImageSwitch();
    this.settleTimer = null;
  }

  get switchedOn() { return this.ownerSwitch.on; }

  /** Scelta da Control: true o false; null = le immagini seguono il motore AI. */
  setSwitch(choice) {
    this.ownerSwitch.choose(choice);
    return this.settleSwitch();
  }

  /** Spento vuol dire spento: ferma ComfyUI adesso oppure, se sta finendo un'immagine, appena ha finito. */
  async settleSwitch() {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    if (this.switchedOn || !this.processControl || this.serviceDown) return true;
    if (await this.stopService()) return true;
    this.settleTimer = setTimeout(() => { this.settleTimer = null; void this.settleSwitch(); }, 3_000);
    this.settleTimer.unref?.();
    return false;
  }

  cancelRamRelease() {
    if (this.ramTimer) clearTimeout(this.ramTimer);
    this.ramTimer = null;
  }

  scheduleRamRelease() {
    this.cancelRamRelease();
    if (!this.ramIdleMs || this.protocol !== 'comfyui') return;
    this.ramTimer = setTimeout(() => { this.ramTimer = null; void this.releaseRam(); }, this.ramIdleMs);
    this.ramTimer.unref?.();
    this.scheduleServiceStop();
  }

  /** Libera anche la RAM di ComfyUI (modelli e cache dei nodi). Mai durante un disegno o con la GPU alle immagini. */
  async releaseRam() {
    if (this.protocol !== 'comfyui' || this.active > 0 || this.warming || this.chatReleased) return false;
    try {
      const response = await this.fetchImpl(endpointUrl(this.endpoint, 'free'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }), signal: AbortSignal.timeout(10_000)
      });
      await response?.body?.cancel?.();
      return true;
    } catch { return false; }
  }

  /**
   * Processo ComfyUI su richiesta (solo sul server): dopo `idleMs` senza immagini si ferma (misurati a riposo ~4 GiB
   * di RAM e 2-3 GiB di memoria GPU condivisa); il preriscaldamento o un'immagine lo riaccendono. La capability
   * resta "available": spento per risparmio non è un guasto. `control` = { start(), stop() } asincroni.
   */
  attachProcessControl(control, { idleMs = 30 * 60_000, startTimeoutMs = 120_000, recheckMs = 15_000 } = {}) {
    if (!control || typeof control.start !== 'function' || typeof control.stop !== 'function' || this.protocol !== 'comfyui') return;
    this.processControl = control;
    this.serviceIdleMs = Math.max(60_000, Math.min(6 * 3_600_000, Number(idleMs) || 0));
    this.serviceStartTimeoutMs = Math.max(10_000, Math.min(300_000, Number(startTimeoutMs) || 0));
    this.serviceDown = false;
    this.serviceStarting = null;
    this.scheduleServiceStop();
    // ComfyUI non parte più con il server: se non risponde è «spento», non un guasto, e nessun timer lo deve fermare.
    void this.serviceReachable().then((up) => {
      if (!up && !this.serviceStarting && this.active === 0 && !this.warming) { this.serviceDown = true; this.cancelServiceStop(); }
      // Rimasto acceso da prima, ma le immagini sono spente: si ferma subito, senza aspettare l'inattività.
      if (up) { void this.settleSwitch(); return; }
      // Mentre il server si avvia una risposta può arrivare tardi: si ricontrolla una volta, per non dimenticare un motore acceso.
      this.recheckTimer = setTimeout(async () => {
        if (!this.serviceDown || !(await this.serviceReachable()) || !this.serviceDown || this.serviceStarting) return;
        this.serviceDown = false;
        if (await this.settleSwitch() && this.serviceDown) return;
        this.scheduleServiceStop();
      }, recheckMs);
      this.recheckTimer.unref?.();
    });
  }

  cancelServiceStop() {
    if (this.serviceTimer) clearTimeout(this.serviceTimer);
    this.serviceTimer = null;
    this.serviceStopAt = 0;
  }

  /** Stato per Control: `on` resta acceso anche mentre ComfyUI dorme (`asleep`); `off` solo se spento dal proprietario. */
  resourceState() {
    if (!this.configured || this.protocol !== 'comfyui') return { configured: false, state: 'off', onDemand: false, stopsAt: 0 };
    const state = this.active > 0 || this.warming ? 'busy' : this.serviceStarting ? 'starting' : this.switchedOn ? 'on' : 'off';
    const asleep = Boolean(this.serviceDown) && (state === 'on' || state === 'off');
    return { configured: true, state, asleep, onDemand: Boolean(this.processControl), stopsAt: state === 'on' && !asleep ? (this.serviceStopAt || 0) : 0 };
  }

  scheduleServiceStop() {
    this.cancelServiceStop();
    if (!this.processControl) return;
    this.serviceStopAt = this.now() + this.serviceIdleMs;
    this.serviceTimer = setTimeout(() => { this.serviceTimer = null; this.serviceStopAt = 0; void this.stopService(); }, this.serviceIdleMs);
    this.serviceTimer.unref?.();
  }

  /** Ferma ComfyUI se nessuno lo sta usando. Restituisce true se lo ha fermato. */
  async stopService() {
    if (!this.processControl || this.serviceDown || this.serviceStarting || this.active > 0 || this.warming || this.chatReleased) return false;
    this.serviceDown = true;
    this.cancelServiceStop();
    this.cancelRamRelease();
    this.serviceStopping = Promise.resolve().then(() => this.processControl.stop()).then(() => true, () => false);
    const stopped = await this.serviceStopping;
    this.serviceStopping = null;
    if (!stopped) this.serviceDown = false;
    return stopped;
  }

  async serviceReachable(signal) {
    try {
      const response = await this.fetchImpl(endpointUrl(this.endpoint, 'system_stats'), { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(2_000)]) : AbortSignal.timeout(2_000) });
      await response?.body?.cancel?.();
      return Boolean(response?.ok);
    } catch { return false; }
  }

  /**
   * Garantisce che ComfyUI sia acceso prima di disegnare. Un solo avvio alla volta, anche con più richieste.
   * Restituisce true se ha dovuto avviarlo (il chiamante concede più tempo alla prima immagine).
   */
  async ensureService(signal) {
    if (!this.processControl) return false;
    // Si sta ancora chiudendo: riaccenderlo adesso troverebbe il processo di prima, che sparisce un attimo dopo.
    if (this.serviceStopping) await this.serviceStopping;
    if (this.serviceStarting) { await this.serviceStarting; return true; }
    if (!this.serviceDown && await this.serviceReachable(signal)) return false;
    // Un'altra richiesta può averlo avviato mentre si controllava.
    if (this.serviceStarting) { await this.serviceStarting; return true; }
    this.serviceStarting = (async () => {
      await this.processControl.start();
      const deadline = this.now() + this.serviceStartTimeoutMs;
      while (!(await this.serviceReachable(signal))) {
        signal?.throwIfAborted?.();
        if (this.now() > deadline) throw Object.assign(new Error('Il generatore di immagini non si è avviato in tempo.'), { code: 'IMAGE_BACKEND_UNAVAILABLE' });
        await this.sleep(1_000, signal);
      }
      this.serviceDown = false;
    })().finally(() => { this.serviceStarting = null; });
    await this.serviceStarting;
    return true;
  }

  /** Accende ComfyUI in anticipo, mentre si prepara la descrizione. Se poi nessuno disegna, si rispegne da solo. */
  wake() {
    if (!this.available || !this.processControl) return;
    void this.ensureService().catch(() => null).finally(() => { if (this.active === 0 && !this.warming) this.scheduleServiceStop(); });
  }

  /** Vero mentre il modello linguistico è fuori dalla VRAM per le immagini: niente riscrittura col LLM. */
  get holdingGpu() { return this.chatReleased; }

  async prepareGpu(signal) {
    if (typeof this.releaseChatMemory !== 'function' || this.protocol !== 'comfyui') return;
    this.cancelGrace();
    if (this.chatReleased) return;
    this.chatReleased = true;
    const timer = new AbortController();
    const timeout = setTimeout(() => timer.abort(), 8_000);
    timeout.unref?.();
    try {
      await Promise.race([
        Promise.resolve(this.releaseChatMemory({ signal })).catch(() => null),
        new Promise((resolve) => timer.signal.addEventListener('abort', resolve, { once: true }))
      ]);
    } finally { clearTimeout(timeout); }
  }

  /** Sposta i pesi di ComfyUI in RAM (restano in cache: la prossima immagine li ricarica in pochi secondi). */
  releaseGpu() {
    if (typeof this.releaseChatMemory !== 'function' || this.protocol !== 'comfyui' || this.active > 0 || this.warming) return;
    this.cancelGrace();
    if (!this.chatReleased || !this.gpuGraceMs) { void this.yieldGpu(); return; }
    this.graceTimer = setTimeout(() => { this.graceTimer = null; void this.yieldGpu(); }, this.gpuGraceMs);
    this.graceTimer.unref?.();
  }

  cancelGrace() {
    if (this.graceTimer) clearTimeout(this.graceTimer);
    this.graceTimer = null;
  }

  /**
   * Restituisce la GPU alla chat: ComfyUI si chiude, poi il modello linguistico torna in VRAM.
   * Chiamata alla fine della finestra immagini o appena arriva una richiesta di chat. Mai durante un disegno.
   */
  async yieldGpu({ restore = true } = {}) {
    if (typeof this.releaseChatMemory !== 'function' || this.protocol !== 'comfyui' || this.active > 0 || this.warming) return;
    this.cancelGrace();
    const wasReleased = this.chatReleased;
    this.chatReleased = false;
    // Anche senza modelli il processo trattiene circa 2,5 GB di memoria video, e la chat finirebbe in parte nella RAM
    // (49 parole al secondo invece di 75): si chiude, e la memoria è libera subito. La prossima immagine lo riaccende.
    if (!(wasReleased && await this.stopService())) try {
      const response = await this.fetchImpl(endpointUrl(this.endpoint, 'free'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unload_models: true }), signal: AbortSignal.timeout(5_000)
      });
      await response?.body?.cancel?.();
      this.scheduleRamRelease();
    } catch { /* ComfyUI irraggiungibile: la chat riparte comunque. */ }
    // Il modello linguistico torna in VRAM in sottofondo: la chat resta pronta. Se a chiedere la GPU è
    // una risposta, sarà lei a caricarlo: un secondo caricamento in parallelo la rallenterebbe.
    if (restore && (wasReleased || !this.gpuGraceMs)) Promise.resolve().then(() => this.active === 0 && !this.warming ? this.restoreChatMemory?.() : null).catch(() => null);
  }

  /** Modifica e ingrandimento richiedono un workflow a componenti separati (FLUX.2 klein) su ComfyUI locale. */
  get editable() {
    return this.available && this.protocol === 'comfyui';
  }

  /**
   * Preriscaldamento: un passo a 512² carica pesi ed encoder in VRAM mentre l'utente scrive.
   * Mai durante una generazione, al massimo uno ogni 30 s; gli errori non contano come guasti.
   */
  warm() {
    if (!this.available || this.protocol !== 'comfyui' || this.active > 0 || this.warming || this.now() - this.lastWarmAt < 30_000) return false;
    let free = Infinity;
    try { free = Number(this.freeMemory()); } catch { free = Infinity; }
    if (Number.isFinite(free) && free < this.warmMinFreeBytes) return false;
    this.lastWarmAt = this.now();
    this.cancelRamRelease();
    this.cancelServiceStop?.();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();
    // Il preriscaldamento è anche il segnale che l'utente sta per disegnare: riaccende ComfyUI se era spento.
    // Con la chat in memoria video i pesi finirebbero nella RAM condivisa e la prima immagine rallenterebbe: basta il processo.
    const chatHoldsGpu = typeof this.releaseChatMemory === 'function' && !this.chatReleased;
    this.warming = this.ensureService(controller.signal)
      .then(() => (chatHoldsGpu ? null : this.generateWithComfyUi({ prompt: 'warm-up', size: '512x512', steps: 1, signal: controller.signal })))
      .catch(() => null)
      .finally(() => { clearTimeout(timer); this.warming = null; if (chatHoldsGpu) this.scheduleServiceStop(); else this.releaseGpu(); });
    return true;
  }

  static fromEnvironment(env = process.env) {
    return new ImageGenerationService({
      endpoint: env.NEXUS_IMAGE_API_URL || '',
      apiKey: env.NEXUS_IMAGE_API_KEY || '',
      model: env.NEXUS_IMAGE_MODEL || '',
      protocol: env.NEXUS_IMAGE_API_MODE || 'openai',
      textEncoder: env.NEXUS_IMAGE_TEXT_ENCODER || '',
      vae: env.NEXUS_IMAGE_VAE || '',
      weightDtype: env.NEXUS_IMAGE_WEIGHT_DTYPE || 'default',
      upscaleModel: env.NEXUS_IMAGE_UPSCALE_MODEL || '',
      upscaleVae: env.NEXUS_IMAGE_UPSCALE_VAE || '',
      designModel: env.NEXUS_IMAGE_DESIGN_MODEL || '',
      designTextEncoder: env.NEXUS_IMAGE_DESIGN_TEXT_ENCODER || '',
      designVae: env.NEXUS_IMAGE_DESIGN_VAE || '',
      paintModel: env.NEXUS_IMAGE_PAINT_MODEL || '',
      paintLora: env.NEXUS_IMAGE_PAINT_LORA || '',
      paintTextEncoder: env.NEXUS_IMAGE_PAINT_TEXT_ENCODER || '',
      paintVae: env.NEXUS_IMAGE_PAINT_VAE || '',
      outputRoot: env.NEXUS_IMAGE_OUTPUT_ROOT || '',
      timeoutMs: env.NEXUS_IMAGE_TIMEOUT_MS
    });
  }

  /** Utilizzabili adesso: configurate e non spente dal proprietario. */
  get available() { return this.configured && this.switchedOn; }

  get configured() {
    const localEndpoint = endpointIsLoopback(this.endpoint);
    return Boolean(this.endpoint && this.model && typeof this.fetchImpl === 'function'
      && (this.protocol === 'comfyui' ? localEndpoint && this.textEncoder && this.vae : (this.apiKey || localEndpoint)));
  }

  capabilities() {
    return { available: this.available, protocol: this.protocol, sizes: [...ALLOWED_SIZES] };
  }

  capabilityState() {
    if (!this.available) return { state: 'unavailable', mode: 'off' };
    if (this.lastFailureAt && this.now() - this.lastFailureAt < this.retryWindowMs) {
      return { state: 'degraded', mode: 'retrying' };
    }
    // "edit": oltre a creare, sa modificare e ingrandire un'immagine esistente.
    return { state: 'available', mode: this.editable ? 'edit' : 'server-side' };
  }

  /** @param change la modifica chiesta, con le parole di chi l'ha scritta; `prompt` descrive tutta la scena dopo. */
  async generate({ prompt, change = '', size = '1024x1024', signal, mode = 'generate', source = null, mask = null, strength = 0 } = {}) {
    if (!this.configured) throw Object.assign(new Error('Generazione immagini non configurata.'), { code: 'IMAGE_BACKEND_UNAVAILABLE' });
    if (!this.switchedOn) throw Object.assign(new Error('Le immagini sono spente in questo momento.'), { code: 'IMAGE_BACKEND_UNAVAILABLE' });
    const normalizedPrompt = String(prompt || '').trim() || (mode === 'upscale' ? 'high resolution, sharp details, clean textures' : '');
    if (!normalizedPrompt || normalizedPrompt.length > 2_000) throw Object.assign(new Error('Prompt immagine non valido.'), { code: 'IMAGE_PROMPT_INVALID' });
    if (!ALLOWED_SIZES.has(size)) throw Object.assign(new Error('Formato immagine non supportato.'), { code: 'IMAGE_SIZE_INVALID' });
    if (!IMAGE_MODES.has(mode)) throw Object.assign(new Error('Operazione immagine non supportata.'), { code: 'IMAGE_MODE_INVALID' });
    if (mode !== 'generate') {
      if (!this.editable) throw Object.assign(new Error('Modifica immagini non disponibile.'), { code: 'IMAGE_EDIT_UNAVAILABLE' });
      if (!Buffer.isBuffer(source) || !source.length || source.length > MAX_SOURCE_BYTES || !detectImageMime(source)) {
        throw Object.assign(new Error('Immagine di partenza non valida.'), { code: 'IMAGE_SOURCE_INVALID' });
      }
    }
    if (mask !== null && (mode !== 'edit' || !Buffer.isBuffer(mask) || !mask.length || mask.length > MAX_SOURCE_BYTES || detectImageMime(mask) !== 'image/png')) {
      throw Object.assign(new Error('Maschera della zona non valida.'), { code: 'IMAGE_SOURCE_INVALID' });
    }
    this.active += 1;
    this.cancelRamRelease();
    this.cancelServiceStop?.();
    const controller = new AbortController();
    let timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    timeout.unref?.();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener?.('abort', abort, { once: true });
    if (signal?.aborted) abort();
    try {
      controller.signal.throwIfAborted();
      // ComfyUI spento per risparmio: lo riaccende e concede di nuovo il tempo pieno alla prima immagine.
      if (this.protocol === 'comfyui' && await this.ensureService(controller.signal)) {
        clearTimeout(timeout);
        timeout = setTimeout(() => controller.abort(), this.timeoutMs);
        timeout.unref?.();
      }
      if (this.protocol === 'comfyui') await this.prepareGpu(controller.signal);
      controller.signal.throwIfAborted();
      const result = this.protocol === 'comfyui'
        ? await this.generateWithComfyUi({ prompt: normalizedPrompt, size, signal: controller.signal, mode, source, mask, strength, change: String(change || '').trim().slice(0, 2_000) })
        : await this.generateWithOpenAi({ prompt: normalizedPrompt, size, signal: controller.signal });
      controller.signal.throwIfAborted();
      this.lastFailureAt = 0;
      return result;
    } catch (error) {
      if (error?.name !== 'AbortError' && !signal?.aborted) this.lastFailureAt = this.now();
      if (signal?.aborted) throw Object.assign(new Error('Generazione immagine annullata.'), { name: 'AbortError', code: 'IMAGE_CANCELLED' });
      if (controller.signal.aborted || error?.name === 'AbortError') throw Object.assign(new Error('Generazione immagine scaduta.'), { code: 'IMAGE_TIMEOUT' });
      throw error;
    } finally {
      this.active -= 1;
      clearTimeout(timeout);
      signal?.removeEventListener?.('abort', abort);
      this.releaseGpu();
    }
  }

  /** Carica l'immagine di partenza nell'input di ComfyUI con un nome casuale; restituisce il nome assegnato. */
  async uploadSource(source, signal) {
    const mime = detectImageMime(source);
    const extension = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[mime];
    const form = new FormData();
    form.append('image', new Blob([source], { type: mime }), `nexusnxs-source-${Date.now()}-${Math.random().toString(16).slice(2)}.${extension}`);
    form.append('type', 'input');
    form.append('overwrite', 'true');
    const response = await this.fetchImpl(endpointUrl(this.endpoint, 'upload/image'), { method: 'POST', body: form, signal });
    const payload = await this.providerJson(response, MAX_METADATA_BYTES, signal);
    const name = String(payload?.name || '');
    if (!name || path.basename(name) !== name || payload?.subfolder) throw Object.assign(new Error('ComfyUI non ha accettato l’immagine di partenza.'), { code: 'IMAGE_PROVIDER_ERROR' });
    return name;
  }

  cleanupComfyInput(name) {
    if (!this.outputRoot || !name || path.basename(name) !== name) return;
    const inputRoot = path.join(path.dirname(this.outputRoot), 'input');
    const target = path.resolve(inputRoot, name);
    if (!target.startsWith(`${inputRoot}${path.sep}`)) return;
    try { fs.rmSync(target, { force: true }); } catch {}
  }

  async providerJson(response, limit, signal) {
    if (!response.ok) {
      void response.body?.cancel?.().catch(() => {});
      throw Object.assign(new Error('Il provider immagini non ha completato la richiesta.'), { code: 'IMAGE_PROVIDER_ERROR' });
    }
    try {
      return JSON.parse(await boundedResponseText(response, limit, 'Risposta immagini', signal));
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw error;
      throw Object.assign(new Error('Risposta immagine non valida.'), { code: 'IMAGE_RESPONSE_INVALID' });
    }
  }

  async generateWithOpenAi({ prompt, size, signal }) {
    const response = await this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {})
      },
      body: JSON.stringify({ model: this.model, prompt, size, n: 1, response_format: 'b64_json' }),
      signal
    });
    const payload = await this.providerJson(response, MAX_IMAGE_JSON_BYTES, signal);
    const encoded = String(payload?.data?.[0]?.b64_json || '');
    if (!encoded || encoded.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 8) throw Object.assign(new Error('Risposta immagine non valida.'), { code: 'IMAGE_RESPONSE_INVALID' });
    return this.validateImage(Buffer.from(encoded, 'base64'));
  }

  async generateWithComfyUi({ prompt, change = '', size, signal, mode = 'generate', source = null, mask = null, strength = 0, steps = null }) {
    const uploaded = mode !== 'generate' && source ? await this.uploadSource(source, signal) : '';
    let maskName = '';
    try {
      maskName = mode === 'edit' && uploaded && mask ? await this.uploadSource(mask, signal) : '';
      return await this.runComfyWorkflow({ prompt, change, size, signal, mode, source: uploaded, mask: maskName, strength, steps });
    } finally {
      if (uploaded) this.cleanupComfyInput(uploaded);
      if (maskName) this.cleanupComfyInput(maskName);
    }
  }

  /** RAM libera sufficiente per un modello grande; se non si riesce a leggerla, si prova. */
  hasRoom(bytes) {
    try { return !(Number(this.freeMemory()) < bytes); } catch { return true; }
  }

  /** Chi scrive, conta o modifica è il grafico. Una zona disegnata a mano resta al generatore, che lavora solo lì dentro. */
  designs({ prompt, change, mode, mask }) {
    if (!this.designer || mode === 'upscale' || mask) return false;
    if (mode === 'edit' ? !change : !needsPrecision(prompt)) return false;
    return this.hasRoom(DESIGN_FREE_BYTES);
  }

  async runComfyWorkflow({ prompt, change = '', size, signal, mode, source, mask = '', strength, steps }) {
    const clientId = `nexusnxs-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const submit = (workflow) => this.fetchImpl(endpointUrl(this.endpoint, 'prompt'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, prompt: workflow }),
      signal
    });
    const standard = () => buildComfyWorkflow({ prompt, size, model: this.model, textEncoder: this.textEncoder, vae: this.vae, weightDtype: this.weightDtype, mode, source, mask, strength, steps });
    const special = mode === 'upscale' && this.upscaler ? buildUpscaleWorkflow({ source, ...this.upscaler })
      : this.designs({ prompt, change, mode, mask }) ? buildDesignWorkflow({ prompt: mode === 'edit' ? designChange(change, strength) : prompt, size, source, ...this.designer })
        : mode === 'generate' && this.painter && this.hasRoom(PAINT_FREE_BYTES) ? buildPaintWorkflow({ prompt, size, steps: steps || PAINT_STEPS, ...this.painter }) : null;
    let queued = await submit(special || standard());
    // Quel modello non è installato: ComfyUI rifiuta subito, e l'immagine riesce lo stesso col generatore.
    if (special && queued.status === 400) {
      void queued.body?.cancel?.().catch(() => {});
      queued = await submit(standard());
    }
    const queuedPayload = await this.providerJson(queued, MAX_METADATA_BYTES, signal);
    if (!queued.ok || !queuedPayload.prompt_id) {
      throw Object.assign(new Error('ComfyUI non ha accettato il workflow.'), { code: 'IMAGE_PROVIDER_ERROR' });
    }
    const promptId = String(queuedPayload.prompt_id);
    let descriptor = null;
    while (!descriptor) {
      await this.sleep(250, signal);
      signal?.throwIfAborted();
      const history = await this.fetchImpl(endpointUrl(this.endpoint, `history/${encodeURIComponent(promptId)}`), { signal });
      const historyPayload = await this.providerJson(history, MAX_METADATA_BYTES, signal);
      if (!history.ok) throw Object.assign(new Error('ComfyUI non ha restituito lo stato del workflow.'), { code: 'IMAGE_PROVIDER_ERROR' });
      const entry = historyPayload?.[promptId];
      const images = entry?.outputs && Object.values(entry.outputs).flatMap((output) => Array.isArray(output?.images) ? output.images : []);
      descriptor = images?.[0] || null;
      if (!descriptor && (entry?.status?.completed || entry?.status?.status_str === 'error')) {
        throw Object.assign(new Error('ComfyUI ha concluso senza produrre un’immagine.'), { code: 'IMAGE_PROVIDER_ERROR' });
      }
    }
    const imageUrl = new URL(endpointUrl(this.endpoint, 'view'));
    imageUrl.searchParams.set('filename', String(descriptor.filename || ''));
    imageUrl.searchParams.set('subfolder', String(descriptor.subfolder || ''));
    imageUrl.searchParams.set('type', String(descriptor.type || 'output'));
    try {
      const response = await this.fetchImpl(imageUrl.toString(), { signal });
      if (!response.ok) {
        void response.body?.cancel?.().catch(() => {});
        throw Object.assign(new Error('ComfyUI non ha restituito il file generato.'), { code: 'IMAGE_PROVIDER_ERROR' });
      }
      let image;
      try { image = await boundedResponseBytes(response, mode === 'upscale' ? MAX_UPSCALED_BYTES : MAX_IMAGE_BYTES, 'Immagine', signal); }
      catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') throw error;
        throw Object.assign(new Error('Risposta immagine non valida.'), { code: 'IMAGE_RESPONSE_INVALID' });
      }
      return this.validateImage(image, mode !== 'generate', mode === 'upscale' ? MAX_UPSCALED_BYTES : MAX_IMAGE_BYTES);
    } finally {
      this.cleanupComfyOutput(descriptor);
    }
  }

  cleanupComfyOutput(descriptor) {
    if (!this.outputRoot || String(descriptor?.type || '') !== 'output') return;
    const filename = String(descriptor?.filename || '');
    const subfolder = String(descriptor?.subfolder || '');
    if (!filename || path.basename(filename) !== filename || path.isAbsolute(subfolder)) return;
    const target = path.resolve(this.outputRoot, subfolder, filename);
    const prefix = `${this.outputRoot}${path.sep}`;
    if (!target.startsWith(prefix)) return;
    try { fs.rmSync(target, { force: true }); } catch {}
  }

  validateImage(raw, composite = false, limit = MAX_IMAGE_BYTES) {
    const mimeType = detectImageMime(raw);
    if (!raw.length || raw.length > limit || !mimeType) {
      throw Object.assign(new Error('Formato immagine restituito non valido.'), { code: 'IMAGE_RESPONSE_INVALID' });
    }
    return { image: markSynthetic(stripPngMetadata(raw), { composite }), mimeType };
  }
}

// #endregion

module.exports = { ImageGenerationService, buildComfyWorkflow, buildDesignWorkflow, buildPaintWorkflow, buildUpscaleWorkflow, cleanEndpoint, detectImageMime, needsPrecision, markSynthetic, stripPngMetadata };
