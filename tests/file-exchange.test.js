/**
 * @module tests/file-exchange
 * @description Scambio file: nomi sicuri, blocchi con ripresa, nessuna sovrascrittura, solo la cartella dedicata.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createFileExchange, safeFileName } = require('../src/remote/file-exchange');

// #region Nomi

test('i nomi perdono percorsi, caratteri vietati e nomi riservati', () => {
  assert.equal(safeFileName('..\\..\\Windows\\System32\\hosts'), 'hosts');
  assert.equal(safeFileName('/etc/passwd'), 'passwd');
  assert.equal(safeFileName('foto: "mare".jpg'), 'foto mare.jpg');
  assert.equal(safeFileName('con.txt'), '_con.txt');
  assert.equal(safeFileName('...'), 'File');
  assert.equal(safeFileName('a.txt:nascosto'), 'a.txtnascosto');
  assert.equal(safeFileName('fattura\u202Efdp.exe'), 'fatturafdp.exe');
  assert.ok(safeFileName(`${'x'.repeat(400)}.pdf`).endsWith('.pdf'));
});

// #endregion

// #region Trasferimenti

function lab(options = {}) {
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), 'nxs-files-'));
  return { downloads, inbox: path.join(downloads, 'NexusNXS'), exchange: createFileExchange({ downloads, freeBytes: async () => 1e12, ...options }) };
}
const send = async function* (...parts) { for (const part of parts) yield Buffer.from(part); };

test('un file arriva a blocchi, riprende dopo un’interruzione e non sovrascrive', async () => {
  const { inbox, exchange } = lab();
  for (const expected of ['nota.txt', 'nota (2).txt']) {
    const { id } = await exchange.begin({ deviceId: 'tel', name: 'nota.txt', size: 10 });
    assert.equal((await exchange.append({ deviceId: 'tel', id, offset: 0, stream: send('cia', 'o ') })).received, 5);
    await assert.rejects(exchange.append({ deviceId: 'tel', id, offset: 5, stream: (async function* () { yield Buffer.from('mo'); throw new Error('rete caduta'); }()) }));
    assert.equal((await exchange.append({ deviceId: 'tel', id, offset: 7, stream: send('x') })).received, 5, 'dice da dove ripartire');
    const done = await exchange.append({ deviceId: 'tel', id, offset: 5, stream: send('mondo') });
    assert.equal(done.name, expected);
    assert.deepEqual(await exchange.append({ deviceId: 'tel', id, offset: 5, stream: send('mondo') }), done, 'risposta finale persa: si ritrova');
    assert.equal(fs.readFileSync(path.join(inbox, expected), 'utf8'), 'ciao mondo');
  }
  assert.deepEqual(fs.readdirSync(inbox).sort(), ['nota (2).txt', 'nota.txt']);
});

test('dimensioni false, dispositivi altrui e disco pieno vengono rifiutati', async () => {
  const { exchange } = lab();
  const { id } = await exchange.begin({ deviceId: 'tel', name: 'a.bin', size: 3 });
  await assert.rejects(exchange.append({ deviceId: 'altro', id, offset: 0, stream: send('abc') }), { status: 404 });
  await assert.rejects(exchange.append({ deviceId: 'tel', id, offset: 0, stream: send('abcd') }), { status: 413 });
  exchange.cancel({ deviceId: 'tel', id });
  await assert.rejects(exchange.append({ deviceId: 'tel', id, offset: 0, stream: send('abc') }), { status: 404 });
  await assert.rejects(exchange.begin({ deviceId: 'tel', name: 'a', size: 9 * 1024 ** 3 }), { status: 413 });
  await assert.rejects(exchange.begin({ deviceId: 'tel', name: 'a', size: -1 }), { status: 400 });
  await assert.rejects(lab({ freeBytes: async () => 1e9 }).exchange.begin({ deviceId: 'tel', name: 'a', size: 10 }), { status: 507 });
});

test('il telefono vede solo «Per il telefono» e i resti di invii interrotti spariscono all’avvio', async () => {
  const { downloads, inbox, exchange } = lab();
  fs.mkdirSync(path.join(inbox, 'Per il telefono'), { recursive: true });
  fs.writeFileSync(path.join(downloads, 'privato.txt'), 'no');
  fs.writeFileSync(path.join(inbox, 'ricevuto.txt'), 'no');
  fs.writeFileSync(path.join(inbox, 'Per il telefono', 'biglietto.pdf'), 'si');
  const { files } = exchange.list();
  assert.deepEqual(files.map((file) => file.name), ['biglietto.pdf']);
  let text = '';
  for await (const chunk of exchange.open(files[0].id).stream) text += chunk;
  assert.equal(text, 'si');
  for (const id of ['../ricevuto.txt', 'biglietto.pdf', '']) assert.throws(() => exchange.open(id), { status: 404 });
  await exchange.begin({ deviceId: 'tel', name: 'a', size: 5 });
  createFileExchange({ downloads }).clean();
  assert.equal(fs.readdirSync(inbox).some((name) => name.endsWith('.parte')), false);
});

test('nessuna cartella vuota nei Download: né guardando l’elenco, né annullando, né con i documenti del server', async () => {
  const { downloads, inbox, exchange } = lab();
  assert.deepEqual(exchange.list().files, []);
  const { id } = await exchange.begin({ deviceId: 'tel', name: 'a', size: 5 });
  exchange.cancel({ deviceId: 'tel', id });
  const report = exchange.publish('Consumi.html', '<p>è</p>');
  assert.deepEqual(exchange.list().files.map((file) => file.id), [report.id]);
  const parts = [];
  for await (const chunk of exchange.open(report.id).stream) parts.push(chunk);
  assert.equal(Buffer.concat(parts).toString(), '<p>è</p>');
  assert.equal(Buffer.concat(parts).length, report.size);
  assert.deepEqual(fs.readdirSync(downloads), []);
  // La cartella lasciata vuota dalle versioni precedenti sparisce all'avvio.
  fs.mkdirSync(path.join(inbox, 'Per il telefono'), { recursive: true });
  createFileExchange({ downloads }).clean();
  assert.deepEqual(fs.readdirSync(downloads), []);
});

// #endregion
