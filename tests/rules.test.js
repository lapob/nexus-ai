/**
 * @module tests/rules
 * @description Regole «se succede, allora»: attesa di 45 secondi, nessuna raffica, spegnimento della sola AI, archivio.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRules, evaluateRule } = require('../src/application/rules');

function setup() {
  const clock = { at: new Date(2026, 11, 23, 9, 0).getTime() }, events = [], sensors = {};
  let stopped = 0;
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nxs-rules-')), 'rules.json');
  const create = () => createRules({ statePath, now: () => clock.at, aiOn: () => true, sample: () => sensors, stopAi: () => { stopped += 1; }, notify: (reference) => events.push(reference) });
  return { clock, events, sensors, statePath, create, service: create(), stopped: () => stopped };
}

test('la regola aspetta 45 secondi, spegne l’AI, avvisa una volta e si riarma solo quando scende', async () => {
  const lab = setup();
  lab.service.set({ sensor: 'gpuC', above: 85, action: 'ai-stop' });
  lab.sensors.gpuC = 88;
  await lab.service.tick(); lab.clock.at += 30_000; await lab.service.tick();
  assert.equal(lab.stopped(), 0, 'un picco breve non basta');
  lab.clock.at += 15_000; await lab.service.tick();
  assert.equal(lab.stopped(), 1);
  lab.clock.at += 40 * 60_000; await lab.service.tick(); lab.clock.at += 60_000; await lab.service.tick();
  assert.equal(lab.events.length, 1, 'nessuna raffica');
  assert.equal(lab.service.summary().rules[0].lastValue, '88 °C');
  const memory = {}, rule = { id: 'a', above: 85 };
  evaluateRule(rule, 90, memory, 1_000);
  assert.equal(evaluateRule(rule, 90, memory, 50_000), true);
  evaluateRule(rule, 70, memory, 60_000);
  evaluateRule(rule, 90, memory, 2_000_000);
  assert.equal(evaluateRule(rule, 90, memory, 2_050_000), true);
  assert.equal(evaluateRule(rule, NaN, memory, 9_000_000), false);
});

test('regole non valide rifiutate; soglia cambiata sul posto, sospensione, archivio ed eliminazione', () => {
  const lab = setup();
  assert.throws(() => lab.service.set({ sensor: 'gpuC', above: 10, action: 'notify' }), /non valida/);
  assert.throws(() => lab.service.set({ sensor: 'gpuC', above: 85, action: 'pc-stop' }), /non valida/);
  assert.throws(() => lab.service.set({ sensor: 'constructor', above: 85, action: 'notify' }), /non valida/);
  const rule = lab.service.set({ sensor: 'ram', above: 85, action: 'notify' });
  assert.equal(lab.service.set({ sensor: 'ram', above: 90, action: 'notify' }).id, rule.id, 'stessa misura e azione: una sola regola');
  lab.service.setEnabled(rule.id, false);
  const again = lab.create();
  assert.deepEqual(again.summary().rules.map(({ title, enabled }) => ({ title, enabled })), [{ title: 'RAM occupata oltre 90%', enabled: false }]);
  again.remove(rule.id);
  assert.equal(again.summary().rules.length, 0);
  assert.throws(() => again.remove(rule.id), /non esiste/);
  fs.writeFileSync(lab.statePath, '{"schema":1,"rules":[{"id":"x","sensor":"boh","action":"notify"}]}');
  assert.equal(lab.create().summary().rules.length, 0, 'una regola sconosciuta non blocca le altre');
});
