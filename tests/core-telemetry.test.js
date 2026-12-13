'use strict';

/** Telemetria olografica del nucleo: dati veri, leggera, nascosta dove non c'è spazio, ferma col movimento ridotto. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

test('la latenza viene misurata dal controllo di stato e passata alla telemetria della home', () => {
  const app = read('web/src/App.tsx');
  assert.match(app, /const started = performance\.now\(\);/);
  assert.match(app, /setLatency\(next === 'ready' \? performance\.now\(\) - started : null\)/);
  assert.match(app, /\{empty && !live && !projectsOpen && <CoreTelemetry status=\{status\} latency=\{latency\} mode=\{mode\} \/>\}/);
});

test('etichette leggibili: stato, latenza arrotondata, modalità e ora; decorativa per i lettori di schermo', () => {
  const component = read('web/src/CoreTelemetry.tsx');
  assert.match(component, /className="core-telemetry" aria-hidden="true"/);
  for (const label of ['Stato', 'Latenza', 'Modalità', 'Ora locale']) assert.ok(component.includes(`label: '${label}'`), label);
  assert.doesNotMatch(component, /framer-motion/, 'nessuna dipendenza di animazione JS');
});

test('arrotondamento della latenza', async () => {
  // Stessa logica di latencyLabel (il modulo è TSX): verificata sul sorgente e sui casi limite.
  const source = read('web/src/CoreTelemetry.tsx');
  const body = source.slice(source.indexOf('export function latencyLabel'), source.indexOf('\n}\n', source.indexOf('export function latencyLabel')) + 2)
    .replace('export function latencyLabel(ms: number | null): string', 'function latencyLabel(ms)');
  const latencyLabel = new Function(`${body}; return latencyLabel;`)();
  assert.equal(latencyLabel(null), '—');
  assert.equal(latencyLabel(42), '40 ms');
  assert.equal(latencyLabel(213), '210 ms');
  assert.equal(latencyLabel(0.4), '1 ms');
  assert.equal(latencyLabel(1530), '1,5 s');
});

test('stile: solo schermi larghi, controscala sul punto d’aggancio, animazioni spente col movimento ridotto', () => {
  const styles = read('web/src/styles.css');
  assert.match(styles, /@media \(min-width: 1100px\) and \(min-height: 680px\) \{ \.core-layer\.hero \.core-telemetry \{ display: block; \} \}/);
  assert.match(styles, /\.telemetry \{ scale: calc\(1 \/ var\(--hero-scale, \.82\)\); \}/);
  assert.match(styles, /prefers-reduced-motion: reduce\) \{ \.telemetry-line, \.telemetry-text, \.telemetry-value, \.telemetry-value::before \{ animation: none !important; \} \}/);
});
