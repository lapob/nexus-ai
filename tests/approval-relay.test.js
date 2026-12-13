const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApprovalBroker } = require('../src/agents/action-tools');
const { attachApprovalRelay, compactApproval, createApprovalRelay, STALE_MS } = require('../src/agents/approval-relay');

const ID = 'aaaabbbb-0000-4000-8000-000000000001';
const detail = (overrides = {}) => ({
  ticketId: ID, tool: 'write_files', label: 'Scrivi file', risk: 'medium', expiresAt: Date.now() + 120_000, text: 'contenuto intero che non deve uscire',
  files: [{ path: 'src/a.js', status: 'created', added: 30, removed: 0, hunks: [{ lines: Array.from({ length: 30 }, (_, index) => ({ kind: '+', text: `riga ${index}` })) }] }],
  ...overrides
});

function tempDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-relay-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

test('riassunto per il telefono: conteggi e poche righe, mai il testo completo', () => {
  const compact = compactApproval(detail());
  assert.equal(compact.files[0].lines.length, 10);
  assert.equal(compact.added, 30);
  assert.equal(JSON.stringify(compact).includes('contenuto intero'), false);
});

test('istantanea: scaduta o vecchia non si mostra; il rifiuto vale solo per richieste aperte', (t) => {
  let clock = 1_000_000;
  const relay = createApprovalRelay({ directory: tempDirectory(t), now: () => clock });
  relay.publish([detail({ expiresAt: clock + 60_000 })]);
  assert.equal(relay.snapshot().approvals.length, 1);
  assert.deepEqual(relay.requestDenial('aaaabbbb-0000-4000-8000-000000000999'), { status: 'not-found' });
  assert.throws(() => relay.requestDenial('../x'), /non valida/);
  assert.deepEqual(relay.requestDenial(ID), { status: 'requested' });
  assert.deepEqual(relay.takeDenials([ID]), [ID]);
  assert.deepEqual(relay.takeDenials([ID]), [], 'consumato una volta sola');
  clock += STALE_MS + 1;
  assert.equal(relay.snapshot().approvals.length, 0, 'finestra chiusa di colpo: nessuna richiesta fantasma');
});

test('broker + ponte: la richiesta appare, il telefono la rifiuta, la scheda si chiude come rifiutata', async (t) => {
  const relay = createApprovalRelay({ directory: tempDirectory(t) });
  const broker = createApprovalBroker();
  const timers = [];
  const link = attachApprovalRelay(broker, relay, { setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => {} });
  t.after(() => link.stop());
  const events = [];
  const decision = broker.request({ ticket: { id: ID, expiresAt: Date.now() + 120_000 }, ownerId: 1, publish: (event) => events.push(event), review: () => detail() });
  assert.equal(relay.snapshot().approvals[0].ticketId, ID);
  relay.requestDenial(ID);
  timers[0]();
  assert.equal(await decision, false);
  assert.deepEqual(events.at(-1), { type: 'approval-settled', ticketId: ID, approved: false, by: 'phone' });
  assert.equal(relay.snapshot().approvals.length, 0);
  assert.equal(broker.decide({ ticketId: ID, approved: true, ownerId: 1 }), false, 'dopo il rifiuto non si può più approvare');
});
