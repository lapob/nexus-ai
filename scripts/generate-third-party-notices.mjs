/**
 * @module scripts/generate-third-party-notices
 * Builds THIRD_PARTY_NOTICES.md from the dependencies NexusNXS actually ships:
 * the runtime dependency closure, the packages bundled into the web app, and
 * the vendored assets and services that are not npm packages.
 *
 *   node scripts/generate-third-party-notices.mjs          write the file
 *   node scripts/generate-third-party-notices.mjs --check  fail when stale or
 *                                                          when a license is not allowed
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = join(ROOT, 'THIRD_PARTY_NOTICES.md');

/** Dev dependencies that end up inside the built web app or desktop shell. */
export const BUNDLED_DEV_PACKAGES = Object.freeze([
  'react',
  'react-dom',
  'framer-motion',
  '@fontsource-variable/geist',
  '@fontsource-variable/geist-mono',
  'lucide-react',
  'electron'
]);

/** Licenses compatible with redistribution inside an Apache-2.0 / MIT style project. */
export const ALLOWED_LICENSES = Object.freeze(new Set([
  'MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD',
  'OFL-1.1', 'BlueOak-1.0.0', 'CC0-1.0', 'Unlicense', 'Python-2.0', 'CC-BY-4.0'
]));

/** Components that are not npm packages. Kept here so the notice has one source. */
export const NON_NPM_COMPONENTS = Object.freeze([
  {
    name: 'Geist (variable font)', license: 'OFL-1.1', scope: 'Typeface of the web app, the desktop app, its Windows installer and the Android Control app',
    source: 'https://github.com/vercel/geist-font'
  },
  {
    name: 'AndroidX Activity, Core, ProfileInstaller', license: 'Apache-2.0', scope: 'Android Control app libraries',
    source: 'https://developer.android.com/jetpack/androidx'
  },
  {
    name: 'whisper.cpp', license: 'MIT', scope: 'Speech-to-text binaries bundled with the Windows installer',
    source: 'https://github.com/ggml-org/whisper.cpp'
  },
  {
    name: 'sherpa-onnx (with ONNX Runtime)', license: 'Apache-2.0 / MIT', scope: 'Speech recognition runtime, downloaded and verified by the setup scripts for the owner\'s PC',
    source: 'https://github.com/k2-fsa/sherpa-onnx'
  },
  {
    name: 'CPython', license: 'PSF-2.0', scope: 'Embedded Python runtime bundled with the Windows installer for the voice worker',
    source: 'https://github.com/python/cpython'
  },
  {
    name: 'kokoro-onnx, ONNX Runtime, NumPy and their Python dependencies', license: 'MIT / Apache-2.0 / BSD (per package)',
    scope: 'Voice worker packages bundled with the Windows installer; each package keeps its license file in its dist-info folder',
    source: 'https://github.com/thewh1teagle/kokoro-onnx'
  },
  {
    name: 'phonemizer-fork and eSpeak NG (via espeakng-loader)', license: 'GPL-3.0-or-later',
    scope: 'Phonemizer used by the voice worker, bundled unmodified with the Windows installer',
    source: 'https://github.com/espeak-ng/espeak-ng'
  },
  {
    name: 'audio.cpp (speech server for Qwen3-TTS, with ggml)', license: 'Apache-2.0',
    scope: 'Voice server run as a separate local process; not in the repository or installer',
    source: 'https://github.com/0xShug0/audio.cpp'
  },
  {
    name: 'zonos3-server (ggml port of ZONOS3, with ggml, cpp-httplib and Rust text normalisation)', license: 'MIT / Apache-2.0 (per component)',
    scope: 'Voice server built from upstream source with config/patches/zonos3-windows.patch and run as a separate local process; not in the repository or installer',
    source: 'https://github.com/Zyphra/ZONOS3-Mini'
  },
  {
    name: 'Ollama', license: 'MIT', scope: 'Local model runtime, downloaded and verified by the setup scripts, run as a separate process',
    source: 'https://github.com/ollama/ollama'
  },
  {
    name: 'ComfyUI', license: 'GPL-3.0', scope: 'Optional image service, fetched from upstream at a pinned revision and run as a separate process; not bundled or modified',
    source: 'https://github.com/Comfy-Org/ComfyUI'
  },
  {
    name: 'SearXNG', license: 'AGPL-3.0', scope: 'Optional web search service fetched from upstream at a pinned revision and run as a separate process; not bundled or modified',
    source: 'https://github.com/searxng/searxng'
  }
]);

/** AI model weights. They are never stored in the repository. */
export const MODEL_COMPONENTS = Object.freeze([
  { name: 'Qwen4 35B-A3B by the Qwen team, Alibaba Cloud (deep reasoning model, GGUF by ISTA-DASLab and Unsloth, added by hand)', license: 'Apache-2.0', source: 'https://huggingface.co/ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF' },
  { name: 'Gemma 4 26B-A4B QAT (main chat model, served by Ollama)', license: 'Apache-2.0', source: 'https://huggingface.co/google' },
  { name: 'Qwen3 (embedding and vision models, served by Ollama)', license: 'Apache-2.0', source: 'https://huggingface.co/Qwen' },
  { name: 'FLUX.2 [klein] 4B (image model, fp8) and FLUX.2 VAE', license: 'Apache-2.0', source: 'https://huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8' },
  { name: 'MOSS-Image by OpenMOSS (main image model, ComfyUI packaging)', license: 'Apache-2.0', source: 'https://huggingface.co/Comfy-Org/MOSS-Image' },
  { name: 'MOSS-Image SFT 8-step distillation adapter by lodestones', license: 'Apache-2.0', source: 'https://huggingface.co/lodestones/MOSS-Image-SFT-8-steps-dmd' },
  { name: 'Qwen3.5 9B text encoder for MOSS-Image (ComfyUI packaging)', license: 'Apache-2.0', source: 'https://huggingface.co/Comfy-Org/MOSS-Image' },
  { name: 'Ming-Image Design by inclusionAI, with its Ling mini 2.0 text encoder and VAE (lettering and image editing model, ComfyUI packaging)', license: 'MIT', source: 'https://huggingface.co/Comfy-Org/Ming-Image' },
  { name: 'SeedVR2 3B by ByteDance Seed (4K image upscaling model and VAE, fp8, ComfyUI packaging)', license: 'Apache-2.0', source: 'https://huggingface.co/ByteDance-Seed/SeedVR2-3B' },
  { name: 'Qwen3 4B text encoder for FLUX.2 [klein] (fp8, ComfyUI packaging)', license: 'Apache-2.0', source: 'https://huggingface.co/Comfy-Org/z_image_turbo' },
  { name: 'Qwen3-TTS 1.7B CustomVoice by the Qwen team, Alibaba Cloud (main voice model, GGUF q8_0)', license: 'Apache-2.0', source: 'https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice' },
  { name: 'ZONOS3-Mini by Zyphra (voice for the other languages and fallback, GGUF, with the Italian default voices)', license: 'Apache-2.0', source: 'https://huggingface.co/Zyphra/ZONOS3-Mini' },
  { name: 'Kokoro-82M (fallback voice model, ONNX export bundled with the Windows installer)', license: 'Apache-2.0', source: 'https://huggingface.co/hexgrad/Kokoro-82M' },
  { name: 'Cohere Transcribe 2 Nano by Cohere Labs (main speech recognition model, int8 ONNX conversion by the sherpa-onnx project)', license: 'Apache-2.0', source: 'https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano' },
  { name: 'Parakeet TDT 0.6B v3 by NVIDIA (fallback speech recognition model, int8 ONNX conversion by the sherpa-onnx project)', license: 'CC-BY-4.0', source: 'https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3' },
  { name: 'Whisper (speech recognition weights in ggml format)', license: 'MIT', source: 'https://github.com/openai/whisper' }
]);

/** Normalizes the many shapes of the `license` field into one SPDX-ish string. */
export function normalizeLicense(pkg) {
  const raw = pkg.license ?? pkg.licenses;
  if (!raw) return 'UNKNOWN';
  if (typeof raw === 'string') return raw.replace(/^\((.*)\)$/, '$1').trim();
  if (Array.isArray(raw)) return raw.map((entry) => entry.type ?? entry).join(' OR ');
  return raw.type ?? 'UNKNOWN';
}

/** True when every alternative of an `A OR B` expression, or at least one, is allowed. */
export function isAllowedLicense(expression) {
  const options = expression.split(/\s+OR\s+/i).map((part) => part.trim());
  return options.some((option) => option.split(/\s+AND\s+/i).every((term) => ALLOWED_LICENSES.has(term.trim())));
}

function findPackageDir(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    const parent = dirname(dir);
    if (parent === dir || relative(ROOT, parent).startsWith('..')) return null;
    dir = parent;
  }
}

function readLicenseText(dir) {
  const file = readdirSync(dir).find((entry) => /^(licen[cs]e|copying)(\.|$)/i.test(entry));
  // Fine riga uniformi: il controllo --check confronta testo normalizzato, indipendente dal sistema.
  return file ? readFileSync(join(dir, file), 'utf8').replace(/\r\n?/g, '\n').trim() : '';
}

/** Walks the dependency closure starting at the given package names. */
export function collectPackages(rootNames) {
  const seen = new Map();
  const queue = rootNames.map((name) => ({ name, from: ROOT }));
  while (queue.length) {
    const { name, from } = queue.shift();
    const dir = findPackageDir(name, from);
    if (!dir) continue;
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    const key = `${pkg.name}@${pkg.version}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      name: pkg.name,
      version: pkg.version,
      license: normalizeLicense(pkg),
      repository: typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '',
      text: readLicenseText(dir)
    });
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      queue.push({ name: dep, from: dir });
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

function cleanRepository(url) {
  const cleaned = url.replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://').replace(/^github:/, 'https://github.com/');
  return /^[\w.-]+\/[\w.-]+$/.test(cleaned) ? `https://github.com/${cleaned}` : cleaned;
}

export function renderNotices(packages) {
  const lines = [
    '# Third-party notices',
    '',
    'NexusNXS is released under the license in [LICENSE](LICENSE). It includes or works with the third-party',
    'components listed here, each under its own license. This file is generated by',
    '`node scripts/generate-third-party-notices.mjs`; do not edit it by hand.',
    '',
    '## Services, assets and libraries outside npm',
    '',
    '| Component | License | How NexusNXS uses it |',
    '| --- | --- | --- |',
    ...NON_NPM_COMPONENTS.map((c) => `| [${c.name}](${c.source}) | ${c.license} | ${c.scope} |`),
    '',
    'ComfyUI and SearXNG are separate programs that talk to NexusNXS over local HTTP; NexusNXS does not',
    'redistribute them. The GPL components bundled with the installer are shipped unmodified and are compatible',
    'with the AGPL-3.0 license of NexusNXS; their complete source is available from the upstream links.',
    '',
    '## AI models',
    '',
    'Model weights are downloaded by the user from their publishers and are never stored in this repository.',
    '',
    '| Model | License | Notes |',
    '| --- | --- | --- |',
    ...MODEL_COMPONENTS.map((m) => `| [${m.name}](${m.source}) | ${m.license} | ${m.note ?? ''} |`),
    '',
    '## npm packages shipped with the desktop app and the web app',
    '',
    `${packages.length} packages.`,
    '',
    '| Package | Version | License |',
    '| --- | --- | --- |',
    ...packages.map((p) => `| ${p.repository ? `[${p.name}](${cleanRepository(p.repository)})` : p.name} | ${p.version} | ${p.license} |`),
    '',
    '## License texts',
    ''
  ];
  const byText = new Map();
  for (const p of packages) {
    if (!p.text) continue;
    const list = byText.get(p.text) ?? [];
    list.push(`${p.name}@${p.version}`);
    byText.set(p.text, list);
  }
  for (const [text, names] of byText) {
    lines.push(`### ${names.join(', ')}`, '', '```text', text.replace(/```/g, "'''"), '```', '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export function rootPackageNames() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  return [...Object.keys(pkg.dependencies ?? {}), ...BUNDLED_DEV_PACKAGES];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const packages = collectPackages(rootPackageNames());
  const rejected = packages.filter((p) => !isAllowedLicense(p.license));
  if (rejected.length) {
    console.error('Licenses not on the allow list:');
    for (const p of rejected) console.error(`  ${p.name}@${p.version}: ${p.license}`);
    process.exitCode = 1;
  }
  const output = renderNotices(packages);
  if (process.argv.includes('--check')) {
    const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, 'utf8').replace(/\r\n/g, '\n') : '';
    if (current !== output) {
      console.error('THIRD_PARTY_NOTICES.md is out of date: run node scripts/generate-third-party-notices.mjs');
      process.exitCode = 1;
    } else if (!rejected.length) {
      console.log(`Third-party notices up to date (${packages.length} packages).`);
    }
  } else {
    writeFileSync(OUTPUT, output);
    console.log(`Wrote THIRD_PARTY_NOTICES.md (${packages.length} packages, ${rejected.length} not allowed).`);
  }
}
