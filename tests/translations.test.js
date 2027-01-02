const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '../web');
const folder = path.join(root, 'i18n/lang');
const load = (name) => JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));
const holes = (text) => (text.match(/\{\d+\}/g) || []).sort().join();
const english = load('en.json');

test('lingue: ogni testo dell’interfaccia ha il suo inglese', async () => {
  const { findTexts } = await import('../web/i18n/extract.mjs');
  const sources = fs.readdirSync(path.join(root, 'src'), { recursive: true }).filter(name => /\.tsx$/.test(name));
  const missing = [];
  for (const name of sources) for (const text of findTexts(fs.readFileSync(path.join(root, 'src', name), 'utf8'), name)) {
    if ((text.where === 'jsx' || text.where[0] === '@') && /\p{L}{2}/u.test(text.text.replace(/\{\d+\}/g, '')) && !/^(NexusNXS( AI)?|Nexo|Esc|Ctrl\+.)$/.test(text.text.trim()) && !(text.text in english.ui)) missing.push(`${name}: ${text.text}`);
  }
  assert.deepEqual(missing, []);
});

test('lingue: nessuna traduzione inventa o perde un valore', () => {
  const files = fs.readdirSync(folder).filter(name => name.endsWith('.json'));
  const wrong = [];
  for (const [part, texts] of Object.entries(english)) for (const [source, value] of Object.entries(texts)) if (holes(source) !== holes(value)) wrong.push(`en/${part}: ${source}`);
  for (const name of files.filter(file => file !== 'en.json')) {
    const dictionary = load(name);
    for (const part of ['ui', 'server']) for (const [source, value] of Object.entries(dictionary[part] || {})) {
      if (!(source in english[part]) || typeof value !== 'string' || !value.trim() || holes(source) !== holes(value)) wrong.push(`${name}/${part}: ${source}`);
    }
  }
  assert.deepEqual(wrong, []);
});
