/**
 * @module tests/clipboard-share
 * @description Appunti tra PC e telefono: solo testo, solo su richiesta firmata, mai ciò che è marcato come riservato.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClipboardShare, normalizeClipboardRequest, TEXT_LIMIT } = require('../src/infrastructure/windows/clipboard-share');

function fake(text, formats = {}) {
  // Stessa forma asincrona degli appunti di Electron 45, con i formati di Windows sotto il loro prefisso.
  const native = Object.fromEntries(Object.entries(formats).map(([name, value]) => [`electron application/osclipboard;format="${name}"`, value]));
  const board = {
    text, has: async (name) => name in native, readText: async () => board.text, writeText: async (value) => { board.text = value; },
    read: async () => [{ types: Object.keys(native), getType: async (name) => new Blob([native[name]]) }]
  };
  return board;
}

test('legge e scrive solo testo entro il limite', async () => {
  const board = fake('ciao\r\nmondo\u0007');
  const share = createClipboardShare({ clipboard: board });
  assert.deepEqual(await share.execute({ op: 'read' }), { ok: true, text: 'ciao\nmondo' });
  assert.deepEqual(await share.execute({ op: 'write', text: 'dal telefono' }), { ok: true });
  assert.equal(board.text, 'dal telefono');
  assert.deepEqual(await createClipboardShare({ clipboard: fake('  ') }).execute({ op: 'read' }), { ok: false, reason: 'empty' });
  assert.deepEqual(await createClipboardShare({ clipboard: fake('x'.repeat(TEXT_LIMIT + 1)) }).execute({ op: 'read' }), { ok: false, reason: 'long' });
  for (const value of [{ op: 'shell' }, {}, { op: 'write' }, { op: 'write', text: 5 }, { op: 'write', text: 'x'.repeat(TEXT_LIMIT + 1) }]) assert.throws(() => normalizeClipboardRequest(value), { status: 400 });
});

test('una password copiata da un gestore non lascia il PC', async () => {
  for (const formats of [{ ExcludeClipboardContentFromMonitorProcessing: Buffer.alloc(0) }, { CanIncludeInClipboardHistory: Buffer.alloc(4) }]) {
    assert.deepEqual(await createClipboardShare({ clipboard: fake('segreta', formats) }).execute({ op: 'read' }), { ok: false, reason: 'reserved' });
  }
  assert.equal((await createClipboardShare({ clipboard: fake('normale', { CanIncludeInClipboardHistory: Buffer.from([1, 0, 0, 0]) }) }).execute({ op: 'read' })).ok, true);
});

test('la rotta pretende la firma e non scrive mai il testo nel registro', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/remote/remote-session-gateway.js'), 'utf8');
  const route = source.slice(source.indexOf("'/api/clipboard'"), source.indexOf("'/api/system/energy'"));
  assert.ok(route.indexOf("verifySensitiveDevice(device, 'clipboard'") < route.indexOf('this.clipboardExecutor({'));
  assert.doesNotMatch(route.match(/securityEvents\.append\([^\n]*/)[0], /text|result/);
});
