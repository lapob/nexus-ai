/**
 * @module tests/corner-card
 * @description L'ombra delle schede trasparenti sta tutta nella loro finestra: tagliata dal bordo lascerebbe un alone rettangolare.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const folder = path.join(__dirname, '..', 'src', 'infrastructure', 'electron');
const read = (name) => fs.readFileSync(path.join(folder, name), 'utf8');

test('ombra delle schede: entra per intero nello spazio trasparente attorno', () => {
  const source = read('corner-card.js');
  const pad = Number(source.match(/CARD_PAD = (\d+)/)[1]);
  const [, y, blur, spread] = source.match(/CARD_SHADOW = '0 (\d+)px (\d+)px (-?\d+)px/).map(Number);
  assert.ok(y + blur + spread <= pad, `l'ombra arriva a ${y + blur + spread} punti, lo spazio è ${pad}`);
});

test('schede e barra rapida: una sola ombra, quella misurata, e nessuna sfocatura di sfondo', () => {
  for (const name of ['admission-notice.js', 'power-notice.js', 'quick-bar.js', 'corner-card.js']) {
    const source = read(name);
    assert.doesNotMatch(source, /backdrop-filter/, name);
    assert.doesNotMatch(source, /\.(?:card|bar)\{[^}]*box-shadow:(?!\$\{CARD_SHADOW\})/, name);
  }
});
