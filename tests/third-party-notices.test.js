/**
 * @module tests/third-party-notices
 * Open-source compliance: project license, notices and the dependency license allow list.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const load = () => import(pathToFileURL(path.join(ROOT, 'scripts', 'generate-third-party-notices.mjs')).href);

test('il progetto è distribuito sotto AGPL-3.0 con testo integrale e avviso', () => {
  const license = read('LICENSE');
  assert.match(license, /^\s+GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/);
  assert.match(license, /13\. Remote Network Interaction; Use with the GNU General Public License\./);
  assert.equal(JSON.parse(read('package.json')).license, 'AGPL-3.0-only');
  const notice = read('NOTICE');
  assert.match(notice, /AGPL-3\.0-only/);
  assert.match(notice, /THIRD_PARTY_NOTICES\.md/);
  for (const file of ['CODE_OF_CONDUCT.md', 'CONTRIBUTING.md', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} mancante`);
  }
});

test('l’installer include licenza, avviso e licenze di terze parti', () => {
  const files = JSON.parse(read('package.json')).build.files;
  for (const file of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) assert.ok(files.includes(file), file);
});

test('la lista di licenze ammesse accetta le compatibili e rifiuta le altre', async () => {
  const { isAllowedLicense, normalizeLicense } = await load();
  assert.equal(isAllowedLicense('MIT'), true);
  assert.equal(isAllowedLicense('Apache-2.0 OR GPL-2.0'), true);
  assert.equal(isAllowedLicense('MIT AND CC-BY-4.0'), true);
  assert.equal(isAllowedLicense('UNKNOWN'), false);
  assert.equal(isAllowedLicense('SSPL-1.0'), false);
  assert.equal(isAllowedLicense('MIT AND SSPL-1.0'), false);
  assert.equal(normalizeLicense({ license: '(MIT OR Apache-2.0)' }), 'MIT OR Apache-2.0');
  assert.equal(normalizeLicense({ licenses: [{ type: 'MIT' }, { type: 'BSD-3-Clause' }] }), 'MIT OR BSD-3-Clause');
  assert.equal(normalizeLicense({}), 'UNKNOWN');
});

test('gli avvisi elencano modelli, servizi esterni e il rollback non commerciale', () => {
  const notices = read('THIRD_PARTY_NOTICES.md');
  for (const name of ['Material Symbols', 'Geist', 'Ollama', 'ComfyUI', 'SearXNG', 'Qwen3', 'FLUX.2 [klein]', 'eSpeak NG', 'react', 'electron']) {
    assert.ok(notices.includes(name), name);
  }
  assert.doesNotMatch(notices, /Non-Commercial/i, 'nessun componente vietato all\'uso commerciale');
});
