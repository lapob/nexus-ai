const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoadAdvisor, loadReason } = require('../src/remote/load-advisor');

const busyCpu = () => { let turn = 0; return () => ({ idle: 0, total: ++turn * 1000 }); };
const idleCpu = () => { let turn = 0; return () => { turn += 1; return { idle: turn * 900, total: turn * 1000 }; }; };
function harness(options) {
  const timers = [];
  const advisor = createLoadAdvisor({ readCpu: idleCpu(), freeRatio: () => .5, setTimer: (run) => { timers.push(run); return run; },
    clearTimer: (timer) => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); }, ...options });
  return { advisor, next: () => timers.shift()?.(), waiting: () => timers.length };
}

test('il carico si dichiara solo se misurato, e i programmi propri non contano', () => {
  assert.equal(loadReason({ activity: { programs: { gpu: [{ name: 'ollama', value: 99 }, { name: 'Finestre di Windows', value: 60 }] } }, cpuPercent: 40, freeRatio: .5 }), null);
  assert.equal(loadReason({ activity: { programs: { gpu: [{ name: 'Blender', value: 80 }] } } }), 'gpu');
  assert.equal(loadReason({ freeRatio: .03 }), 'memory');
  // Memoria video condivisa: qui è alta anche a riposo, quindi da sola non prova nulla.
  assert.equal(loadReason({ activity: { gpuMemorySharedBytes: 5 * 1024 ** 3 }, cpuPercent: 20, freeRatio: .3 }), null);
  assert.equal(loadReason({ cpuPercent: 97 }), 'cpu');
  assert.equal(loadReason({}), null);
});

test('la frase pubblica non nomina hardware né programmi; quella privata dice la causa', () => {
  const activity = { programs: { gpu: [{ name: 'Blender', value: 80 }] } };
  for (const audience of ['public', 'private']) {
    const said = [];
    const { advisor, next } = harness({ readActivity: () => activity });
    const watch = advisor.watch({ audience, notify: (text) => said.push(text) });
    next();
    const words = `${said[0]} ${watch.failure('x')}`;
    assert.match(words, /sotto carico[\s\S]*troppo carico/u);
    assert.doesNotMatch(words, /Blender/u);
    assert.equal(/scheda grafica/u.test(words), audience === 'private');
  }
});

test('senza carico: silenzio al primo controllo, poi una sola rassicurazione e l’errore originale', () => {
  const said = [];
  const { advisor, next, waiting } = harness({});
  const watch = advisor.watch({ notify: (text) => said.push(text) });
  next(); assert.deepEqual(said, []);
  next(); assert.equal(said.length, 1); assert.doesNotMatch(said[0], /carico/u);
  assert.equal(waiting(), 0);
  assert.equal(watch.failure('Errore originale.'), 'Errore originale.');
});

test('dopo il primo testo non arriva più nulla e un sensore rotto non ferma la risposta', () => {
  const said = [];
  const { advisor, waiting } = harness({ readCpu: busyCpu(), readActivity: () => { throw new Error('sensore'); } });
  const watch = advisor.watch({ notify: (text) => said.push(text) });
  watch.settle();
  assert.equal(waiting(), 0);
  assert.deepEqual(said, []);
  assert.match(watch.failure('x'), /troppo carico/u);
});