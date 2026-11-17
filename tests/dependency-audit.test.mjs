import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeExceptions, lockQueries, nativeAuditOutcome, queryOsv, unexceptedAdvisories } from '../scripts/audit-dependencies.mjs';

const query = { package: { ecosystem: 'npm', name: 'react' }, version: '19.2.8' };
const response = results => ({ ok: true, json: async () => ({ results }) });

test('npm findings never fall back; only transport failures do', () => {
  assert.equal(nativeAuditOutcome({ status: 0, stdout: JSON.stringify({ metadata: { vulnerabilities: { high: 0 } } }) }), 'passed');
  assert.throws(() => nativeAuditOutcome({ status: 1, stdout: JSON.stringify({ metadata: { vulnerabilities: { high: 1 } } }), stderr: 'network timeout' }));
  assert.equal(nativeAuditOutcome({ status: 1, stderr: 'network timeout at registry.npmjs.org' }), 'unavailable');
  assert.throws(() => nativeAuditOutcome({ status: 1, stderr: 'E401' }));
  assert.throws(() => nativeAuditOutcome({ status: 0, stdout: '{}' }));
});

test('owner exceptions are narrow: one advisory, named packages, build-only, unexpired', () => {
  const config = { exceptions: [
    { id: 'GHSA-fc5q-39xc-vjpf', packages: ['picomatch'], scope: 'build-only', expires: '2026-12-17' },
    { id: 'GHSA-aaaa-bbbb-cccc', packages: ['old'], scope: 'build-only', expires: '2026-01-01' },
    { id: 'GHSA-dddd-eeee-ffff', packages: ['runtime'], scope: 'runtime', expires: '2027-01-01' },
    { id: 'not-an-id', packages: ['x'], scope: 'build-only', expires: '2027-01-01' },
  ] };
  const active = activeExceptions(config, new Date('2026-11-17T12:00:00Z'));
  assert.deepEqual(active.map((entry) => entry.id), ['GHSA-fc5q-39xc-vjpf']);
  assert.deepEqual(activeExceptions(config, new Date('2026-12-18T00:00:00Z')), []);
  const advisory = (name, id, severity = 'high') => ({ [name]: { via: [{ url: `https://github.com/advisories/${id}`, severity }] } });
  const report = (vulnerabilities) => JSON.stringify({ metadata: { vulnerabilities: { high: 1 } }, vulnerabilities });
  // Covered advisory plus derived entries (string via) pass as "excepted".
  assert.equal(nativeAuditOutcome({ status: 1, stdout: report({ ...advisory('picomatch', 'GHSA-fc5q-39xc-vjpf'), vite: { via: ['picomatch'] } }) }, active), 'excepted');
  // Same advisory on another package, another advisory, or no exceptions: still blocked.
  assert.throws(() => nativeAuditOutcome({ status: 1, stdout: report(advisory('minimatch', 'GHSA-fc5q-39xc-vjpf')) }, active));
  assert.throws(() => nativeAuditOutcome({ status: 1, stdout: report({ ...advisory('picomatch', 'GHSA-fc5q-39xc-vjpf'), ...advisory('react', 'GHSA-zzzz-zzzz-zzzz', 'critical') }) }, active));
  assert.throws(() => nativeAuditOutcome({ status: 1, stdout: report(advisory('picomatch', 'GHSA-fc5q-39xc-vjpf')) }, []));
  assert.deepEqual(unexceptedAdvisories({ vulnerabilities: advisory('picomatch', 'GHSA-xxxx-yyyy-zzzz') }, active), ['picomatch: GHSA-xxxx-yyyy-zzzz']);
});

test('every locked package is queried including optional/dev; aliases use real names', () => {
  const entry = { version: '19.2.8', resolved: 'https://registry.npmjs.org/react/-/react-19.2.8.tgz', optional: true, dev: true };
  assert.deepEqual(lockQueries({ lockfileVersion: 3, packages: { '': {}, 'node_modules/react': entry, 'node_modules/alias': { ...entry, name: 'react' } } }), [query]);
  assert.throws(() => lockQueries({ lockfileVersion: 3, packages: { 'node_modules/private': { version: '1.0.0', resolved: 'file:../private' } } }));
  assert.equal(lockQueries({ lockfileVersion: 3, packages: { 'node_modules/react': entry, 'node_modules/react/node_modules/tslib': { version: '2.8.1', inBundle: true } } }).length, 2);
});

test('OSV follows pagination and retains all findings', async () => {
  const calls = [];
  const findings = await queryOsv([query], async (url, options) => {
    calls.push(JSON.parse(options.body));
    return calls.length === 1 ? response([{ next_page_token: 'next', vulns: [{ id: 'GHSA-first' }] }]) : response([{ vulns: [{ id: 'GHSA-second' }] }]);
  });
  assert.equal(calls[1].queries[0].page_token, 'next');
  assert.deepEqual(findings.map(row => row.id), ['GHSA-first', 'GHSA-second']);
});

test('OSV incomplete, failed or looping responses fail closed', async () => {
  await assert.rejects(queryOsv([query], async () => response([])), /Incomplete/);
  await assert.rejects(queryOsv([query], async () => ({ ok: false, status: 503 })), /unavailable/);
  await assert.rejects(queryOsv([query], async () => response([{ error: 'timeout' }])), /Malformed/);
  await assert.rejects(queryOsv([query], async () => response([{ next_page_token: 'same' }])), /repeated/);
  assert.deepEqual(await queryOsv([query], async () => response([{}])), []);
});
