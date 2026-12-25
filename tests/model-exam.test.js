/**
 * @module tests/model-exam
 * @description Esame dei modelli: privacy del profilo, verdetto prudente, precedenza alle richieste vere, ripresa.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { beats, createModelExam, taskOf, usageProfile } = require('../src/ai/model-exam');
const lab = require('../scripts/run-ai-eval-lab');

const { suite: full } = lab.loadSuite(path.join(__dirname, '..', 'config', 'evals', 'nexusnxs-core-v1.json'));
const cases = full.cases.filter((item) => ['italiano', 'codice'].includes(item.category)).slice(0, 8);
const suite = { ...full, cases };

function exam(overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nxs-exam-'));
  const statePath = path.join(root, 'exam.json');
  const calls = [];
  const situation = { aiOn: true, busy: false, lastUseAt: 0 };
  const options = {
    statePath,
    loadLab: () => ({ suite, hash: 'h1', evaluate: overrides.evaluate || (async ({ suite: one, model, infer }) => {
      await infer({ model });
      const item = one.cases[0];
      return { results: [{ caseId: item.id, category: item.category, passed: model === 'nuovo' || cases.indexOf(item) < 3, mustPass: false, durationMs: 100, execution: 'model' }] };
    }) }),
    models: () => ({ current: 'attuale', candidates: overrides.candidates || [{ name: 'nuovo', bytes: 10 }] }),
    conversations: () => [{ updatedAt: Date.now(), turns: [{ role: 'user', content: 'Correggi questa funzione segretissima' }, { role: 'assistant', content: 'ok' }] }],
    situation: () => situation,
    infer: overrides.infer || (async (payload) => { calls.push(payload.model); return {}; }),
    notify: () => calls.push('avviso'),
    now: overrides.now
  };
  return { create: () => createModelExam(options), calls, situation, statePath };
}

test('il profilo conta i tipi di richiesta e non conserva alcun testo', async () => {
  assert.equal(taskOf('Correggi questa funzione'), 'codice');
  assert.equal(taskOf('Quanto fa 12 * 7?'), 'matematica');
  assert.equal(taskOf('e più corto?', 2), 'multi-turn');
  assert.equal(usageProfile([{ updatedAt: 0, turns: [{ role: 'user', content: 'vecchia' }] }]).total, 0);
  const { create, statePath } = exam();
  await create().run({ manual: true });
  assert.doesNotMatch(fs.readFileSync(statePath, 'utf8'), /segretissima|Correggi/);
});

test('il nuovo modello viene proposto solo se vince, una volta sola', async () => {
  const { create, calls } = exam();
  const subject = create();
  assert.equal(await subject.run({ manual: true }), true);
  assert.equal(subject.summary().winner, 'nuovo');
  assert.equal(calls.filter((entry) => entry === 'avviso').length, 1);
  assert.equal(await subject.run({ manual: true }), false);
  const base = { total: 100, score: 90, passed: 90, mustFail: 0, medianMs: 1000 };
  assert.equal(beats({ ...base, score: 91, passed: 91 }, base), false);
  assert.equal(beats({ ...base, score: 97, passed: 97, mustFail: 1 }, base), false);
  assert.equal(beats({ ...base, score: 97, passed: 97, medianMs: 1500 }, base), false);
  assert.equal(beats({ ...base, score: 97, passed: 97, total: 50 }, base), false);
  assert.equal(beats({ ...base, score: 97, passed: 97 }, base), true);
});

test('una richiesta vera ferma l’esame e la volta dopo si riprende dalle prove già fatte', async () => {
  let subject = null, count = 0;
  const setup = exam({ candidates: [], infer: async (_payload, signal) => {
    count += 1;
    if (count === 5) { subject.yield(); signal.throwIfAborted(); }
    return {};
  } });
  subject = setup.create();
  assert.equal(await subject.run({ manual: true }), false);
  assert.equal(subject.summary().models.length, 0);
  subject = setup.create();
  assert.equal(await subject.run({ manual: true }), true);
  assert.equal(count, 5 + cases.length - 4);
});

test('un voto superato sparisce subito e si rifà da solo, una volta, appena il PC è fermo', async () => {
  const { create, calls, situation, statePath } = exam({ candidates: [] });
  await create().run({ manual: true });
  const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  fs.writeFileSync(statePath, JSON.stringify({ ...saved, suite: 'h1:1' }));
  const subject = create();
  const before = subject.summary();
  assert.equal(before.outdated, true);
  assert.deepEqual([before.models.length, before.weakest.length, before.waiting], [0, 0, 1]);
  calls.length = 0;
  situation.aiOn = false; subject.tick();
  situation.aiOn = true; situation.busy = true; subject.tick();
  situation.busy = false; situation.lastUseAt = Date.now() - 60_000; subject.tick();
  assert.equal(calls.length, 0);
  // Fermato a mano, aspetta la prossima accensione.
  situation.lastUseAt = 0; subject.halt(); subject.tick();
  assert.equal(calls.length, 0);
  situation.aiOn = false; subject.tick();
  situation.aiOn = true; subject.tick();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(calls.length, cases.length);
  assert.equal(subject.summary().outdated, false);
  assert.equal(subject.summary().models.length, 1);
  subject.tick();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, cases.length);
});

test('di notte parte solo se acconsentito, a motore acceso e PC a riposo', async () => {
  let clock = new Date(2026, 11, 22, 3).getTime();
  const { create, calls, situation } = exam({ now: () => clock, candidates: [] });
  const subject = create();
  await subject.run({ manual: true });
  // Un mese dopo il voto è da rinfrescare: solo di notte, e solo se acconsentito.
  clock += 31 * 24 * 60 * 60_000;
  const night = clock;
  calls.length = 0;
  subject.tick();
  subject.setNightly(true);
  situation.aiOn = false; subject.tick();
  situation.aiOn = true; situation.busy = true; subject.tick();
  situation.busy = false; situation.lastUseAt = night - 60_000; subject.tick();
  assert.equal(calls.length, 0);
  situation.lastUseAt = 0; subject.tick();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(calls.length > 0);
});

test('il grassetto attorno alla risposta non è un errore, il contenuto sbagliato sì', () => {
  const { withoutEmphasis } = require('../src/ai/model-exam');
  assert.equal(withoutEmphasis({ message: { content: '**R**' } }).message.content, 'R');
  assert.equal(withoutEmphasis({ message: { content: 'Atlas|**15 min**' } }).message.content, 'Atlas|15 min');
  assert.equal(withoutEmphasis({ message: { content: '2 ** 3 ** 2' } }).message.content, '2 ** 3 ** 2');
  assert.deepEqual(withoutEmphasis({ error: 'x' }), { error: 'x' });
});

test('con poche richieste le abilità pesano uguale: una sola chat non decide il voto', () => {
  const { weightsFrom } = require('../src/ai/model-exam');
  const few = weightsFrom({ total: 1, counts: { italiano: 1 } }, ['italiano', 'codice']);
  assert.deepEqual(few, { italiano: 0.5, codice: 0.5 });
  const many = weightsFrom({ total: 40, counts: { italiano: 40 } }, ['italiano', 'codice']);
  assert.ok(many.italiano > 0.9 && many.codice > 0);
});
