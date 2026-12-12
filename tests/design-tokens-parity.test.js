'use strict';

/**
 * Web, desktop e NexusNXS Control parlano lo stesso linguaggio visivo: colori, curve e durate
 * nascono da config/nexus-design-tokens.json e i file generati restano allineati.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const tokens = JSON.parse(read('config/nexus-design-tokens.json'));

test('i file generati (CSS, TypeScript, Java) sono aggiornati rispetto ai token', () => {
  const result = spawnSync(process.execPath, ['scripts/generate-interaction-contracts.js', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('ogni colore dei token arriva identico a web e Control', () => {
  const css = read('web/src/design-tokens.css');
  const java = read('android/shared-motion/src/main/java/local/nexus/motion/NexusColors.java');
  for (const [name, value] of Object.entries(tokens.colors)) {
    assert.match(css, new RegExp(`: ${value.toLowerCase()};`), `${name} manca nel CSS`);
    assert.match(java, new RegExp(`0xFF${value.slice(1).toUpperCase()};`), `${name} manca in Java`);
  }
  assert.match(css, new RegExp(`--dur-enter: ${tokens.motion.modeEnterMs}ms;`));
  assert.match(css, new RegExp(`--dur-exit: ${tokens.motion.modeExitMs}ms;`));
});

test('la web app non ridefinisce a mano colori o curve dei token', () => {
  const styles = read('web/src/styles.css');
  assert.match(styles, /@import '\.\/design-tokens\.css';/);
  for (const value of Object.values(tokens.colors)) assert.ok(!styles.toLowerCase().includes(value.toLowerCase()), `colore ${value} scritto a mano in styles.css`);
  assert.doesNotMatch(styles, /--ease-(emphasized|standard):/);
  // Durate brevi di transizioni e animazioni: solo token, mai valori sparsi tra 150 e 360 ms.
  const declarations = styles.match(/(?:transition|animation)\s*:[^;}]*/g) || [];
  const loose = declarations.filter((declaration) => /(?<![\w.\-(])\.(1[5-9]|2\d?|3[0-6]?)s\b/.test(declaration));
  assert.deepEqual(loose, []);
  const motion = read('web/src/motion.ts');
  assert.match(motion, /from '\.\/design-tokens'/);
});

test('il pericolo ha lo stesso colore su web e Control; gli avvisi restano ambra', () => {
  const styles = read('web/src/styles.css');
  assert.match(styles, /\.confirm\[data-tone='danger'\] \{ --tone: var\(--danger\); \}/);
  assert.match(styles, /\.message\.error \.answer \{ color: var\(--danger-text\); \}/);
  assert.match(styles, /\.confirm\[data-tone='warning'\] \{ --tone: var\(--attention\); \}/);
  const ui = read('android/NexusConsole/app/src/main/java/local/nexus/console/ui/NexusUi.java');
  assert.match(ui, /DANGER = NexusColors\.DANGER;/);
  assert.match(ui, /DANGER_TEXT = NexusColors\.DANGER_TEXT;/);
});
