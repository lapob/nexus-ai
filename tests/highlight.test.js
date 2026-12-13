const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/highlight.ts');
const tokens = (segments) => segments.filter(([token]) => token).map(([token, value]) => `${token}:${value}`);

test('JavaScript: parole chiave, chiamate, stringhe, numeri e commenti', async () => {
  const { highlightLine, langOf } = await load();
  assert.equal(langOf('src/app.tsx'), 'js');
  const { segments } = highlightLine("const total = somma(2, 'tre') // nota", 'js');
  assert.deepEqual(tokens(segments), ['k:const', 'f:somma', 'n:2', "s:'tre'", 'c:// nota']);
  assert.equal(segments.map(([, value]) => value).join(''), "const total = somma(2, 'tre') // nota", 'il testo resta identico');
});

test('commento a blocco che attraversa più righe e stringhe con caratteri di escape', async () => {
  const { highlightLine } = await load();
  const first = highlightLine('let a = 1; /* inizio', 'js');
  assert.equal(first.state.block, true);
  const second = highlightLine('ancora */ return "a\\"b";', 'js', first.state);
  assert.deepEqual(tokens(second.segments), ['c:ancora */', 'k:return', 's:"a\\"b"']);
  assert.equal(second.state.block, false);
});

test('JSON, Python e PowerShell; testo semplice e righe enormi restano intatti', async () => {
  const { highlightLine, langOf } = await load();
  assert.deepEqual(tokens(highlightLine('  "nome": "Nexus", "attivo": true, "n": 3', 'json').segments), ['t:"nome"', 's:"Nexus"', 't:"attivo"', 'k:true', 't:"n"', 'n:3']);
  assert.deepEqual(tokens(highlightLine('def media(x): return None  # vuoto', 'py').segments), ['k:def', 'f:media', 'k:return', 'k:None', 'c:# vuoto']);
  assert.deepEqual(tokens(highlightLine('Foreach ($file in $files) { Write-Host $file }', 'ps').segments).slice(0, 3), ['k:Foreach', 't:$file', 'k:in']);
  assert.equal(langOf('LEGGIMI.md'), 'plain');
  assert.deepEqual(highlightLine('x'.repeat(3000), 'js').segments, [[null, 'x'.repeat(3000)]]);
});
