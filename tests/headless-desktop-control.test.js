/**
 * @module tests/headless-desktop-control
 * @description Verifica gli avvii remoti consentiti quando la Presence non e attiva.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeDesktopPresenceStatus } = require('../src/remote/desktop-presence-contract');
const { createHeadlessDesktopControl } = require('../src/application/headless-desktop-control');

test('a boot server refuses invisible desktop operations when the owner bridge is absent', async () => {
  let probes = 0, launches = 0;
  const control = createHeadlessDesktopControl({ appRoot: 'C:\\Nexus', sharedDataRoot: 'C:\\NexusData',
    env: { NEXUS_WINDOWS_NONINTERACTIVE: '1' }, bridgeClient: { status: async () => null },
    applicationStatus: async () => { ++probes; return []; },
    launchApplication: async () => { ++launches; }, launchDesktop: async () => { ++launches; } });
  const status = await control.status();
  assert.equal(status.available, false);
  assert.deepEqual(status.allowedActions, []);
  await assert.rejects(control.execute({ action: 'open-application', applicationId: 'notepad' }), { code: 'DESKTOP_SESSION_UNAVAILABLE' });
  await assert.rejects(control.execute({ action: 'open-full-app' }), { code: 'DESKTOP_SESSION_UNAVAILABLE' });
  assert.equal(probes, 0); assert.equal(launches, 0);
});

test('senza ponte dice se qualcuno è entrato in Windows, mai che è bloccato', async () => {
  for (const open of [true, false, null]) {
    const control = createHeadlessDesktopControl({ appRoot: 'C:\\Nexus', sharedDataRoot: 'C:\\NexusData',
      env: { NEXUS_WINDOWS_NONINTERACTIVE: '1' }, bridgeClient: { status: async () => null }, sessionOpen: async () => open });
    const seen = normalizeDesktopPresenceStatus(await control.status());
    assert.equal(seen.available, false);
    assert.equal(seen.signedIn, open === null ? undefined : open);
  }
});

test('a boot server routes visible application actions through the authenticated owner bridge', async () => {
  const calls = [];
  const owner = { available: true, allowedActions: ['open-application'] };
  const control = createHeadlessDesktopControl({ appRoot: 'C:\\Nexus', sharedDataRoot: 'C:\\NexusData',
    env: { NEXUS_WINDOWS_NONINTERACTIVE: '1' }, bridgeClient: {
      status: async () => owner, execute: async command => { calls.push(command); return owner; }
    }, launchApplication: async () => { throw new Error('Invisible launch forbidden'); } });
  assert.equal(await control.status(), owner);
  assert.equal(await control.execute({ action: 'open-application', applicationId: 'notepad' }), owner);
  assert.deepEqual(calls, [{ action: 'open-application', applicationId: 'notepad' }]);
});

test('il Core headless espone solo controlli applicativi espliciti senza Presence', async () => {
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    bridgeClient: { status: async () => { throw new Error('offline'); } },
    desktopState: () => ({ running: false }),
    claudeState: async () => false,
    now: () => 2_000
  });
  const status = await control.status();
  assert.equal(status.available, true);
  assert.equal(status.fullAppOpen, false);
  assert.deepEqual(status.allowedActions, ['open-full-app', 'close-full-app', 'open-claude', 'close-claude', 'open-application', 'close-application']);
  assert.deepEqual(status.logicalDisplays, []);
});

test('espone solo l identificatore allowlist dell applicazione Windows in primo piano', async () => {
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running: false }),
    claudeState: async () => false,
    applicationStatus: async () => [{ id: 'brave', label: 'Brave', icon: 'browser', available: true, open: true, canClose: true }],
    foregroundApplication: async () => ({ id: 'brave', label: 'Brave' }),
    now: () => 2_000
  });
  const status = await control.status();
  assert.equal(status.foregroundApplicationId, 'brave');
  assert.equal(JSON.stringify(status).includes('brave.exe'), false);
});

test('Apri NexusNXS avvia la UI e ne verifica il lock', async () => {
  let running = false;
  let launches = 0;
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running }),
    claudeState: async () => false,
    launchDesktop: async () => { launches += 1; running = true; },
    now: () => 2_000
  });
  const result = await control.execute({ action: 'open-full-app' });
  assert.equal(launches, 1);
  assert.equal(result.fullAppOpen, true);
});

test('Apri Claude usa il PC e aggiorna immediatamente lo stato', async () => {
  let launches = 0;
  let running = false;
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running: false }),
    claudeState: async () => running,
    launchClaude: async () => { launches += 1; running = true; },
    now: () => 2_000
  });
  const result = await control.execute({ action: 'open-claude' });
  assert.equal(launches, 1);
  assert.equal(result.claudeOpen, true);
});

test('Chiudi NexusNXS richiede lo shutdown autenticato e verifica la scomparsa del lock', async () => {
  let running = true;
  let shutdowns = 0;
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running }),
    claudeState: async () => false,
    closeDesktop: () => { shutdowns += 1; running = false; return true; },
    now: () => 2_000
  });
  const result = await control.execute({ action: 'close-full-app' });
  assert.equal(shutdowns, 1);
  assert.equal(result.fullAppOpen, false);
});

test('Chiudi Claude usa il terminatore dedicato e aggiorna immediatamente lo stato', async () => {
  let closes = 0;
  let running = true;
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running: false }),
    claudeState: async () => running,
    closeClaude: async () => { closes += 1; running = false; },
    now: () => 2_000
  });
  const result = await control.execute({ action: 'close-claude' });
  assert.equal(closes, 1);
  assert.equal(result.claudeOpen, false);
});

test('Chiudi Claude usa il fallback forzato se il processo Store resta residente', async () => {
  const attempts = [];
  let running = true;
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running: false }),
    claudeState: async () => running,
    closeClaude: async (options = {}) => {
      attempts.push(options);
      if (options.force === true) running = false;
    },
    now: () => 2_000
  });
  const result = await control.execute({ action: 'close-claude' });
  assert.deepEqual(attempts, [{}, { force: true }]);
  assert.equal(result.claudeOpen, false);
});

test('i controlli del nucleo restano chiusi senza Presence', async () => {
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running: false }),
    claudeState: async () => false,
    now: () => 2_000
  });
  await assert.rejects(control.execute({ action: 'show-nucleus' }), { code: 'PRESENCE_UNAVAILABLE' });
});

test('apre soltanto una applicazione del catalogo e ne verifica lo stato', async () => {
  let open = false;
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running: false }),
    claudeState: async () => false,
    applicationStatus: async () => [{ id: 'notepad', label: 'Note', icon: 'note', available: true, open, canClose: true }],
    launchApplication: async (id) => { assert.equal(id, 'notepad'); open = true; },
    now: () => 2_000
  });
  const result = await control.execute({ action: 'open-application', applicationId: 'notepad' });
  assert.equal(result.applications[0].open, true);
});

test('attende il processo finale delle app Windows prima di confermare', async () => {
  let checks = 0;
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running: false }),
    claudeState: async () => false,
    applicationStatus: async () => [{ id: 'terminal', label: 'Terminale', icon: 'terminal', available: true, open: ++checks >= 3, canClose: true }],
    launchApplication: async () => {},
    now: () => 2_000
  });
  const result = await control.execute({ action: 'open-application', applicationId: 'terminal' });
  assert.equal(result.applications[0].open, true);
  assert.ok(checks >= 3);
});

test('chiude soltanto una applicazione del catalogo e ne verifica lo stato', async () => {
  let open = true;
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    desktopState: () => ({ running: false }),
    claudeState: async () => false,
    applicationStatus: async () => [{ id: 'notepad', label: 'Note', icon: 'note', available: true, open, canClose: true }],
    closeApplication: async (id) => { assert.equal(id, 'notepad'); open = false; },
    now: () => 2_000
  });
  const result = await control.execute({ action: 'close-application', applicationId: 'notepad' });
  assert.equal(result.applications[0].open, false);
});

test('la Presence manuale mantiene la precedenza sul controllo headless', async () => {
  const executed = [];
  const control = createHeadlessDesktopControl({
    appRoot: 'Z:\\NexusNXS\\.AI',
    sharedDataRoot: 'Z:\\NexusNXS\\.nexus-data',
    bridgeClient: {
      status: async () => ({ available: true, allowedActions: ['show-nucleus'] }),
      execute: async (command) => executed.push(command.action)
    },
    desktopState: () => ({ running: false }),
    claudeState: async () => false
  });
  await control.execute({ action: 'show-nucleus' });
  assert.deepEqual(executed, ['show-nucleus']);
});
