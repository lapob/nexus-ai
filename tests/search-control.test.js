const test = require('node:test');
const assert = require('node:assert/strict');
const { runSearchControlTask, SEARCH_TASKS } = require('../src/infrastructure/windows/search-control-task');
const { WebResearchService } = require('../src/research/web-research-service');

test('ricerca locale: Control avvia solo le due attività dedicate, nella sessione utente', async () => {
  const calls = [];
  const execute = async (file, args) => { calls.push([file, args]); return { stdout: '' }; };
  await runSearchControlTask('start', { env: { WINDIR: 'C:\\Windows' }, platform: 'win32', execute });
  await runSearchControlTask('stop', { env: { WINDIR: 'C:\\Windows' }, platform: 'win32', execute });
  assert.deepEqual(calls.map(([, args]) => args), [['/Run', '/TN', SEARCH_TASKS.start], ['/Run', '/TN', SEARCH_TASKS.stop]]);
  assert.match(calls[0][0], /System32[\\/]schtasks\.exe$/);
  await assert.rejects(runSearchControlTask('restart', { platform: 'win32', execute }), { code: 'SEARCH_ACTION_NOT_ALLOWED' });
  await assert.rejects(runSearchControlTask('start', { platform: 'win32', execute: async () => { throw new Error('assente'); } }), { code: 'SEARCH_CONTROL_NOT_INSTALLED' });
});

test('ricerca locale: lo stato per Control si misura su healthz, con esito tenuto 15 s', async () => {
  let now = 1_000_000;
  let up = false;
  const urls = [];
  const service = new WebResearchService({
    searxngEndpoint: 'http://127.0.0.1:8080/', now: () => now,
    fetchImpl: async (url) => { urls.push(url); if (!up) throw new Error('rifiutata'); return { ok: true }; }
  });
  assert.equal(await service.probeLive(), false);
  assert.equal(service.capabilityState().mode, 'live-retrying');
  up = true;
  assert.equal(await service.probeLive(), false, 'entro 15 s si riusa l\'esito');
  now += 16_000;
  assert.equal(await service.probeLive(), true);
  assert.deepEqual(service.capabilityState(), { state: 'available', mode: 'live' });
  assert.equal(urls[0], 'http://127.0.0.1:8080/healthz');
  assert.equal(urls.length, 2);
  up = false;
  service.expectChange();
  assert.equal(await service.probeLive(), false, 'dopo un comando si rimisura subito');
  up = true;
  now += 1_100;
  assert.equal(await service.probeLive(), true, 'dopo un comando si rilegge ogni secondo');
  now += 90_000;
  assert.equal(await service.probeLive(), true);
  up = false;
  now += 2_000;
  assert.equal(await service.probeLive(), true, 'poi torna il ritmo di 15 s');
  assert.equal(await new WebResearchService({ provider: 'wikipedia' }).probeLive(), null);
});

test('la ricerca web segue il motore AI: accesa con lui, spenta con lui, ferma nelle pause a tempo', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'application', 'bootstrap.js'), 'utf8');
  assert.match(source, /if \(action === 'ai-start'\) void followSearch\('start'\);/);
  assert.match(source, /if \(!minutes\) void followSearch\('stop'\);/);
  assert.match(source, /const woke = managedRuntimeEnabled && managedRuntime\.paused;/);
});