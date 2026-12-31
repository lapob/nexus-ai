const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/made-files.ts');
const part = async (blob, name) => { const { readPart, readZip } = await import('../web/src/zip.ts'); return readPart(readZip(new Uint8Array(await blob.arrayBuffer())), name); };

test('una cella diventa ciò che è: importo, percentuale, data, conto o semplice testo', async () => {
  const { readCell } = await import('../web/src/table-math.ts');
  for (const [raw, kind, value] of [['1.234,50 €', 'money', '1234.5'], ['€ 12', 'money', '12'], ['-3,5', 'number', '-3.5'], ['1.200', 'number', '1200'], ['1.25', 'number', '1.25'], ['22%', 'percent', '0.22'],
    ['**Affitto**', 'text', 'Affitto'], ['0123', 'text', '0123'], ['3 mele', 'text', '3 mele'], ['12/01/2026', 'date', '46034'], ['31/02/2026', 'text', '31/02/2026'],
    ['=SOMMA(B2:B9)', 'formula', 'SUM(B2:B9)'], ['=SE(B2>10;B2*2;0)', 'formula', 'IF(B2>10,B2*2,0)'], ['=B2*C2', 'formula', 'B2*C2']]) assert.deepEqual(readCell(raw), { kind, value }, raw);
  for (const raw of ['=WEBSERVICE("https://x.it")', '=HYPERLINK("https://x.it")', "=cmd|'/c calc'!A1"]) assert.equal(readCell(raw).kind, 'text', raw);
});

const TABLE = { kind: 'table', header: ['Voce', 'Euro'], align: ['left', 'right'], rows: [['Luce & gas', '80,50 €'], ['Affitto', '600 €'], ['Totale', '=SUM(B2:B3)']] };

test('il foglio Excel ha numeri veri, il totale come conto e un foglio per tabella', async () => {
  const { makeFile } = await load();
  const file = await makeFile('spese.xlsx', [{ kind: 'heading', level: 2, text: 'Spese: casa' }, TABLE, { kind: 'heading', level: 2, text: 'Spese: casa' }, TABLE]);
  const sheet = await part(file, 'xl/worksheets/sheet1.xml');
  assert.match(sheet, /Luce &amp; gas/);
  assert.match(sheet, /<c r="B2" s="2"><v>80\.5<\/v><\/c>/);
  assert.match(sheet, /<c r="B4" s="8"><f>SUM\(B2:B3\)<\/f><v>680\.5<\/v><\/c>/);
  assert.match(await part(file, 'xl/workbook.xml'), /name="Spese casa"[\s\S]*name="Spese casa 2"/);
  assert.equal(await makeFile('vuoto.xlsx', [{ kind: 'paragraph', text: 'Niente' }]), null);
  assert.equal((await (await makeFile('spese.csv', [TABLE])).text()).split('\r\n')[1], 'Luce & gas;80,50 €');
});

test('in chat al posto del conto si legge il risultato, scritto come la sua colonna', async () => {
  const { readableRows, solveTable } = await import('../web/src/table-math.ts');
  assert.deepEqual(readableRows([['Luce', '1.080,50 €'], ['Affitto', '600 €'], ['**Totale**', '**=SOMMA(B2:B3)**']])[2], ['**Totale**', '**1.680,50 €**']);
  assert.deepEqual(solveTable([['2', '3', '=A2*B2'], ['4', '5', '=A3*B3+C2'], ['', '', '=AVERAGE(C2:C3)*10%']]).map((row) => row[2]), [6, 26, 1.6]);
  assert.deepEqual(solveTable([['=B2', '=A2']]), [[0, 0]], 'un giro su sé stesso si ferma');
  assert.equal(readableRows([['=VLOOKUP(1,A2:B3,2)']])[0][0], '=VLOOKUP(1,A2:B3,2)');
});

test('il documento Word tiene titoli, elenchi, tabelle e collegamenti, non la premessa della chat', async () => {
  const { makeFile } = await load();
  const file = await makeFile('lettera.docx', [{ kind: 'paragraph', text: 'Ecco il documento:' }, { kind: 'heading', level: 2, text: 'Disdetta' }, { kind: 'paragraph', text: 'Vedi **subito** il [sito](https://example.org/a?b=1&c=2) <qui>.' },
    { kind: 'list', ordered: true, start: 1, items: [{ text: 'uno', checked: null }, { text: 'due', checked: null }] }, TABLE]);
  const body = await part(file, 'word/document.xml');
  assert.doesNotMatch(body, /Ecco il documento/);
  assert.match(body, /<w:pStyle w:val="Title"\/>[\s\S]*Disdetta/);
  assert.match(body, /<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">subito/);
  assert.match(body, /&lt;qui&gt;/);
  assert.match(body, /<w:numId w:val="2"\/>/);
  assert.match(await part(file, 'word/_rels/document.xml.rels'), /Target="https:\/\/example\.org\/a\?b=1&amp;c=2" TargetMode="External"/);
});