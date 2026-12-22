'use strict';

/**
 * Avviso di scadenza delle eccezioni di sicurezza del runtime AI: stato calcolato dalla policy,
 * evento opaco per NexusNXS Control al massimo una volta al giorno, nessun dettaglio verso il telefono.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { reviewedExceptionStatus, EXCEPTION_WARNING_DAYS } = require('../src/ai/ollama-runtime-security');
const { checkRuntimeSecurity, startRuntimeSecurityWatch } = require('../src/remote/runtime-security-watch');
const { DeviceNotificationHub, NOTIFICATION_KINDS } = require('../src/remote/device-notification-hub');

const root = path.resolve(__dirname, '..');
const DAY = 86_400_000;

function policyFile(t, exceptions) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-exceptions-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const filePath = path.join(directory, 'policy.json');
  fs.writeFileSync(filePath, typeof exceptions === 'string' ? exceptions : JSON.stringify({ schemaVersion: 1, exceptions }));
  return filePath;
}

function exception(reviewedAt, expiresAt) {
  return {
    advisory: 'GO-2026-1234', severity: 'high', module: 'golang.org/x/net', moduleVersion: 'v0.61.0',
    vulnerablePackages: ['golang.org/x/net/html'], runtimeSha256: 'a'.repeat(64), reviewedAt, expiresAt,
    evidence: 'Il pacchetto vulnerabile non è compilato nel binario: simboli assenti verificati.'
  };
}

test('stato eccezioni: nessuna, valida, in scadenza, scaduta, illeggibile', (t) => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  assert.equal(reviewedExceptionStatus({ filePath: policyFile(t, []), now }).state, 'none');
  const ok = reviewedExceptionStatus({ filePath: policyFile(t, [exception('2026-12-10', '2027-01-08')]), now });
  assert.equal(ok.state, 'ok');
  assert.equal(ok.daysLeft, 27);
  const expiring = reviewedExceptionStatus({ filePath: policyFile(t, [exception('2026-11-20', '2026-12-15')]), now });
  assert.deepEqual({ state: expiring.state, daysLeft: expiring.daysLeft, active: expiring.active }, { state: 'expiring', daysLeft: 3, active: 1 });
  const expired = reviewedExceptionStatus({ filePath: policyFile(t, [exception('2026-11-08', '2026-12-07')]), now });
  assert.deepEqual({ state: expired.state, expired: expired.expired }, { state: 'expired', expired: 1 });
  assert.equal(reviewedExceptionStatus({ filePath: policyFile(t, '{rotto'), now }).state, 'invalid');
  assert.equal(EXCEPTION_WARNING_DAYS, 7);
});

test('la policy del repository oggi non genera avvisi', () => {
  const status = reviewedExceptionStatus();
  assert.ok(['none', 'ok'].includes(status.state), `stato attuale: ${status.state}`);
});

test('controllo: un solo avviso al giorno per stato, nessun dettaglio nell’evento', () => {
  const hub = new DeviceNotificationHub();
  const warnings = [];
  const logger = { warn: (message) => warnings.push(message) };
  const memory = { lastKey: '' };
  const day = Date.parse('2026-12-12T08:00:00Z');
  const status = () => ({ state: 'expiring', daysLeft: 3 });
  const first = checkRuntimeSecurity({ status, hub, logger, now: day, memory });
  assert.equal(first.kind, 'runtime-security');
  assert.equal(first.link, 'nexusnxs-control://open/system');
  assert.deepEqual(Object.keys(first).sort(), ['createdAt', 'cursor', 'expiresAt', 'id', 'kind', 'link']);
  assert.equal(checkRuntimeSecurity({ status, hub, logger, now: day + 6 * 3_600_000, memory }), null, 'stesso giorno: niente doppioni');
  assert.ok(checkRuntimeSecurity({ status, hub, logger, now: day + DAY, memory }), 'giorno dopo: nuovo promemoria');
  assert.ok(checkRuntimeSecurity({ status: () => ({ state: 'expired' }), hub, logger, now: day + DAY, memory }), 'cambio di stato: avviso subito');
  assert.equal(checkRuntimeSecurity({ status: () => ({ state: 'ok', daysLeft: 20 }), hub, logger, now: day + DAY, memory }), null);
  assert.equal(checkRuntimeSecurity({ status: () => { throw new Error('x'); }, hub, logger, now: day + DAY, memory }).kind, 'runtime-security', 'errore = policy illeggibile');
  assert.equal(warnings.length, 4);
  assert.match(warnings[0], /tra 3 giorni/);
  assert.ok(NOTIFICATION_KINDS['runtime-security']);
});

test('il controllo periodico parte dopo l’avvio e si ferma', () => {
  const timers = [];
  const published = [];
  const stop = startRuntimeSecurityWatch({
    status: () => ({ state: 'expired' }),
    hub: { publish: (kind) => { published.push(kind); return { kind }; } },
    logger: { warn() {} },
    setTimer: (callback, ms) => { const timer = { callback, ms, cleared: false }; timers.push(timer); return timer; },
    clearTimer: (timer) => { timer.cleared = true; }
  });
  assert.equal(timers[0].ms, 60_000);
  assert.equal(published.length, 0, 'nessun controllo sincrono all’avvio');
  timers[0].callback();
  assert.deepEqual(published, ['runtime-security']);
  assert.equal(timers[1].ms, 6 * 3_600_000);
  stop();
  assert.equal(timers[1].cleared, true);
  timers[1].callback();
  assert.equal(published.length, 1, 'fermato: nessun altro controllo');
});

test('verso Control escono solo stato e conteggi; Control avvisa e notifica', () => {
  const gateway = fs.readFileSync(path.join(root, 'src/remote/remote-session-gateway.js'), 'utf8');
  const start = gateway.indexOf('raw.securityExceptions');
  const block = gateway.slice(start, gateway.indexOf('raw.storage', start));
  assert.match(block, /\['none', 'ok', 'expiring', 'expired', 'invalid'\]/);
  assert.doesNotMatch(block, /advisory|sha256|module|evidence/i);
  const bootstrap = fs.readFileSync(path.join(root, 'src/application/bootstrap.js'), 'utf8');
  // Lo Scudo AI riceve anche l'esito dell'ammissione: versione e conteggi, filtrati dal gateway.
  assert.match(bootstrap, /securityExceptions = managedRuntimeEnabled\s+\? \{ \.\.\.reviewedExceptionStatus\(\), \.\.\.\(managedRuntime\.securityAdmission \? \{ runtime: managedRuntime\.securityAdmission \} : \{\}\) \}\s+: null/);
  assert.match(block, /version: \/\^\\d\{1,3\}/);
  assert.match(bootstrap, /startRuntimeSecurityWatch\(\{ status: \(\) => reviewedExceptionStatus\(\), hub: remoteGateway\.deviceNotifications/);
  const java = (name) => fs.readFileSync(path.join(root, 'android/NexusConsole/app/src/main/java/local/nexus/console', name), 'utf8');
  const system = java('SystemSection.java');
  assert.match(system, /rows\.add\(more, "Eccezioni sicurezza", s -> [\s\S]{0,90}securityExceptions\(runtime\(s\)\)\)/);
  assert.match(system, /return securityExceptionWarning\(runtime\) \|\|/);
  const notifications = java('ConsoleNotifications.java');
  assert.match(notifications, /KIND_RUNTIME_SECURITY = "runtime-security"/);
  assert.match(notifications, /LINK_SYSTEM = "nexusnxs-control:\/\/open\/system"/);
  assert.match(notifications, /LINK_DEVICES\.equals\(value\) \|\| LINK_SYSTEM\.equals\(value\)/);
  assert.match(java('NativeMainActivity.java'), /LINK_SYSTEM\.equals\(data\.toString\(\)\)[\s\S]{0,200}pendingSection = DashboardScreen\.SYSTEM/);
});
