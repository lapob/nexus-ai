const test = require('node:test');
const assert = require('node:assert/strict');
const { createApprovalBroker } = require('../src/agents/action-tools');

function harness() {
  const timers = [];
  const broker = createApprovalBroker({ now: () => 0, setTimer: (fn, ms) => { const timer = { fn, ms }; timers.push(timer); return timer; }, clearTimer: (timer) => { timer.cleared = true; } });
  const published = [];
  const ticket = { id: '11111111-1111-4111-8111-111111111111', expiresAt: 300_000 };
  const request = (extra = {}) => broker.request({ ticket, ownerId: 7, publish: (payload) => published.push(payload), review: (id) => ({ ticketId: id, files: [] }), ...extra });
  return { broker, published, ticket, timers, request };
}

test('pubblica la revisione e risolve con la decisione della stessa finestra, una volta sola', async () => {
  const item = harness();
  const pending = item.request();
  assert.equal(item.published[0].type, 'approval');
  assert.equal(item.published[0].approval.ticketId, item.ticket.id);
  assert.equal(item.broker.decide({ ticketId: item.ticket.id, approved: true, ownerId: 99 }), false, 'altra finestra ignorata');
  assert.equal(item.broker.decide({ ticketId: item.ticket.id, approved: true, ownerId: 7 }), true);
  assert.equal(await pending, true);
  assert.deepEqual(item.published.at(-1), { type: 'approval-settled', ticketId: item.ticket.id, approved: true });
  assert.equal(item.broker.decide({ ticketId: item.ticket.id, approved: true, ownerId: 7 }), false, 'monouso');
  assert.equal(item.broker.size, 0);
});

test('solo approved === true autorizza', async () => {
  const item = harness();
  const pending = item.request();
  item.broker.decide({ ticketId: item.ticket.id, approved: 'true', ownerId: 7 });
  assert.equal(await pending, false);
});

test('scadenza, annullamento e chiusura della finestra rifiutano', async () => {
  const expired = harness();
  const first = expired.request();
  assert.ok(expired.timers[0].ms <= 300_000);
  expired.timers[0].fn();
  assert.equal(await first, false);

  const aborted = harness();
  const controller = new AbortController();
  const second = aborted.request({ signal: controller.signal });
  controller.abort();
  assert.equal(await second, false);

  const closed = harness();
  const third = closed.request();
  closed.broker.dropOwner(7);
  assert.equal(await third, false);
});

test('revisione impossibile o turno già annullato: rifiuto immediato senza pubblicare', async () => {
  const item = harness();
  assert.equal(await item.request({ review: () => { throw new Error('scaduta'); } }), false);
  const controller = new AbortController(); controller.abort();
  assert.equal(await item.request({ signal: controller.signal }), false);
  assert.equal(item.published.length, 0);
});

test('prepare: gira solo per il proprietario; vuoto diventa rifiuto, errore lascia aperta la richiesta', async () => {
  const item = harness();
  const pending = item.request();
  let calls = 0;
  assert.equal(item.broker.decide({ ticketId: item.ticket.id, approved: true, ownerId: 99, prepare: () => { calls += 1; } }), false);
  assert.equal(calls, 0, 'altra finestra: nessuna preparazione');
  assert.throws(() => item.broker.decide({ ticketId: item.ticket.id, approved: true, ownerId: 7, prepare: () => { throw new Error('cambiato'); } }), /cambiato/);
  assert.equal(item.broker.size, 1, 'richiesta ancora aperta');
  assert.equal(item.broker.decide({ ticketId: item.ticket.id, approved: true, ownerId: 7, prepare: () => ({ empty: false, applied: 1, total: 3 }) }), true);
  assert.equal(await pending, true);
  assert.deepEqual(item.published.at(-1), { type: 'approval-settled', ticketId: item.ticket.id, approved: true, applied: 1, total: 3 });
  const second = harness();
  const empty = second.request();
  second.broker.decide({ ticketId: second.ticket.id, approved: true, ownerId: 7, prepare: () => ({ empty: true }) });
  assert.equal(await empty, false, 'nulla da scrivere: rifiuto');
});