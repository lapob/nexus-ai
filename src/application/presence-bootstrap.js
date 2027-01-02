/**
 * @module application/presence-bootstrap
 * @description Processo leggero in background: tray, barra rapida, parola di attivazione, ponte locale per\n * NexusNXS Control e richiamo della UI completa. Non mostra finestre proprie oltre alla barra rapida e all'avviso di spegnimento chiesto da Control.
 */
const path = require('node:path');
const fs = require('node:fs');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { app, clipboard, globalShortcut, Menu, safeStorage, shell, Tray } = require('electron');
const { createPresenceSettings } = require('../infrastructure/electron/presence-settings');
const { configureSessionSecurity, installShutdownBarrier } = require('../infrastructure/electron/app-lifecycle');
const { launchInteractiveDesktop, processLockState } = require('../infrastructure/electron/desktop-launcher');
const { ProcessLock, requestProcessShutdown } = require('../infrastructure/electron/process-lock');
const { RENDERER_ENTRY_URL, registerRendererProtocol } = require('../infrastructure/electron/renderer-protocol');
const { createSafeStorageSecretProtection } = require('../infrastructure/electron/safe-storage-secret');
const { closeDesktopApplication, desktopApplicationStatus, openDesktopApplication, snapshotFromScan, supremoPrivilegeReady } = require('../infrastructure/windows/desktop-application-catalog');
const { catalogIconSources, readApplicationIcons } = require('../infrastructure/windows/application-icons');
const { buildCatalog, pictureSources, readInventory } = require('../infrastructure/windows/installed-applications');
const { createInstalledApplications } = require('../infrastructure/windows/installed-application-control');
const { createWindowProbe } = require('../infrastructure/windows/window-probe');
const { clearDesk, createWindowPreview, moveApplication, pairApplications, placesOf, refillDesk, tuckApplication, tuckedOf } = require('../infrastructure/windows/window-preview');
const { INSTALLED_APPLICATION_ID } = require('../remote/desktop-presence-contract');
const { pageUrl } = require('../remote/desktop-pages');
const { createDesktopLibraryReader, publishDesktopLibrary } = require('./desktop-library');
const { createLocalPresenceBridgeServer } = require('../remote/local-presence-bridge');
const { createServerRescueGateway } = require('../remote/server-rescue-gateway');
const { createMediaRemote } = require('../infrastructure/windows/media-remote');
const { createOutputMemory } = require('../infrastructure/windows/output-memory');
const { createClipboardShare } = require('../infrastructure/windows/clipboard-share');
const { readDisplays } = require('../infrastructure/windows/display-state');
const { createWakeWordListener } = require('../infrastructure/windows/wake-word-listener');
const { createLogger } = require('../services/logger');
const { createDesktopStatusSampler } = require('./desktop-status-sampler');
const { createSessionMemory } = require('./session-memory');
const { createQuickBar } = require('../infrastructure/electron/quick-bar');
const { createAdmissionNotice } = require('../infrastructure/electron/admission-notice');
const { createPowerNotice } = require('../infrastructure/electron/power-notice');
const { composeSelectionPrompt, writeQuickPrompt } = require('./quick-prompt');
const { readSelectedText } = require('../infrastructure/windows/selected-text');

const PRESENCE_LOCK = 'system-presence.lock';
const UI_LOCK = 'desktop-ui.lock';
const AMBIENT_UI_LOCK = 'ambient-voice-ui.lock';
const CLAUDE_WINDOWS_APP_ID = 'Claude_pzs8sxrjxfjjc!Claude';
const execFileAsync = promisify(execFile);
/** Attesa massima della conferma di apertura/chiusura di un'app (entro il timeout di 12 s del bridge). */
const APPLICATION_TRANSITION_TIMEOUT_MS = 8_000;
/** Ogni quanto si guarda che cosa è aperto quando nessuno usa Control. */
const SESSION_LOOK_MS = 10 * 60_000;

// #region 01 — Contratto presenza

function presenceCapabilities({ platform = process.platform, shortcutRegistered = false, trayVisible = platform === 'win32' } = {}) {
  return Object.freeze({
    mode: 'system-presence',
    lightweight: true,
    ownsAiRuntime: false,
    ownsRemoteGateway: false,
    opensFullUiOnDemand: true,
    tray: trayVisible,
    shortcut: shortcutRegistered ? 'CommandOrControl+Shift+Space' : null
  });
}

async function openClaudeDesktop({
  platform = process.platform,
  spawnProcess = spawn,
  openExternal = shell.openExternal
} = {}) {
  if (platform === 'win32') {
    try {
      await new Promise((resolve, reject) => {
        const child = spawnProcess(
          'explorer.exe',
          [`shell:AppsFolder\\${CLAUDE_WINDOWS_APP_ID}`],
          { detached: true, stdio: 'ignore', windowsHide: true }
        );
        child.once('spawn', resolve);
        child.once('error', reject);
        child.unref?.();
      });
      return Object.freeze({ target: 'desktop-app' });
    } catch {}
  }
  await openExternal('https://claude.ai');
  return Object.freeze({ target: 'desktop-browser' });
}

// Claude Desktop (pacchetto Store) e Claude Code condividono il nome "claude.exe":
// chiudere per nome terminerebbe anche le sessioni di Claude Code. Si riconoscono
// quindi soltanto i processi dell'eseguibile del pacchetto, con una query fissa.
const CLAUDE_DESKTOP_PROCESS_QUERY = "Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | Where-Object { $_.ExecutablePath -like '*\\WindowsApps\\Claude_*\\app\\Claude.exe' } | ForEach-Object { $_.ProcessId }";

async function claudeDesktopProcessIds({ platform = process.platform, listProcesses = execFileAsync } = {}) {
  if (platform !== 'win32') return [];
  try {
    const { stdout = '' } = await listProcesses('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', CLAUDE_DESKTOP_PROCESS_QUERY], {
      windowsHide: true, timeout: 4_000, encoding: 'utf8'
    });
    return [...new Set(String(stdout).split(/\s+/).filter((value) => /^[1-9]\d{0,9}$/.test(value)))];
  } catch { return []; }
}

/** Claude Desktop nella fotografia dei processi: solo l'eseguibile del pacchetto, mai Claude Code. */
const isClaude = ({ file }) => /\\windowsapps\\claude_[^\\]+\\app\\claude\.exe$/.test(file);

function claudeInScan(scan) {
  return [...scan.processes.values()].some(isClaude);
}

/** Finestre di Claude Desktop, dalla più vicina a chi guarda. */
function claudeWindows(scan) {
  return scan.windows.filter(({ process: owner }) => scan.processes.has(owner) && isClaude(scan.processes.get(owner))).map(({ window }) => window);
}

async function isClaudeDesktopRunning(options = {}) {
  return (await claudeDesktopProcessIds(options)).length > 0;
}

async function closeClaudeDesktop({ platform = process.platform, listProcesses = execFileAsync, terminateProcess = execFileAsync, force = false } = {}) {
  if (platform !== 'win32') {
    throw Object.assign(new Error('Chiusura Claude disponibile solo su Windows.'), { code: 'CLAUDE_CLOSE_UNSUPPORTED' });
  }
  const ids = await claudeDesktopProcessIds({ platform, listProcesses });
  if (!ids.length) return Object.freeze({ closed: false, alreadyClosed: true });
  try {
    await terminateProcess('taskkill.exe', [...ids.flatMap((id) => ['/PID', id]), '/T', ...(force ? ['/F'] : [])], {
      windowsHide: true, timeout: 4_000, encoding: 'utf8'
    });
    return Object.freeze({ closed: true, forced: force });
  } catch (error) {
    const output = `${error?.stdout || ''}\n${error?.stderr || ''}`;
    if (/not found|non trovato|impossibile trovare|nessuna attivit|no running instance/i.test(output)) {
      return Object.freeze({ closed: false, alreadyClosed: true });
    }
    if (!force) {
      // L'app Microsoft Store può rifiutare WM_CLOSE per uno dei processi
      // sandbox. Il fallback resta confinato ai PID del pacchetto Claude e non
      // riceve argomenti liberi dal client remoto.
      return closeClaudeDesktop({ platform, listProcesses, terminateProcess, force: true });
    }
    throw Object.assign(new Error('Claude non e stato chiuso in modo verificabile.'), {
      code: 'CLAUDE_CLOSE_FAILED', cause: error
    });
  }
}

async function activateFromWakeWord({
  manager,
  createActivationTicket,
  openFullUi,
  waitForFullUi
} = {}) {
  let activationTicket = '';
  try { activationTicket = createActivationTicket?.('voice') || ''; }
  catch { return { launched: false, reason: 'ticket-unavailable' }; }
  if (!activationTicket) return { launched: false, reason: 'ticket-unavailable' };

  manager?.updateState?.('listening');
  try {
    const launch = await openFullUi?.({ activationTicket });
    if (launch?.error) {
      manager?.updateState?.('idle');
      return { launched: false, reason: 'launch-failed' };
    }
    if (await waitForFullUi?.({ ambient: true })) return { launched: true };
  } catch {}

  manager?.updateState?.('idle');
  return { launched: false, reason: 'ui-timeout' };
}

// #endregion
// #region 02 — Bootstrap minimo

async function bootstrapPresence({ env = process.env } = {}) {
  const appRoot = path.resolve(__dirname, '..', '..');
  const rendererRoot = path.join(appRoot, 'renderer-dist');
  const sharedDataRoot = path.resolve(String(env.NEXUS_SHARED_DATA_ROOT || app.getPath('userData')));
  const logger = createLogger({ scope: 'presence', filePath: path.join(sharedDataRoot, 'logs', 'presence.log') });
  const presenceLock = new ProcessLock({ filePath: path.join(sharedDataRoot, PRESENCE_LOCK) });
  if (!presenceLock.acquire()) {
    logger.info('Presenza NexusNXS gia attiva; il secondo processo termina.');
    app.quit();
    return;
  }

  let manager = null;
  let tray = null;
  const bridgeOnly = env.NEXUS_DESKTOP_BRIDGE_ONLY === '1';
  let refreshTrayMenu = () => {};
  let presenceBridge = null;
  let mediaRemote = null;
  let serverRescue = null;
  let wakeWordListener = null;
  let stateTimer = null;
  let lockWatcher = null;
  let syncQueued = false;
  let shortcutRegistered = false;
  let quickBar = null;
  let powerNotice = null;
  let admissionNotice = null;
  let stopping = false;
  let claudeOpen = null;
  let applications = [];
  // Programmi e giochi installati: inventario e icone si leggono solo quando Control guarda lo stato.
  const probe = createWindowProbe({ env });
  // Il compito elevato di Supremo si crea una volta per PC: basta controllarlo ogni tanto.
  let supremoReady = { value: false, until: 0 };
  const supremoPrivilege = async () => {
    if (Date.now() >= supremoReady.until) supremoReady = { value: await supremoPrivilegeReady({ env }), until: Date.now() + 5 * 60_000 };
    return supremoReady.value;
  };
  const catalogStatus = async (options = {}) => desktopApplicationStatus({ env, supremoPrivilege, snapshot: snapshotFromScan(await probe.scan()), ...options });
  const installed = createInstalledApplications({
    env,
    logger,
    probe,
    discover: async () => buildCatalog(await readInventory({ env }), { env, managed: [CLAUDE_WINDOWS_APP_ID] }),
    onCatalog: async (catalog) => {
      // Prima i nomi, subito usabili; le icone richiedono qualche secondo in più.
      if (!createDesktopLibraryReader({ sharedDataRoot }).read().revision) publishDesktopLibrary(sharedDataRoot, { applications: catalog, icons: [] });
      const icons = await readApplicationIcons([
        { id: 'nexusnxs', sources: [path.join(appRoot, 'build', 'icon.ico')] },
        { id: 'claude', sources: [`shell:AppsFolder\\${CLAUDE_WINDOWS_APP_ID}`] },
        ...catalogIconSources({ env }),
        ...catalog.map((entry) => ({ id: entry.id, sources: pictureSources(entry) }))
      ], { env });
      publishDesktopLibrary(sharedDataRoot, { applications: catalog, icons });
    }
  });
  let installedOpen = [];
  let places = {};
  let minimized = [];
  /** Le finestre scese insieme, dalla più vicina: chi è stata riaperta o chiusa esce da qui. */
  let swept = [];
  /** Le app fuori dal catalogo fisso, riconosciute dal loro processo. */
  const special = { claude: isClaude, nexusnxs: ({ id }) => id === processLockState(uiLockPath).pid };
  const sessionMemory = createSessionMemory({ filePath: path.join(sharedDataRoot, 'last-session.json') });
  const lookAround = async ({ quiet = false } = {}) => {
    const scan = await probe.scan();
    if (swept.length) swept = swept.filter((window) => scan.windows.some((entry) => entry.window === window && entry.iconic));
    const snapshot = snapshotFromScan(scan);
    let claudeMemoryMb = 0;
    const [applications, others] = await Promise.all([
      catalogStatus({ snapshot, onMemory: (memory) => { claudeMemoryMb = memory.claude; } }),
      installed.status(scan, { quiet })
    ]);
    const ahead = scan.processes.get(scan.foreground);
    const own = ahead && isClaude(ahead) ? 'claude' : ahead && ahead.id === processLockState(uiLockPath).pid ? 'nexusnxs' : '';
    const opened = [...applications, ...others.applications].filter(({ open }) => open).map(({ id }) => id);
    const everyone = ['nexusnxs', 'claude', ...opened], reach = { special, installed: (id) => others.windows.get(id) || [] };
    const placed = placesOf(everyone, scan, reach);
    sessionMemory.note({ open: [...(claudeWindows(scan).length ? ['claude'] : []), ...(processLockState(uiLockPath).running ? ['nexusnxs'] : []), ...opened], places: placed });
    return { monitors: scan.monitors, activeMonitor: scan.active, swept: swept.length > 0, places: placed, minimized: tuckedOf(everyone, scan, reach), claudeOpen: claudeInScan(scan), claudeMemoryMb, applications, installedOpen: others.applications, foregroundApplicationId: snapshot.foreground || others.foregroundApplicationId || own };
  };
  const adopt = (value) => { ({ claudeOpen, applications, installedOpen, places, minimized } = value); };
  const desktopStatus = createDesktopStatusSampler({
    initial: { claudeOpen: null, applications: [], installedOpen: [], foregroundApplicationId: '' },
    load: () => lookAround(),
    onUpdate: value => adopt(value),
    onError: error => logger.debug?.('Desktop status refresh unavailable.', { code: error?.code })
  });
  let backgroundActivity = 'idle';
  const uiLockPath = path.join(sharedDataRoot, UI_LOCK);
  const sessionTimer = setInterval(() => { lookAround({ quiet: true }).catch((error) => logger.debug?.('Finestre non lette.', { code: error?.code })); }, SESSION_LOOK_MS);
  sessionTimer.unref?.();
  /** Un'app ripresa torna anche sul monitor dove stava; può metterci un po' ad aprirsi, e chi ha chiesto non aspetta. */
  const putBack = async (id) => {
    const place = sessionMemory.placeOf(id);
    for (let wait = 0; place !== undefined && wait < 20; wait += 1) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      const scan = await probe.scan(), now = placesOf([id], scan, { special, installed: (entry) => installed.windowsOf(entry, scan) })[id];
      if (scan.monitors < 2 || place >= scan.monitors) return;
      if (now === undefined) continue;
      for (let step = 0, at = now; step < scan.monitors && at !== place; step += 1) at = await moveApplication(id, { probe, special, installed: installed.windowsOf });
      return;
    }
  };
  const openFullUi = async ({ activationTicket = '' } = {}) => {
    // Una seconda istanza e intenzionale: Electron la inoltra alla UI gia
    // attiva, che puo cosi ripristinarsi e tornare in primo piano. Evitare lo
    // spawn quando il lock esisteva rendeva la Presence incapace di riaprire
    // una finestra minimizzata o nascosta.
    try { return await launchInteractiveDesktop({ appRoot, env, activationTicket }); }
    catch (error) {
      logger.warn('Richiamo della UI NexusNXS non riuscito.', { error });
      return { launched: false, error };
    }
  };
  // Avvio a freddo dopo l'accensione: la UI impiega 4-5 s (disco e cache Chromium freddi). 10 s restano sotto il
  // limite di 12 s di un'azione del bridge, così Control non riceve un falso "non avviata in tempo".
  const waitForFullUi = async ({ timeoutMs = 10_000, intervalMs = 50, ambient = false } = {}) => {
    const lockPath = path.join(sharedDataRoot, ambient ? AMBIENT_UI_LOCK : UI_LOCK);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (processLockState(lockPath).running) return true;
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    return processLockState(lockPath).running;
  };
  const activateFullUi = async (options = {}) => {
    const launch = await openFullUi(options);
    if (launch?.error) return launch;
    if (!await waitForFullUi()) {
      return {
        launched: false,
        error: Object.assign(new Error('Interfaccia NexusNXS non avviata in tempo.'), { code: 'PRESENCE_UI_START_TIMEOUT' })
      };
    }
    return { ...launch, launched: true };
  };
  const closeFullUi = async () => {
    const requested = requestProcessShutdown(uiLockPath);
    if (!requested) {
      manager?.setApplicationVisible?.(false);
      return { closed: true, alreadyClosed: true };
    }
    const deadline = Date.now() + 4_000;
    while (Date.now() < deadline && processLockState(uiLockPath).running) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const closed = !processLockState(uiLockPath).running;
    if (closed) {
      manager?.setApplicationVisible?.(false);
      if (bridgeOnly) destroyTray();
    }
    return { closed };
  };
  // Come Desktop Bridge l'icona segue la UI: c'è solo mentre NexusNXS è aperta.
  // Chiusa l'app (X, tray o Control) sparisce anche dal tray; il ponte resta
  // invisibile in background per NexusNXS Control e il ripristino del server.
  const destroyTray = () => {
    if (!tray) return;
    try { tray.destroy?.(); } catch { /* Icona già rimossa dalla shell. */ }
    tray = null;
    logger.info('Icona tray rimossa: NexusNXS chiusa.');
  };
  const quitDesktop = async () => {
    await closeFullUi();
    if (bridgeOnly) {
      destroyTray();
      return;
    }
    app.quit();
  };
  const shutdown = async () => {
    desktopStatus.dispose();
    installed.dispose();
    if (stopping) return;
    stopping = true;
    if (stateTimer) clearInterval(stateTimer);
    clearInterval(sessionTimer);
    lockWatcher?.close?.();
    globalShortcut.unregisterAll();
    quickBar?.dispose();
    powerNotice?.dispose();
    admissionNotice?.dispose();
    try {
      await wakeWordListener?.stop?.();
      mediaRemote?.stop();
      await presenceBridge?.stop?.();
      await serverRescue?.stop?.();
    } finally {
      manager?.dispose?.();
      tray?.destroy?.();
      presenceLock.release();
    }
  };

  installShutdownBarrier({ application: app, onShutdown: shutdown, logger, timeoutMs: 4_000 });
  presenceLock.onShutdownRequested(() => app.quit());
  app.on('window-all-closed', () => {});
  await app.whenReady();
  const bridgeSecretProtection = createSafeStorageSecretProtection(safeStorage);
  registerRendererProtocol(rendererRoot);
  configureSessionSecurity(RENDERER_ENTRY_URL);
  manager = createPresenceSettings({ statePath: path.join(app.getPath('userData'), 'system-presence.json'), logger });

  wakeWordListener = createWakeWordListener({
    logger,
    onListeningChange: (active) => manager?.setWakeWordListening?.(active),
    onWake: () => activateFromWakeWord({
      manager,
      createActivationTicket: (kind) => presenceBridge?.createActivationTicket?.(kind),
      openFullUi,
      waitForFullUi
    })
  });
  const wakeWordConfiguration = () => ({
    ...manager.getSystemPresenceConfiguration(),
    wakeWordLocale: app.getLocale?.() || 'en-US'
  });
  mediaRemote = createMediaRemote({ memory: createOutputMemory({ filePath: path.join(sharedDataRoot, 'audio-outputs.json') }) });
  presenceBridge = createLocalPresenceBridgeServer({
    sharedDataRoot,
    mediaExecutor: (command) => mediaRemote.execute(command),
    clipboardExecutor: (command) => createClipboardShare({ clipboard }).execute(command),
    displayReader: () => readDisplays(),
    previewReader: createWindowPreview({
      probe,
      special,
      installed: installed.windowsOf
    }),
    logger,
    statusProvider: () => {
      const { installedOpen: others, ...state } = desktopStatus.read();
      return { ...manager.getSystemPresenceStatus(), ...state, applications: [...state.applications, ...others], before: sessionMemory.before() };
    },
    stateSynchronizer: async (snapshot) => {
      if (snapshot.activityOnly === true) {
        backgroundActivity = snapshot.state;
        if (!processLockState(uiLockPath).running) manager.updateState(backgroundActivity);
        return;
      }
      manager.setSystemPresenceConfiguration(snapshot);
      if (!bridgeOnly || processLockState(uiLockPath).running) await wakeWordListener.configure(wakeWordConfiguration());
    },
    actionExecutor: async (command) => {
      try {

      if (command.action === 'open-full-app') {
        const launch = await activateFullUi();
        if (launch.error) throw launch.error;
        manager.setApplicationVisible(true);
        return;
      }
      if (command.action === 'close-full-app') {
        if ((await closeFullUi()).closed) return;
        throw Object.assign(new Error('NexusNXS non si e chiusa in tempo.'), { code: 'PRESENCE_UI_STOP_TIMEOUT' });
      }
      if (command.action === 'move-application') {
        const monitor = await moveApplication(command.applicationId, { probe, special, installed: installed.windowsOf });
        places = { ...places, [command.applicationId]: monitor };
        return;
      }
      if (command.action === 'minimize-application') {
        await tuckApplication(command.applicationId, { probe, special, installed: installed.windowsOf });
        minimized = [...new Set([...minimized, command.applicationId])];
        return;
      }
      if (command.action === 'minimize-all' || command.action === 'restore-all') {
        if (command.action === 'minimize-all') swept = await clearDesk({ probe });
        else { await refillDesk(swept, { probe }); swept = []; }
        const seen = await lookAround();
        adopt(seen);
        desktopStatus.patch({ swept: swept.length > 0, activeMonitor: seen.activeMonitor, foregroundApplicationId: seen.foregroundApplicationId });
        return;
      }
      if (command.action === 'pair-applications') {
        const monitor = await pairApplications(command.applicationId, command.besideId, { probe, special, installed: installed.windowsOf });
        places = { ...places, [command.applicationId]: monitor, [command.besideId]: monitor };
        return;
      }
      if (command.action === 'open-page') {
        await shell.openExternal(pageUrl(command.site, command.query));
        return;
      }
      if (command.action === 'open-claude') {
        // Già aperta: avviarla di nuovo non basta, Windows non lascia passare davanti chi parte in sottofondo.
        const [already] = claudeWindows(await probe.scan());
        if (already) { await probe.front(already); claudeOpen = true; return; }
        await openClaudeDesktop();
        const deadline = Date.now() + 4_000;
        do {
          claudeOpen = await isClaudeDesktopRunning();
          if (claudeOpen) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        } while (Date.now() < deadline);
        if (!claudeOpen) throw Object.assign(new Error('Claude non si e aperta in tempo.'), { code: 'CLAUDE_START_TIMEOUT' });
        return;
      }
      if (command.action === 'close-claude') {
        await closeClaudeDesktop();
        let deadline = Date.now() + 1_500;
        do {
          claudeOpen = await isClaudeDesktopRunning();
          if (!claudeOpen) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        } while (Date.now() < deadline);
        // La versione Store può accettare WM_CLOSE ma mantenere un processo
        // in background. Dopo la finestra ordinata usa il fallback forzato,
        // sempre confinato ai PID dell'eseguibile del pacchetto Claude Desktop.
        if (claudeOpen) {
          await closeClaudeDesktop({ force: true });
          deadline = Date.now() + 4_000;
          do {
            claudeOpen = await isClaudeDesktopRunning();
            if (!claudeOpen) break;
            await new Promise((resolve) => setTimeout(resolve, 100));
          } while (Date.now() < deadline);
        }
        if (claudeOpen) throw Object.assign(new Error('Claude non si e chiusa in tempo.'), { code: 'CLAUDE_STOP_TIMEOUT' });
        return;
      }
      if (INSTALLED_APPLICATION_ID.test(command.applicationId || '')) {
        try {
          if (command.action === 'open-application') await installed.open(command.applicationId);
          else await installed.close(command.applicationId);
        } finally { installedOpen = (await installed.status().catch(() => ({ applications: installedOpen }))).applications; }
        return;
      }
      if (command.action === 'open-application' || command.action === 'close-application') {
        // Conferma sullo stato reale: prima un avvio fallito tornava a Control come successo dopo 3 s.
        const expectedOpen = command.action === 'open-application';
        if (expectedOpen) await openDesktopApplication(command.applicationId, { env, restore: command.restore === true });
        else await closeDesktopApplication(command.applicationId, { env });
        const deadline = Date.now() + APPLICATION_TRANSITION_TIMEOUT_MS;
        let confirmed = false;
        do {
          applications = await catalogStatus();
          confirmed = applications.some((entry) => entry.id === command.applicationId && entry.open === expectedOpen);
          if (confirmed) break;
          await new Promise((resolve) => setTimeout(resolve, 150));
        } while (Date.now() < deadline);
        if (!confirmed) {
          throw Object.assign(new Error(expectedOpen ? 'Applicazione non avviata in tempo.' : 'Applicazione non chiusa in tempo.'),
            { code: expectedOpen ? 'DESKTOP_APP_START_TIMEOUT' : 'DESKTOP_APP_STOP_TIMEOUT' });
        }
        return;
      }
      throw Object.assign(new Error('Azione Presence non consentita.'), { code: 'PRESENCE_ACTION_NOT_ALLOWED' });
      } finally {
        if (command.restore) putBack(command.applicationId || (command.action === 'open-claude' ? 'claude' : 'nexusnxs')).catch((error) => logger.debug?.('Finestra non rimessa al suo posto.', { code: error?.code }));
        // Qualunque altro comando la riporta sulla scrivania, o la chiude.
        const back = command.action === 'minimize-application' ? [] : [command.applicationId, command.besideId, command.action.endsWith('claude') ? 'claude' : '', command.action.endsWith('full-app') ? 'nexusnxs' : ''];
        minimized = minimized.filter((id) => !back.includes(id));
        desktopStatus.patch({ claudeOpen, applications, installedOpen, places, minimized });
      }
    },
    protectSecret: bridgeSecretProtection.protectSecret
  });
  await presenceBridge.start();
  // Il Desktop Bridge sopravvive al Core: da qui Control può riaccendere il
  // server spento. Un errore (porta occupata) non deve fermare la presenza.
  if (env.NEXUS_SERVER_RESCUE !== '0') {
    try {
      serverRescue = await createServerRescueGateway({ sharedDataRoot, projectRoot: appRoot, logger }).start();
    } catch (error) {
      serverRescue = null;
      logger.warn('Punto di ripristino server non avviato.', { code: error?.code });
    }
  }
  void desktopStatus.refresh();
  if (!bridgeOnly) await wakeWordListener.configure(wakeWordConfiguration());

  const iconPath = path.join(appRoot, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  const ensureTray = () => {
    if (tray || process.platform !== 'win32') return;
    const italian = /^it(?:-|$)/i.test(String(app.getLocale?.() || ''));
    tray = new Tray(iconPath);
    tray.setToolTip('NexusNXS');
    // In modalità bridge «Riduci al tray» non ha senso: chiudere la UI toglie anche l'icona.
    refreshTrayMenu = () => tray?.setContextMenu(Menu.buildFromTemplate([
      { label: italian ? 'Apri NexusNXS' : 'Open NexusNXS', click: activateFullUi },
      ...(bridgeOnly ? [] : [{ label: italian ? 'Riduci al tray' : 'Minimize to tray', click: closeFullUi }]),
      { label: italian ? 'Domanda rapida' : 'Quick question', accelerator: 'CommandOrControl+Shift+Space', click: () => quickBar?.toggle() },
      { label: italian ? 'Chiedi sul testo selezionato' : 'Ask about selected text', accelerator: 'Alt+Shift+Space', enabled: false },
      { type: 'separator' },
      { label: italian ? 'Esci da NexusNXS' : 'Quit NexusNXS', click: quitDesktop }
    ]));
    refreshTrayMenu();
    tray.on('right-click', refreshTrayMenu);
    tray.on('click', activateFullUi);
    logger.info('Icona tray mostrata.');
  };
  if (!bridgeOnly) ensureTray();
  // Barra rapida sopra qualsiasi programma: la domanda passa alla UI con un file monouso e la UI la invia.
  quickBar = createQuickBar({
    logger,
    readSelection: () => readSelectedText(),
    onSubmit: async (text, { image = null, selection = null } = {}) => {
      const prompt = selection ? composeSelectionPrompt(text, selection.text, { ...selection, italian: /^it\b/i.test(app.getLocale?.() || '') }) : text;
      if (!writeQuickPrompt(sharedDataRoot, prompt, { image })) return;
      await activateFullUi();
    }
  });
  shortcutRegistered = globalShortcut.register('CommandOrControl+Shift+Space', () => quickBar.toggle());
  if (!globalShortcut.register('Alt+Shift+Space', () => { void quickBar.toggleSelection(); })) logger.warn('Barra rapida: Alt+Maiusc+Spazio già usato da un altro programma.');
  // Avviso sul PC prima di uno spegnimento chiesto da Control, con «Annulla» per chi è davanti allo schermo.
  powerNotice = createPowerNotice({ sharedDataRoot, logger });
  // Un dispositivo nuovo entra in Control solo se chi è al PC (o un dispositivo già collegato) dice sì.
  admissionNotice = createAdmissionNotice({ sharedDataRoot, logger });


  let uiWasRunning = false;
  const syncVisibility = () => {
    const state = processLockState(uiLockPath);
    if (uiWasRunning && !state.running) manager.updateState?.(backgroundActivity);
    uiWasRunning = state.running;
    if (state.running) ensureTray();
    else if (bridgeOnly) destroyTray();
    manager.setApplicationVisible?.(state.running);
  };
  syncVisibility();
  // fs.watch rende il passaggio UI/Presence immediato senza un polling
  // aggressivo permanente. Il timer lento e solo un fallback per filesystem
  // o driver che possono perdere una notifica.
  const queueVisibilitySync = () => {
    if (syncQueued || stopping) return;
    syncQueued = true;
    setImmediate(() => {
      syncQueued = false;
      if (!stopping) syncVisibility();
    });
  };
  try {
    lockWatcher = fs.watch(sharedDataRoot, { persistent: false }, (_event, fileName) => {
      if (String(fileName || '').toLowerCase() === UI_LOCK.toLowerCase()) queueVisibilitySync();
    });
  } catch (error) {
    logger.debug?.('Watch lock UI non disponibile; resta attivo il controllo periodico.', { code: error?.code });
  }
  stateTimer = setInterval(syncVisibility, 5_000);
  stateTimer.unref?.();
  logger.info('Presenza NexusNXS avviata.', presenceCapabilities({ shortcutRegistered, trayVisible: Boolean(tray) }));
}

module.exports = {
  CLAUDE_WINDOWS_APP_ID,
  CLAUDE_DESKTOP_PROCESS_QUERY,
  AMBIENT_UI_LOCK,
  activateFromWakeWord,
  bootstrapPresence,
  isClaudeDesktopRunning,
  openClaudeDesktop,
  closeClaudeDesktop,
  presenceCapabilities
};

// #endregion
