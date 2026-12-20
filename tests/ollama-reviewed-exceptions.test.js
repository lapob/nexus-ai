const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { auditOllamaRuntime, auditOllamaRuntimeAsync, createScanMemo, loadReviewedExceptions, packageLinked, REVIEWED_EXCEPTIONS_PATH } = require('../src/ai/ollama-runtime-security');

const FINDING = { vulnerability: { id: 'GO-2026-6860', severity: 'High' }, artifact: { name: 'golang.org/x/net', version: 'v0.61.0' } };

function runner(findings) {
  return (command, args) => {
    if (command === 'powershell.exe') return { status: 0, stdout: JSON.stringify({ Status: 'Valid', Signer: 'CN=Ollama Inc.' }), stderr: '' };
    if (command === 'grype') return { status: 0, stdout: JSON.stringify({ matches: findings }), stderr: '' };
    if (args?.[0] === '--version') return { status: 0, stdout: 'ollama version is 0.40.9', stderr: '' };
    return { status: 1, stdout: '', stderr: 'unexpected' };
  };
}

function fixture(t, content) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-exception-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const executable = path.join(root, 'ollama.exe');
  fs.writeFileSync(executable, content);
  return { executable, sha256: crypto.createHash('sha256').update(content).digest('hex') };
}

function exception(overrides = {}) {
  return {
    advisory: 'GO-2026-6860', aliases: ['CVE-2026-78661'], severity: 'high', module: 'golang.org/x/net', moduleVersion: 'v0.61.0',
    vulnerablePackages: ['golang.org/x/net/html'], reviewedMs: Date.parse('2026-11-07T00:00:00Z'), expiresMs: Date.parse('2026-12-07T23:59:59Z'),
    expiresAt: '2026-12-07', ...overrides
  };
}

const NOW = Date.parse('2026-11-08T12:00:00Z');
const options = (sha256, overrides = {}) => ({ platform: 'win32', usage: 'distribution', runProcess: runner([FINDING]), now: NOW,
  reviewedExceptions: [exception({ runtimeSha256: sha256 })], ...overrides });

test('eccezione esatta: High esonerato solo se il pacchetto vulnerabile non è nel binario', (t) => {
  const { executable, sha256 } = fixture(t, 'golang.org/x/net/http2.(*Framer) golang.org/x/net/idna.ToASCII');
  const result = auditOllamaRuntime(executable, options(sha256));
  assert.equal(result.blockingFindings, 0);
  assert.equal(result.waivedFindings, 1);
  assert.equal(result.warnings[0].code, 'OLLAMA_REVIEWED_EXCEPTION');
});

test('ogni variazione rispetto all’eccezione resta bloccata (fail-closed)', (t) => {
  const { executable, sha256 } = fixture(t, 'golang.org/x/net/http2.(*Framer)');
  const blocked = (overrides) => assert.throws(() => auditOllamaRuntime(executable, { ...options(sha256), ...overrides }), { code: 'OLLAMA_RUNTIME_VULNERABLE' });
  blocked({ reviewedExceptions: [exception({ runtimeSha256: 'f'.repeat(64) })] });
  blocked({ now: Date.parse('2026-12-09T00:00:00Z') });
  blocked({ reviewedExceptions: [exception({ runtimeSha256: sha256, moduleVersion: 'v0.60.0' })] });
  blocked({ reviewedExceptions: [] });
  blocked({ runProcess: runner([{ ...FINDING, vulnerability: { id: 'GO-2026-6860', severity: 'Critical' } }]) });
  blocked({ runProcess: runner([FINDING, { vulnerability: { id: 'GO-2026-9999', severity: 'High' }, artifact: { name: 'golang.org/x/net', version: 'v0.61.0' } }]) });
});

test('se il pacchetto vulnerabile è compilato nel binario l’eccezione non vale', (t) => {
  const { executable, sha256 } = fixture(t, 'runtime golang.org/x/net/html.Parse golang.org/x/net/http2.(*Framer)');
  assert.throws(() => auditOllamaRuntime(executable, options(sha256)), { code: 'OLLAMA_RUNTIME_VULNERABLE' });
});

test('anche il percorso asincrono del server applica controllo dei simboli ed eccezione', async (t) => {
  const { executable, sha256 } = fixture(t, 'golang.org/x/net/http2.(*Framer)');
  const run = runner([FINDING]);
  const stages = [];
  const result = await auditOllamaRuntimeAsync(executable, { ...options(sha256), runProcess: async (...args) => run(...args), onStage: ({ stage }) => stages.push(stage) });
  assert.equal(result.waivedFindings, 1);
  assert.ok(stages.includes('reachability'));
});

test('file eccezioni: schema stretto, scadenza ≤ 30 giorni, mai Critical', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-exception-file-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (exceptions) => { const file = path.join(root, `${crypto.randomUUID()}.json`); fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, exceptions })); return file; };
  const valid = { advisory: 'GO-2026-6860', severity: 'high', module: 'golang.org/x/net', moduleVersion: 'v0.61.0', vulnerablePackages: ['golang.org/x/net/html'],
    runtimeSha256: 'a'.repeat(64), reviewedAt: '2026-11-07', expiresAt: '2026-12-07', evidence: 'Pacchetto html assente dal binario, verificato sui simboli Go.' };
  assert.equal(loadReviewedExceptions(write([valid])).length, 1);
  assert.deepEqual(loadReviewedExceptions(path.join(root, 'missing.json')), []);
  for (const bad of [{ expiresAt: '2027-01-30' }, { severity: 'critical' }, { vulnerablePackages: ['other/module'] }, { evidence: 'breve' }, { runtimeSha256: 'xyz' }]) {
    assert.throws(() => loadReviewedExceptions(write([{ ...valid, ...bad }])), { code: 'OLLAMA_EXCEPTIONS_INVALID' });
  }
  const broken = path.join(root, 'broken.json'); fs.writeFileSync(broken, '{');
  assert.throws(() => loadReviewedExceptions(broken), { code: 'OLLAMA_EXCEPTIONS_INVALID' });
});

test('rischio accettato dal proprietario: vale solo su loopback, a scadenza, mai Critical né altro binario', (t) => {
  const { executable, sha256 } = fixture(t, 'runtime golang.org/x/net/html.Parse net/http.(*Server)');
  const owner = (overrides = {}) => exception({ runtimeSha256: sha256, basis: 'owner-accepted-loopback', vulnerablePackages: undefined, ...overrides });
  // Codice vulnerabile presente: l'eccezione ordinaria non basterebbe, quella del proprietario sì, ma solo su loopback.
  const result = auditOllamaRuntime(executable, { ...options(sha256), reviewedExceptions: [owner()], host: '127.0.0.1' });
  assert.equal(result.blockingFindings, 0);
  assert.equal(result.waivedFindings, 1);
  assert.match(result.warnings[0].message, /proprietario/);
  const blocked = (overrides) => assert.throws(() => auditOllamaRuntime(executable, { ...options(sha256), reviewedExceptions: [owner()], host: '127.0.0.1', ...overrides }), { code: 'OLLAMA_RUNTIME_VULNERABLE' });
  blocked({ host: '0.0.0.0' });
  blocked({ host: '' });
  blocked({ now: Date.parse('2026-12-09T00:00:00Z') });
  blocked({ reviewedExceptions: [owner({ runtimeSha256: 'f'.repeat(64) })] });
  blocked({ runProcess: runner([{ ...FINDING, vulnerability: { id: 'GO-2026-6860', severity: 'Critical' } }]) });
  blocked({ runProcess: runner([FINDING, { vulnerability: { id: 'GO-2026-9999', severity: 'High' }, artifact: { name: 'stdlib', version: 'go1.26.11' } }]) });
});

test('file eccezioni del proprietario: approvazione datata, 30 giorni, versione Go ammessa', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-exception-owner-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (exceptions) => { const file = path.join(root, `${crypto.randomUUID()}.json`); fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, exceptions })); return file; };
  const valid = { advisory: 'GO-2026-7037', severity: 'high', module: 'stdlib', moduleVersion: 'go1.26.11', basis: 'owner-accepted-loopback',
    runtimeSha256: 'a'.repeat(64), reviewedAt: '2026-12-16', expiresAt: '2027-01-15', ownerApprovedAt: '2026-12-16',
    ownerApproval: 'Scelta del proprietario in chat per 30 giorni.', evidence: 'Nessuna release corretta; runtime solo su 127.0.0.1 con porta per sessione.' };
  assert.equal(loadReviewedExceptions(write([valid])).length, 1);
  for (const bad of [{ ownerApprovedAt: undefined }, { ownerApprovedAt: '2026-12-17' }, { ownerApproval: 'ok' }, { expiresAt: '2027-01-20' }, { severity: 'critical' }, { basis: 'altro' }]) {
    assert.throws(() => loadReviewedExceptions(write([{ ...valid, ...bad }])), { code: 'OLLAMA_EXCEPTIONS_INVALID' });
  }
});

test('il file di policy del repository è valido e non conserva eccezioni superate', () => {
  const entries = loadReviewedExceptions(REVIEWED_EXCEPTIONS_PATH);
  // 18/12/2026: Ollama 0.40.24 (Go 1.26.12, x/net 0.64.0) chiude GO-2026-7051/7052/7037; l'eccezione del 16/12 è rimossa.
  assert.deepEqual(entries, []);
  assert.equal(packageLinked('x golang.org/x/net/html.Parse', 'golang.org/x/net/html'), true);
  assert.equal(packageLinked('x golang.org/x/net/http2.Framer', 'golang.org/x/net/html'), false);
});

test('accensione rapida: la scansione dello stesso binario si riusa, ma firma, eccezioni e identità si ricontrollano', async (t) => {
  const { executable, sha256 } = fixture(t, 'golang.org/x/net/http2.(*Framer)');
  let clock = NOW;
  const memo = createScanMemo({ ttlMs: 60_000, now: () => clock });
  const calls = [];
  const base = runner([FINDING]);
  const run = async (command, args) => { calls.push(command); return base(command, args); };
  const first = await auditOllamaRuntimeAsync(executable, { ...options(sha256), runProcess: run, scanMemo: memo });
  assert.equal(first.scanReused, false);
  assert.equal(calls.filter((command) => command === 'grype').length, 1);
  assert.ok(memo.freshUntil() > clock);
  calls.length = 0;
  const second = await auditOllamaRuntimeAsync(executable, { ...options(sha256), runProcess: run, scanMemo: memo });
  assert.deepEqual([second.scanReused, second.waivedFindings], [true, 1]);
  assert.deepEqual(calls.filter((command) => command === 'grype'), [], 'scansione riusata');
  assert.ok(calls.includes('powershell.exe'), 'la firma si verifica sempre');
  // L'eccezione scaduta blocca anche con la scansione in memoria: le scadenze si valutano a ogni avvio.
  await assert.rejects(auditOllamaRuntimeAsync(executable, { ...options(sha256), runProcess: run, scanMemo: memo, now: Date.parse('2026-12-09T00:00:00Z') }), { code: 'OLLAMA_RUNTIME_VULNERABLE' });
  // Binario cambiato: impronta diversa, la memoria non vale e Grype rigira.
  fs.writeFileSync(executable, 'golang.org/x/net/http2.(*Framer) altro');
  calls.length = 0;
  await assert.rejects(auditOllamaRuntimeAsync(executable, { ...options(sha256), runProcess: run, scanMemo: memo }), { code: 'OLLAMA_RUNTIME_VULNERABLE' });
  assert.equal(calls.filter((command) => command === 'grype').length, 1);
  // Scaduta la finestra: si riscansiona.
  clock += 61_000;
  assert.equal(memo.freshUntil(), 0);
});