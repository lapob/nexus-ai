const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkSyntax, checkNote, findTestScript } = require('../src/agents/syntax-check');

test('sintassi corretta: CommonJS, modulo ES, TypeScript con enum e JSON passano', async () => {
  const result = await checkSyntax([
    { path: 'a.js', content: 'const a = 1;\nmodule.exports = a;' },
    { path: 'b.mjs', content: 'import x from "y";\nexport const a = await Promise.resolve(import.meta.url);' },
    { path: 'c.js', content: 'export default function f() { return 1; }' },
    { path: 'd.ts', content: 'enum C { A }\nconst n: number = 2;\nexport { n, C };' },
    { path: 'e.json', content: '{ "a": 1 }' },
    { path: 'f.cjs', content: '#!/usr/bin/env node\nreturn 1;' }
  ]);
  assert.deepEqual(result, { status: 'passed', checked: 6, errors: [] });
});

test('errori di sintassi con file e riga, anche nei moduli ES e in TypeScript', async () => {
  const result = await checkSyntax([
    { path: 'src/b.mjs', content: 'import x from "y";\nexport const a = ;' },
    { path: 'c.js', content: 'export default function f() {\n  return (1;\n}' },
    { path: 'e.ts', content: 'const ok = 1;\nconst n: number = ;' },
    { path: 'f.json', content: '{\n  "a": 1,\n}' }
  ]);
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.errors.map((error) => [error.file, error.line]).sort(), [['c.js', 2], ['e.ts', 2], ['f.json', 3], ['src/b.mjs', 2]]);
});

test('nessuna esecuzione: un ciclo infinito o un effetto collaterale non partono', async () => {
  const marker = path.join(os.tmpdir(), `nexus-syntax-${process.pid}.txt`);
  const started = Date.now();
  const result = await checkSyntax([
    { path: 'loop.js', content: 'while (true) {}' },
    { path: 'side.js', content: `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x');` }
  ]);
  assert.equal(result.status, 'passed');
  assert.equal(fs.existsSync(marker), false);
  assert.ok(Date.now() - started < 3_000);
});

test('file non analizzabili e verifica vuota sono saltati', async () => {
  assert.deepEqual(await checkSyntax([{ path: 'a.css', content: 'a{' }, { path: 'b.md', content: '#' }]), { status: 'skipped', checked: 0, errors: [] });
  assert.deepEqual(await checkSyntax([]), { status: 'skipped', checked: 0, errors: [] });
});

test('script di test più vicino, cercato solo dentro lo spazio di lavoro', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-tests-'));
  try {
    fs.mkdirSync(path.join(root, 'app', 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }));
    fs.writeFileSync(path.join(root, 'app', 'package.json'), JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1', lint: 'eslint .' } }));
    assert.deepEqual(findTestScript([path.join(root, 'app', 'src', 'x.js')], root), { script: 'lint', cwd: 'app' });
    assert.deepEqual(findTestScript([path.join(root, 'y.js')], root), { script: 'test', cwd: '.' });
    assert.equal(findTestScript([path.join(root, 'y.js')], path.join(root, 'app')), null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('nota per l agente: solo fatti, senza istruzioni (i risultati degli strumenti non sono fidati)', () => {
  assert.match(checkNote({ status: 'failed', checked: 1, errors: [{ file: 'a.js', line: 3, message: 'Unexpected token' }] }, null), /errore di sintassi in a\.js riga 3: Unexpected token\. Il file è stato scritto con l’errore\./);
  assert.match(checkNote({ status: 'passed', checked: 2, errors: [] }, { script: 'test', cwd: 'app' }), /sintassi corretta in 2 file\. Script di test del progetto: npm run test \(cartella app\)\./);
  assert.equal(checkNote({ status: 'skipped', checked: 0, errors: [] }, null), '');
});
