/**
 * @module tests/power-price
 * @description Prezzo della corrente: formula della bolletta, tabella ARERA, medie mensili e tenuta senza rete.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { createPowerPrice, homePrice, marketAverages, parseArera } = require('../src/infrastructure/windows/power-price');

/** Un xlsx minimo: due file compressi e l'indice. */
function xlsx(files) {
  const bodies = [], index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = zlib.deflateRawSync(text), local = Buffer.alloc(30 + name.length), entry = Buffer.alloc(46 + name.length);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(name.length, 26); local.write(name, 30);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(at, 42); entry.write(name, 46);
    bodies.push(local, data); index.push(entry); at += local.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(index.length, 10); end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, ...index, end]);
}
/** Un giorno di prezzi orari per ogni mese indicato. */
const prices = (months) => {
  const body = { unit: 'EUR / MWh', unix_seconds: [], price: [] };
  for (const [month, value] of Object.entries(months)) for (let hour = 0; hour < 24; hour += 1) { body.unix_seconds.push(new Date(2026, month - 1, 5, hour).getTime() / 1_000); body.price.push(value); }
  return body;
};
const table = xlsx({
  'xl/sharedStrings.xml': '<sst><si><t>II 2026</t></si><si><t>nota</t></si></sst>',
  'xl/worksheets/sheet2.xml': '<row r="17"><c r="A17" t="s"><v>0</v></c><c r="B17" s="1"><v>18.05</v></c><c r="C17"><v>6.18</v></c><c r="D17"><v>3.03</v></c><c r="E17"><v>2.98</v></c></row><row r="18"><c r="A18" t="s"><v>1</v></c><c r="B18"><v>9</v></c></row>'
});

test('la tabella ufficiale si legge dal foglio e le righe estranee si saltano', () => {
  assert.deepEqual(parseArera(table), { '2026-2': { energy: 18.05, network: 6.18, charges: 3.03, taxes: 2.98 } });
  assert.deepEqual(parseArera(Buffer.from('<html>non è un foglio</html>')), {});
});

test('dalla borsa alla bolletta: perdite, servizi, rete, oneri, accisa e IVA', () => {
  assert.equal(homePrice(19, { network: 6.18, charges: 3.32 }), 38.7);
  assert.deepEqual(marketAverages(prices({ 11: 150, 12: 190 })), { '2026-11': 15, '2026-12': 19 });
  assert.deepEqual(marketAverages({ unit: 'EUR / MWh', unix_seconds: [1], price: [190] }), {});
  assert.deepEqual(marketAverages({ ...prices({ 12: 190 }), unit: 'altro' }), {});
});

test('un mese chiuso si legge una volta, quello in corso ogni sei ore; senza rete resta l’ultimo prezzo', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-price-')), asked = [];
  let at = new Date(2026, 11, 23, 12).getTime(), online = true;
  const fetchImpl = async (url) => {
    asked.push(url);
    if (!online) throw new Error('rete assente');
    const body = url.includes('arera') ? table : Buffer.from(JSON.stringify(prices({ 11: 150, 12: 190 })));
    return { ok: true, status: 200, arrayBuffer: async () => body };
  };
  const make = () => createPowerPrice({ filePath: path.join(root, 'price.json'), months: () => ['2026-11', '2026-12'], fetchImpl, now: () => at });
  try {
    const price = make();
    // Prima della rete: riferimento ARERA del trimestre, mai zero.
    assert.deepEqual([price.at('2026-12').cents, price.at('2026-12').source], [43.4, 'arera']);
    await price.refresh();
    assert.deepEqual([price.at('2026-12').cents, price.at('2026-11').cents, price.at().source], [38.7, 33.8, 'market']);
    assert.ok(asked[0].endsWith('start=2026-11-01&end=2026-12-23'));
    assert.equal(asked.length, 2);
    await price.refresh();
    assert.equal(asked.length, 2);
    online = false;
    at += 7 * 3_600_000;
    await price.refresh();
    assert.ok(asked.length === 4 && asked[2].endsWith('start=2026-12-01&end=2026-12-23') && asked[3].includes('smard.de'), 'fonte principale, poi la riserva');
    assert.equal(price.at('2026-12').cents, 38.7);
    // Fonte ferma per un giorno: le riprove si diradano invece di insistere ogni dieci minuti, poi si riparte.
    for (let step = 0; step < 144; step += 1) { at += 10 * 60_000; await price.refresh(); }
    assert.ok(asked.length > 14 && asked.length < 36, String(asked.length));
    online = true;
    at += 3 * 3_600_000;
    const before = asked.length;
    await price.refresh();
    assert.equal(asked.length, before + 1);
    await price.refresh();
    assert.equal(asked.length, before + 1);
    const again = make();
    again.start(); again.stop();
    assert.equal(again.at('2026-11').cents, 33.8);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('fonte principale ferma: gli stessi mesi arrivano da SMARD, senza chiedere settimane inutili', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-price-')), asked = [], hour = 3_600_000;
  const week = (month, day) => new Date(2026, month - 1, day).getTime();
  const weeks = [week(10, 5), week(11, 30), week(12, 7)];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (url.includes('energy-charts')) return { ok: false, status: 503 };
    let body = table;
    if (url.endsWith('index_hour.json')) body = Buffer.from(JSON.stringify({ timestamps: weeks }));
    else if (url.includes('smard.de')) {
      const start = Number(/_(\d+)\.json$/.exec(url)[1]);
      body = Buffer.from(JSON.stringify({ series: Array.from({ length: 48 }, (_, index) => [start + index * hour, index === 47 ? null : 190]) }));
    }
    return { ok: true, status: 200, arrayBuffer: async () => body };
  };
  try {
    const price = createPowerPrice({ filePath: path.join(root, 'price.json'), months: () => ['2026-12'], fetchImpl, now: () => new Date(2026, 11, 23, 12).getTime() });
    await price.refresh();
    assert.deepEqual([price.at('2026-12').cents, price.at('2026-12').source], [38.7, 'market']);
    assert.ok(!asked.some((url) => url.includes(String(weeks[0]))), 'ottobre non serve');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
