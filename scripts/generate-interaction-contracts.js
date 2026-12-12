/**
 * @module scripts/generate-interaction-contracts
 * @description Genera contratti tipizzati desktop e Android dall'unica specifica degli stati NexusNXS.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

// #region 01 — Lettura e validazione del contratto

const root = path.resolve(__dirname, '..');
const sourcePath = path.join(root, 'config', 'nexus-interaction-states.json');
const checkOnly = process.argv.includes('--check');
const protocol = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
const states = Object.entries(protocol.states || {});
const aliases = Object.entries(protocol.aliases || {});
const digest = createHash('sha256').update(JSON.stringify(protocol)).digest('hex').slice(0, 16);

if (!states.length || protocol.contractId !== 'nexusnxs-interaction-state') throw new Error('Contratto di interazione NexusNXS non valido.');
const constant = (value) => String(value).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').toUpperCase();

// #endregion

// #region 02 — Generazione Java

const javaStateRows = states.map(([name, value]) => `        map.put("${name}", new State("${name}", 0xFF${value.color.slice(1).toUpperCase()}, ${Number(value.energy).toFixed(2)}f, "${value.motion}"));`).join('\n');
const javaAliasRows = aliases.map(([name, value]) => `        aliases.put("${name}", "${value}");`).join('\n');
const javaConstants = states.map(([name, value]) => `    public static final int ${constant(name)} = 0xFF${value.color.slice(1).toUpperCase()};`).join('\n');
const java = `/** Generated from config/nexus-interaction-states.json · ${digest}. Do not edit. */
package local.nexus.motion;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

public final class NexusInteractionStates {
    public static final String CONTRACT_ID = "${protocol.contractId}";
    public static final String CONTINUUM_ID = "${protocol.presentation.continuum.id}";
${javaConstants}

    public static final class State {
        public final String id;
        public final int argb;
        public final float energy;
        public final String motion;
        State(String id, int argb, float energy, String motion) {
            this.id = id; this.argb = argb; this.energy = energy; this.motion = motion;
        }
    }

    private static final Map<String, State> STATES;
    private static final Map<String, String> ALIASES;
    static {
        Map<String, State> map = new LinkedHashMap<>();
${javaStateRows}
        STATES = Collections.unmodifiableMap(map);
        Map<String, String> aliases = new LinkedHashMap<>();
${javaAliasRows}
        ALIASES = Collections.unmodifiableMap(aliases);
    }

    private NexusInteractionStates() {}
    public static State resolve(String value) {
        String key = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
        String resolved = STATES.containsKey(key) ? key : ALIASES.getOrDefault(key, "idle");
        return STATES.get(resolved);
    }
    public static Map<String, State> all() { return STATES; }
}
`;

// #endregion

// #region 03 — Scrittura atomica logica e modalità check

const outputs = new Map([
  [path.join(root, 'android', 'shared-motion', 'src', 'main', 'java', 'local', 'nexus', 'motion', 'NexusInteractionStates.java'), java]
]);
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
const cssColorName = { surfaceRaised: 'raised' };
const webMotion = [
  ['quick', ms('quickMs')], ['exit', ms('modeExitMs')], ['enter', ms('modeEnterMs')], ['swap', ms('contentSwapMs')],
  ['cursor', ms('cursorPulseMs')], ['thinking', ms('thinkingPulseMs')], ['skeleton', ms('skeletonPulseMs')], ['voice', ms('voiceWaveMs')]
];
outputs.set(path.join(root, 'web', 'src', 'design-tokens.css'), `/* Generated from config/nexus-design-tokens.json. Do not edit: npm run interaction:generate. */
@layer tokens {
  :root {
${colors.map(([name, value]) => `    --${cssColorName[name] || cssName(name)}: ${value.toLowerCase()};`).join('\n')}
    --ease-emphasized: cubic-bezier(${curve('emphasizedCurve').join(', ')});
    --ease-standard: cubic-bezier(${curve('standardCurve').join(', ')});
${webMotion.map(([name, value]) => `    --dur-${name}: ${value}ms;`).join('\n')}
    --travel: ${Number(motion.contentTravelDp)}px;
    --scale-in: ${Number(motion.modeScaleIn)};
  }
}
`);
outputs.set(path.join(root, 'web', 'src', 'design-tokens.ts'), `/** Generated from config/nexus-design-tokens.json. Do not edit: npm run interaction:generate. */
export const EMPHASIZED = [${curve('emphasizedCurve').join(', ')}] as const;
export const STANDARD = [${curve('standardCurve').join(', ')}] as const;
/** Durate in secondi, come le vuole framer-motion. */
export const DURATION = {
${webMotion.map(([name, value]) => `  ${name}: ${value / 1000},`).join('\n')}
} as const;
export const TRAVEL_PX = ${Number(motion.contentTravelDp)};
export const SCALE_IN = ${Number(motion.modeScaleIn)};
`);
let changed = 0;
for (const [target, content] of outputs) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
  if (current === content) continue;
  if (checkOnly) throw new Error(`Contratto generato non aggiornato: ${path.relative(root, target)}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  changed += 1;
}
process.stdout.write(`Contratti interazione verificati: ${outputs.size}; aggiornati: ${changed}.\n`);

// #endregion
