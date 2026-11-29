/**
 * @module tests/csp-report
 * @description Rapporti CSP: ripuliti (niente query, niente estensioni), limitati, registrati come info; le
 * sessioni ospite scadute vengono tolte dalla memoria dalla pulizia periodica.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCspReports, cspReportDetail, cspReportDirectives, CSP_REPORT_PATH, MAX_REPORT_BYTES } = require('../src/remote/csp-report');
const { webAppCsp } = require('../src/remote/public-web-app');
const { RemoteSessionGateway } = require('../src/remote/remote-session-gateway');

// #region Parsing

test('report-uri classico: direttiva, origine bloccata e solo il percorso della pagina', () => {
  const body = JSON.stringify({ 'csp-report': {
    'document-uri': 'https://ai.nexusnxs.com/chat?q=testo%20privato#frammento',
    'effective-directive': 'script-src-elem', 'blocked-uri': 'https://evil.example/x.js?token=abc', disposition: 'enforce'
  } });
  const [report] = parseCspReports(Buffer.from(body));
  assert.deepEqual({ ...report }, { directive: 'script-src-elem', blocked: 'https://evil.example', document: '/chat', enforced: true });
  const detail = cspReportDetail(report);
  assert.doesNotMatch(detail, /privato|token|frammento/);
  assert.equal(detail, 'script-src-elem · https://evil.example · /chat');
});

test('Reporting API: solo csp-violation, parole chiave del browser conservate, massimo tre', () => {
  const entry = (blocked) => ({ type: 'csp-violation', url: 'https://ai.nexusnxs.com/', body: { effectiveDirective: 'script-src', blockedURL: blocked, documentURL: 'https://ai.nexusnxs.com/' } });
  const reports = parseCspReports(JSON.stringify([
    { type: 'deprecation', body: {} }, entry('inline'), entry('eval'), entry('https://a.example/1'), entry('https://b.example/2')
  ]));
  assert.deepEqual(reports.map((report) => report.blocked), ['inline', 'eval', 'https://a.example']);
});

test('le estensioni del browser sono rumore e vengono scartate', () => {
  for (const blocked of ['chrome-extension://abc/inject.js', 'moz-extension://x/y', 'safari-web-extension://z']) {
    assert.deepEqual(parseCspReports(JSON.stringify({ 'csp-report': { 'blocked-uri': blocked, 'effective-directive': 'script-src' } })), []);
  }
});

test('corpo illeggibile, troppo grande o di forma inattesa: nessun rapporto, mai un errore', () => {
  assert.deepEqual(parseCspReports('non json'), []);
  assert.deepEqual(parseCspReports(''), []);
  assert.deepEqual(parseCspReports(JSON.stringify({ altro: 1 })), []);
  assert.deepEqual(parseCspReports('x'.repeat(MAX_REPORT_BYTES + 1)), []);
  const [odd] = parseCspReports(JSON.stringify({ 'csp-report': { 'effective-directive': '<script>alert(1)</script>', 'blocked-uri': 'javascript:alert(1)', 'document-uri': 'nonurl' } }));
  assert.deepEqual({ ...odd }, { directive: 'sconosciuta', blocked: 'javascript', document: '/', enforced: true });
});

test('la CSP della web app dichiara il punto di raccolta', () => {
  assert.equal(CSP_REPORT_PATH, '/api/csp-report');
  assert.ok(webAppCsp('n').endsWith(cspReportDirectives()));
  assert.match(webAppCsp('n'), /report-uri \/api\/csp-report; report-to csp$/);
});

// #endregion

// #region Gateway

function gatewayHarness() {
  const events = [];
  const gateway = Object.create(RemoteSessionGateway.prototype);
  gateway.guestSessions = new Map();
  gateway.guestBootstrapBuckets = new Map();
  gateway.cspViolations = 0;
  gateway.securityEvents = { append: (type, detail) => events.push({ type, ...detail }) };
  gateway.trustPublicCloudflare = false;
  gateway.deviceRequestContexts = new WeakMap();
  gateway.assertServing = () => {};
  return { gateway, events };
}

function fakeRequest(body, address = '203.0.113.7') {
  const chunks = [Buffer.from(body)];
  return {
    method: 'POST', url: CSP_REPORT_PATH, headers: { host: 'ai.nexusnxs.com', 'content-type': 'application/csp-report' },
    socket: { remoteAddress: address }, resume() {},
    async *[Symbol.asyncIterator]() { yield* chunks; }
  };
}

function fakeResponse() {
  return { status: 0, headers: {}, writeHead(status, headers) { this.status = status; this.headers = headers; }, end() { this.ended = true; } };
}

test('POST /api/csp-report registra una violazione info e risponde 204; oltre il limite non registra', async () => {
  const { gateway, events } = gatewayHarness();
  gateway.disposed = false; gateway.stopping = false;
  const body = JSON.stringify({ 'csp-report': { 'effective-directive': 'script-src', 'blocked-uri': 'https://evil.example/a.js', 'document-uri': 'https://ai.nexusnxs.com/?q=x' } });
  const response = fakeResponse();
  await gateway.handle(fakeRequest(body), response, { publicIngress: true });
  assert.equal(response.status, 204);
  assert.deepEqual(events.map(({ type, severity, detail }) => [type, severity, detail]), [['csp.violation', 'info', 'script-src · https://evil.example · /']]);
  for (let index = 0; index < 20; index += 1) await gateway.handle(fakeRequest(body), fakeResponse(), { publicIngress: true });
  assert.equal(events.length, 12, 'massimo 12 rapporti al minuto per indirizzo');
});

test('la pulizia toglie le sessioni ospite scadute, non quelle valide o impegnate', () => {
  const { gateway } = gatewayHarness();
  const now = Date.now();
  gateway.guestSessions.set('scaduta', { expiresAt: now - 1 });
  gateway.guestSessions.set('scaduta-attiva', { expiresAt: now - 1, inFlight: true });
  gateway.guestSessions.set('valida', { expiresAt: now + 60_000 });
  assert.equal(gateway.sweepGuestSessions(now), 1);
  assert.deepEqual([...gateway.guestSessions.keys()], ['scaduta-attiva', 'valida']);
});

// #endregion
