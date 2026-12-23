/**
 * @module tests/automations
 * @description Attività programmate e regole: lettura della frase, orari, attesa dell'AI spenta, soglie senza raffiche.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAutomations, describeSchedule, evaluateRule, parseSchedule } = require('../src/application/automations');

const WEDNESDAY = new Date(2026, 11, 23, 9, 0);

// #region Frasi

test('la pianificazione si legge in testa o in coda alla frase, con giorni e orari italiani', () => {
  const read = (text) => { const task = parseSchedule(text, WEDNESDAY); return task && `${task.prompt} | ${describeSchedule(task)}`; };
  assert.equal(read('Ogni giorno alle 8 riassumi le notizie'), 'Riassumi le notizie | ogni giorno alle 8:00');
  assert.equal(read('riassumi le notizie tutti i giorni alle 7.30'), 'Riassumi le notizie | ogni giorno alle 7:30');
  assert.equal(read('Ogni mattina dimmi il meteo di Roma'), 'Dimmi il meteo di Roma | ogni giorno alle 8:00');
  assert.equal(read('Ogni sera alle 21:15, fammi una domanda di inglese'), 'Fammi una domanda di inglese | ogni giorno alle 21:15');
  assert.equal(read('Dal lunedì al venerdì alle 7 preparami un piano'), 'Preparami un piano | dal lunedì al venerdì alle 7:00');
  assert.equal(read('Ogni lunedì e giovedì alle 18 proponi un allenamento'), 'Proponi un allenamento | lunedì e giovedì alle 18:00');
  assert.equal(read('ogni domenica a mezzogiorno suggerisci una ricetta'), 'Suggerisci una ricetta | ogni domenica alle 12:00');
  assert.equal(read('Domani alle 9 ricordami di chiamare Anna'), 'Ricordami di chiamare Anna | il 24 dicembre alle 9:00');
});

test('una frase normale non crea attività', () => {
  for (const text of ['Cosa si mangia ogni giorno alle 8 in Giappone?', 'Mi alzo ogni giorno alle 7 e poi corro', 'Mi alzo ogni giorno alle 7', 'Lavoro dal lunedì al venerdì alle 9', 'Ogni giorno alle 8', 'Ogni giorno mangio una mela', 'Oggi alle 8 fai una prova', 'Ogni giorno alle 27 scrivi', 'Che tempo farà domani?', '']) assert.equal(parseSchedule(text, WEDNESDAY), null, text);
});

// #endregion

// #region Servizio

function setup({ aiOn = true, busy = false, at = WEDNESDAY } = {}) {
  const clock = { at: at.getTime() }, situation = { aiOn, busy }, events = [], asked = [], saved = new Map(), sensors = {};
  let stopped = 0;
  const statePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nxs-automations-')), 'automations.json');
  const create = () => createAutomations({
    statePath, now: () => clock.at, situation: () => situation, sample: () => sensors, stopAi: () => { stopped += 1; }, notify: (kind) => events.push(kind),
    conversations: { get: (id) => saved.get(id), save: (record) => { saved.set(record.id, record); return record; } },
    ask: async (request) => { asked.push(request); return { ...request.conversation, turns: [{ role: 'user', content: request.text }, { role: 'assistant', content: `risposta ${asked.length}` }] }; }
  });
  return { clock, situation, events, asked, saved, sensors, create, service: create(), stopped: () => stopped };
}

test('gira una volta al giorno, solo con l’AI accesa e libera, e recupera nella stessa giornata', async () => {
  const lab = setup({ aiOn: false });
  assert.match(lab.service.fromChat('Ogni giorno alle 10 riassumi le notizie'), /Fatto: \*\*Riassumi le notizie\*\*, ogni giorno alle 10:00/);
  await lab.service.tick();
  assert.equal(lab.service.summary().tasks[0].status, '', 'non è ancora ora');
  lab.clock.at = new Date(2026, 11, 23, 10, 1).getTime();
  await lab.service.tick();
  assert.equal(lab.asked.length, 0, 'non accende mai il motore');
  assert.equal(lab.service.summary().tasks[0].status, 'waiting');
  Object.assign(lab.situation, { aiOn: true, busy: true });
  await lab.service.tick();
  assert.equal(lab.asked.length, 0, 'una risposta in corso ha la precedenza');
  lab.situation.busy = false;
  await lab.service.tick(); await lab.service.tick();
  assert.equal(lab.asked.length, 1);
  assert.equal(lab.asked[0].web, true, 'le notizie si cercano sul web');
  assert.deepEqual(lab.events, ['task-done']);
  lab.clock.at = new Date(2026, 11, 24, 10, 0).getTime();
  const again = lab.create();
  await again.tick();
  assert.equal(lab.asked.length, 2, 'resta dopo un riavvio');
  assert.equal(lab.asked[1].conversation.turns.length, 0, 'domanda nuova, senza la risposta di ieri');
  assert.equal(lab.saved.size, 1);
  assert.equal([...lab.saved.values()][0].turns.length, 4, 'la cronologia si allunga');
});

test('un’attività creata dopo l’orario parte dal giorno dopo; «domani» gira una volta sola', async () => {
  const lab = setup();
  lab.service.fromChat('Ogni giorno alle 8 dimmi una curiosità');
  await lab.service.tick();
  assert.equal(lab.asked.length, 0);
  lab.service.fromChat('Domani alle 9 ricordami la riunione');
  lab.clock.at = new Date(2026, 11, 24, 9, 0).getTime();
  await lab.service.tick(); await lab.service.tick(); await lab.service.tick();
  assert.equal(lab.asked.length, 2);
  assert.equal(lab.service.summary().tasks[1].enabled, false);
});

test('la regola aspetta 45 secondi, spegne l’AI, avvisa una volta e si riarma solo quando scende', async () => {
  const lab = setup();
  lab.service.setRule({ sensor: 'gpuC', above: 85, action: 'ai-stop' });
  lab.sensors.gpuC = 88;
  await lab.service.tick(); lab.clock.at += 30_000; await lab.service.tick();
  assert.equal(lab.stopped(), 0, 'un picco breve non basta');
  lab.clock.at += 15_000; await lab.service.tick();
  assert.equal(lab.stopped(), 1);
  lab.clock.at += 40 * 60_000; await lab.service.tick(); lab.clock.at += 60_000; await lab.service.tick();
  assert.deepEqual(lab.events, ['rule-fired'], 'nessuna raffica');
  const memory = {}, rule = { id: 'a', above: 85 };
  evaluateRule(rule, 90, memory, 1_000);
  assert.equal(evaluateRule(rule, 90, memory, 50_000), true);
  evaluateRule(rule, 70, memory, 60_000);
  evaluateRule(rule, 90, memory, 2_000_000);
  assert.equal(evaluateRule(rule, 90, memory, 2_050_000), true);
  assert.equal(evaluateRule(rule, NaN, memory, 9_000_000), false);
});

test('comandi non validi rifiutati, sospensione ed eliminazione', () => {
  const { service } = setup();
  assert.throws(() => service.setRule({ sensor: 'gpuC', above: 10, action: 'notify' }), /non valida/);
  assert.throws(() => service.setRule({ sensor: 'gpuC', above: 85, action: 'pc-stop' }), /non valida/);
  assert.throws(() => service.addTask({ prompt: 'x', hour: 25 }), /Orario/);
  const task = service.addTask({ prompt: 'Prova', hour: 12 });
  service.setEnabled(task.id, false);
  assert.equal(service.summary().tasks[0].nextAt, 0);
  service.remove(task.id);
  assert.equal(service.summary().tasks.length, 0);
  assert.throws(() => service.remove(task.id), /Non esiste/);
});

// #endregion