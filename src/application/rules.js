/**
 * @module application/rules
 * @description Regole «se succede, allora» del proprietario: leggono temperature e RAM del PC e possono avvisare o
 * spegnere il motore AI. Mai il PC, mai un programma. Nulla parte se il proprietario non l'ha creato da Control.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = 1;
const MAX_RULES = 8;
const TICK_MS = 15_000;
const SUSTAIN_MS = 45_000;
const COOLDOWN_MS = 30 * 60_000;

// #region 01 — Misure, azioni e soglie

/** Cosa si può sorvegliare e le soglie proposte. */
const SENSORS = Object.freeze({
  gpuC: Object.freeze({ label: 'Temperatura GPU', unit: ' °C', choices: Object.freeze([75, 80, 85, 90]) }),
  cpuC: Object.freeze({ label: 'Temperatura CPU', unit: ' °C', choices: Object.freeze([80, 85, 90, 95]) }),
  ram: Object.freeze({ label: 'RAM occupata', unit: '%', choices: Object.freeze([80, 85, 90, 95]) })
});
const ACTIONS = Object.freeze({ notify: 'Avvisami', 'ai-stop': 'Avvisami e spegni l’AI' });

/** Supera la soglia per 45 secondi di fila; poi tace mezz'ora e finché il valore non è sceso di 5. */
function evaluateRule(rule, value, memory, now) {
  const state = memory[rule.id] ||= { since: 0, armed: true, firedAt: 0 };
  if (!Number.isFinite(value) || value <= 0) { state.since = 0; return false; }
  if (value <= rule.above - 5) state.armed = true;
  if (value < rule.above) { state.since = 0; return false; }
  state.since ||= now;
  if (!state.armed || now - state.since < SUSTAIN_MS || (state.firedAt && now - state.firedAt < COOLDOWN_MS)) return false;
  Object.assign(state, { armed: false, firedAt: now });
  return true;
}

const describeRule = (rule) => `${SENSORS[rule.sensor].label} oltre ${rule.above}${SENSORS[rule.sensor].unit}`;

// #endregion

// #region 02 — Servizio

/**
 * @param {object} options
 * @param {string} options.statePath
 * @param {() => boolean} options.aiOn
 * @param {() => {gpuC?:number,cpuC?:number,ram?:number}} options.sample
 * @param {() => void} options.stopAi
 * @param {(reference:string) => void} options.notify
 */
function createRules({ statePath, aiOn = () => false, sample = () => ({}), stopAi = () => {}, notify = () => {}, now = Date.now }) {
  let rules = load();
  const memory = {};
  let timer = null;

  function load() {
    try {
      const value = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (value?.schema === SCHEMA && Array.isArray(value.rules)) return value.rules.filter((rule) => SENSORS[rule?.sensor] && Object.hasOwn(ACTIONS, rule.action));
    } catch { /* primo avvio o file illeggibile: nessuna regola */ }
    return [];
  }

  function save() {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(`${statePath}.tmp`, `${JSON.stringify({ schema: SCHEMA, rules })}\n`);
    fs.renameSync(`${statePath}.tmp`, statePath);
  }

  const failure = (message, status, code) => Object.assign(new Error(message), { status, code });
  function find(id) {
    const rule = rules.find((item) => item.id === String(id || ''));
    if (!rule) throw failure('Questa regola non esiste più.', 404, 'RULE_MISSING');
    return rule;
  }

  return {
    start() { timer = setInterval(() => void this.tick(), TICK_MS); timer.unref?.(); },
    stop() { clearInterval(timer); },
    async tick() {
      const active = rules.filter((rule) => rule.enabled);
      if (!active.length) return;
      const at = now();
      let values = null;
      try { values = await sample(); } catch { /* sensori non leggibili: nessuna regola scatta */ }
      for (const rule of active) {
        const value = Number(values?.[rule.sensor]);
        if (!evaluateRule(rule, value, memory, at)) continue;
        Object.assign(rule, { lastAt: at, lastValue: Math.round(value) });
        save();
        if (rule.action === 'ai-stop' && aiOn()) stopAi();
        notify(`rule-${rule.id}-${at}`);
      }
    },
    /** Una sola regola per misura e azione: crearla di nuovo cambia la soglia. */
    set({ sensor, above, action }) {
      if (!Object.hasOwn(SENSORS, sensor) || !SENSORS[sensor].choices.includes(above) || !Object.hasOwn(ACTIONS, action)) throw failure('Regola non valida.', 400, 'RULE_INVALID');
      const same = rules.find((rule) => rule.sensor === sensor && rule.action === action);
      if (!same && rules.length >= MAX_RULES) throw failure('Troppe regole: togline una.', 400, 'RULE_INVALID');
      const rule = same || { id: crypto.randomUUID(), sensor, action, lastAt: 0, lastValue: 0 };
      Object.assign(rule, { above, enabled: true });
      if (!same) rules.push(rule);
      delete memory[rule.id];
      save();
      return rule;
    },
    setEnabled(id, on) { const rule = find(id); rule.enabled = on === true; delete memory[rule.id]; save(); },
    remove(id) { const rule = find(id); rules = rules.filter((item) => item !== rule); delete memory[rule.id]; save(); },
    summary() {
      return {
        available: true,
        rules: rules.map((rule) => ({ id: rule.id, title: describeRule(rule), action: rule.action, actionLabel: ACTIONS[rule.action], enabled: rule.enabled, lastAt: rule.lastAt, lastValue: rule.lastValue ? `${rule.lastValue}${SENSORS[rule.sensor].unit}` : '' })),
        sensors: Object.entries(SENSORS).map(([id, sensor]) => ({ id, label: sensor.label, unit: sensor.unit, choices: sensor.choices })),
        actions: Object.entries(ACTIONS).map(([id, label]) => ({ id, label }))
      };
    }
  };
}

// #endregion

module.exports = { createRules, evaluateRule };
