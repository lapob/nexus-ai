/**
 * @module scripts/generate-design-tokens
 * @description Genera colori, curve e durate per web, desktop e Android dall'unica fonte config/nexus-design-tokens.json.
 */
const fs = require('node:fs');
const path = require('node:path');

// #region 01 — Lettura e validazione dei token

const root = path.resolve(__dirname, '..');
const checkOnly = process.argv.includes('--check');
const constant = (value) => String(value).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase();
const outputs = new Map();
const design = JSON.parse(fs.readFileSync(path.join(root, 'config', 'nexus-design-tokens.json'), 'utf8'));
const colors = Object.entries(design.colors);
for (const [name, value] of colors) {
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(name) || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`Colore non valido: ${name}`);
}
const cssName = name => name.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`);
outputs.set(path.join(root, 'android', 'shared-motion', 'src', 'main', 'java', 'local', 'nexus', 'motion', 'NexusColors.java'),
  `/** Generated from config/nexus-design-tokens.json. Do not edit. */\npackage local.nexus.motion;\n\npublic final class NexusColors {\n${colors.map(([name, value]) => `    public static final int ${constant(cssName(name))} = 0xFF${value.slice(1).toUpperCase()};`).join('\n')}\n    private NexusColors() {}\n}\n`);
// Web e desktop: stessi colori, curve e durate di Control, come proprietà CSS e costanti TypeScript.
const motion = design.motion;
const ms = (name) => {
  const value = Number(motion[name]);
  if (!Number.isInteger(value) || value <= 0 || value > 2000) throw new Error(`Durata non valida: ${name}`);
  return value;
};
const curve = (name) => {
  const value = motion[name];
  if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isFinite)) throw new Error(`Curva non valida: ${name}`);
  return value;
};
/** La molla di Control (NexusMotion.spring) campionata fitta: la stessa curva, senza spigoli. Con smorzamento 1 non supera la meta. */
const springCurve = (damping) => {
  const speed = Number(motion.springSpeed);
  if (!(damping > 0 && damping <= 1) || !(speed > 0)) throw new Error('Molla non valida');
  const wave = speed * Math.sqrt(1 - damping * damping);
  const at = (t) => 1 - Math.exp(-damping * speed * t) * (wave ? Math.cos(wave * t) + damping * speed / wave * Math.sin(wave * t) : 1 + speed * t);
  const steps = 28;
  return `linear(${Array.from({ length: steps + 1 }, (_, index) => index === steps ? 1 : Number(at(index / steps).toFixed(3))).join(', ')})`;
};
const cssColorName = { surfaceRaised: 'raised' };
const webMotion = [
  ['quick', ms('quickMs')], ['exit', ms('modeExitMs')], ['enter', ms('modeEnterMs')], ['swap', ms('contentSwapMs')], ['spring', ms('springMs')]
];
outputs.set(path.join(root, 'web', 'src', 'design-tokens.css'), `/* Generated from config/nexus-design-tokens.json. Do not edit: npm run tokens:generate. */
@layer tokens {
  :root {
${colors.map(([name, value]) => `    --${cssColorName[name] || cssName(name)}: ${value.toLowerCase()};`).join('\n')}
    --ease-emphasized: cubic-bezier(${curve('emphasizedCurve').join(', ')});
    --ease-standard: cubic-bezier(${curve('standardCurve').join(', ')});
    --spring: var(--ease-emphasized);
    --glide: var(--ease-emphasized);
${webMotion.map(([name, value]) => `    --dur-${name}: ${value}ms;`).join('\n')}
    --travel: ${Number(motion.contentTravelDp)}px;
    --scale-in: ${Number(motion.modeScaleIn)};
  }
  /* --spring supera la meta di un soffio e si posa; --glide ci arriva e basta. */
  @supports (transition-timing-function: linear(0, 1)) {
    :root {
      --spring: ${springCurve(Number(motion.springDamping))};
      --glide: ${springCurve(1)};
    }
  }
}
`);
outputs.set(path.join(root, 'web', 'src', 'design-tokens.ts'), `/** Generated from config/nexus-design-tokens.json. Do not edit: npm run tokens:generate. */
export const EMPHASIZED = [${curve('emphasizedCurve').join(', ')}] as const;
export const STANDARD = [${curve('standardCurve').join(', ')}] as const;
/** Durate in secondi, come le vuole framer-motion. */
export const DURATION = {
${webMotion.map(([name, value]) => `  ${name}: ${value / 1000},`).join('\n')}
} as const;
export const TRAVEL_PX = ${Number(motion.contentTravelDp)};
export const SCALE_IN = ${Number(motion.modeScaleIn)};
`);
// #endregion

// #region 02 — Scrittura e modalità check

let changed = 0;
for (const [target, content] of outputs) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (current === content) continue;
  if (checkOnly) throw new Error(`File generato non aggiornato: ${path.relative(root, target)}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  changed += 1;
}
process.stdout.write(`Token grafici verificati: ${outputs.size}; aggiornati: ${changed}.\n`);

// #endregion
