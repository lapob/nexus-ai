const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/companion-mood.ts');

test('Nexo: il consenso vince su lavoro e voce, l’ascolto sul lavoro, la voce che parla dopo il lavoro', async () => {
  const { pickCompanionMood } = await load();
  assert.equal(pickCompanionMood({ busy: true, thinking: false, waiting: true, voice: 'speaking' }), 'waiting');
  assert.equal(pickCompanionMood({ busy: true, thinking: true, voice: 'listening' }), 'listening');
  assert.equal(pickCompanionMood({ busy: true, thinking: true, voice: 'speaking' }), 'thinking');
  assert.equal(pickCompanionMood({ busy: true, thinking: false }), 'working');
  assert.equal(pickCompanionMood({ busy: false, thinking: false, voice: 'speaking', after: 'done' }), 'speaking');
  assert.equal(pickCompanionMood({ busy: false, thinking: false, after: 'error' }), 'error');
  assert.equal(pickCompanionMood({ busy: false, thinking: false }), 'idle');
});