/**
 * @module application/bootstrap
 * @description Compone configurazione, servizi e lifecycle senza logica grafica.
 */
// #region 01 — Dipendenze e adapter

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn: spawnProcess } = require('node:child_process');
const { ResourceMonitor } = require('../remote/resource-monitor');
const recordModuleStage = (stage) => {
  const target = process.env.NEXUS_SMOKE_TEST === '1'
    ? String(process.env.NEXUS_SMOKE_STAGE_PATH || '').trim()
    : '';
  if (!target) return;
  try { fs.appendFileSync(target, `${Date.now()} module:${stage}\n`, 'utf8'); } catch {}
};
recordModuleStage('builtins');
const { app, BrowserWindow, net, powerMonitor, safeStorage, shell } = require('electron');
recordModuleStage('electron-api');
const pythonRuntimeManifest = require('../../config/python-runtime.json');
const productSlo = require('../../config/product-slo.json');
recordModuleStage('config');
const { localDataLayout } = require('../infrastructure/storage/portable-paths');
recordModuleStage('storage-paths');
const { loadRuntimeConfig } = require('../core/config');
const { createLogger } = require('../services/logger');
const { registerIpcHandlers } = require('./register-ipc');
const { createApprovalRelay } = require('../agents/approval-relay');
const { createMainWindow } = require('../infrastructure/electron/create-main-window');
const { createSafeStorageSecretProtection } = require('../infrastructure/electron/safe-storage-secret');
const { shouldKeepApplicationAlive, startAppLifecycle } = require('../infrastructure/electron/app-lifecycle');
const { AMBIENT_VOICE_ARGUMENT, WAKE_WORD_ARGUMENT_PREFIX, launchSystemPresence } = require('../infrastructure/electron/desktop-launcher');
const { RENDERER_ENTRY_URL, registerRendererProtocol, registerSandboxProtocol } = require('../infrastructure/electron/renderer-protocol');
recordModuleStage('electron');
const { AIProviderRegistry } = require('../ai/ai-provider-registry');
const { AIRuntime } = require('../ai/ai-runtime');
const { OllamaProvider, loadOptions, runtimeLoadsDirectly } = require('../ai/providers/ollama-provider');
const { NexusServiceProvider } = require('../ai/providers/nexus-service-provider');
const { readPrivateDoor, DEFAULT_PATH: PRIVATE_DOOR_PATH } = require('../remote/private-door');
const { ManagedOllamaRuntime, assertRuntimeAdmission, coreRuntimeBaseUrl, keepAdmissionFresh, managedRuntimeSecurityUsage, selectManagedRuntimePort } = require('../ai/managed-ollama-runtime');
const { detectHardware, runtimeTuning } = require('../ai/hardware-profile');
const {
  MODEL_PROFILES,
  VISION_MODELS,
  canonicalModelId,
  preferredVisionModel,
  profileModels,
  recommendedProfile
} = require('../ai/model-manifest');
const { loaderSafeOllamaLibrary, resolveOllamaLibrary } = require('../ai/ollama-library');
const { createModelStorageReporter } = require('../ai/model-storage');
const { createModelInventory } = require('../ai/model-inventory');
const { createUpdateCheck, codeFingerprint, pageWorks, windowsSessionOpen } = require('./update-check');
const { createModelExam } = require('../ai/model-exam');
const { createStartHistory, startHistoryPath } = require('../ai/ai-start-history');
const { createWeeklyBackup } = require('../infrastructure/storage/weekly-backup');
const { launchManagedStart } = require('../remote/server-rescue-gateway');
const { listLibraryModels } = require('../ai/model-library');
const { reviewedExceptionStatus } = require('../ai/ollama-runtime-security');
const { startRuntimeSecurityWatch } = require('../remote/runtime-security-watch');
const { createFileExchange } = require('../remote/file-exchange');
const { startLoadWatch } = require('../remote/load-watch');
const { startBusyHost, OWN_PROCESS } = require('../remote/busy-host');
const { watchWakeTarget } = require('../remote/wake-target');
const { createProgramHistory } = require('../remote/program-history');
const { createHomeIngress } = require('../remote/home-ingress');
const { createWindowsSensorSampler, prepareSharedSensors, sharedSensorSampler } = require('../remote/windows-sensor-sampler');
const { startControlUpdateWatch } = require('../remote/control-update-channel');
recordModuleStage('ai');
const { ActionRuntime } = require('../agents/action-runtime');
const { WorkflowRuntime } = require('../agents/workflow-runtime');
const { NativeSpeechService } = require('../voice/native-speech');
const { createListening } = require('../voice/local-transcriber');
const { TalkArchive } = require('../infrastructure/storage/talk-archive');
const { LocalIntegrations, connectionsFromFile, disableConnectionInFile } = require('../plugins/local-integrations');
const { NeuralSpeechService } = require('../voice/neural-speech');
const { RemoteSpeechQueue } = require('../voice/speech-arbiter');
const { FallbackSpeechService } = require('../voice/fallback-speech');
const { QwenSpeechService } = require('../voice/qwen-speech');
const { ZonosSpeechService } = require('../voice/zonos-speech');
recordModuleStage('agents-voice');
const { TrainingStore } = require('../infrastructure/storage/training-store');
const { PersonalMemoryStore } = require('../infrastructure/storage/personal-memory-store');
const { ConversationStore } = require('../infrastructure/storage/conversation-store');
const { ProjectStore } = require('../infrastructure/storage/project-store');
const { PerformanceMetricsStore } = require('../infrastructure/storage/performance-metrics-store');
const { PrivacyTelemetry, createPrivacySpan } = require('../infrastructure/privacy-telemetry');
const { createAvailabilityMonitor } = require('../infrastructure/storage/availability-monitor');
const { SemanticResponseCache } = require('../infrastructure/storage/semantic-response-cache');
recordModuleStage('stores');
const { snapshotUserData } = require('../infrastructure/storage/version-snapshot');
const { RemoteSessionGateway, warmSystemReadings } = require('../remote/remote-session-gateway');
const { createLocalPresenceBridgeClient } = require('../remote/local-presence-bridge');
const { createRelayPublisher, startRelayReader } = require('../remote/device-notification-relay');
const { SecurityEventStore } = require('../security/security-event-store');
recordModuleStage('remote-security');
const { configureContinuityTask } = require('../infrastructure/windows/continuity-task');
const { CrashReportStore } = require('../infrastructure/storage/crash-report-store');
const { createUpdateManager } = require('../infrastructure/electron/update-manager');
const { ProcessLock, isProcessAlive, readLock } = require('../infrastructure/electron/process-lock');
const { wakeServerCore } = require('../infrastructure/electron/core-service');
const { coordinateShutdown } = require('./shutdown-coordinator');
const { runtimeWarmupPolicy, warmupRetryDelay } = require('./runtime-warmup-policy');
const { ProactiveEventBus } = require('./proactive-event-bus');
const { ProactiveSensorHub } = require('./proactive-sensor-hub');
const { createHeadlessDesktopControl } = require('./headless-desktop-control');
const { createDesktopLibraryReader } = require('./desktop-library');
const { CHANNELS } = require('./ipc-contracts');
const { takeQuickPayload } = require('./quick-prompt');
const { WebResearchService } = require('../research/web-research-service');
const { runSearchControlTask } = require('../infrastructure/windows/search-control-task');
const { createPowerLedger } = require('../infrastructure/windows/power-ledger');
const { createFlightRecorder } = require('../infrastructure/windows/flight-recorder');
const { createDisplayWatch } = require('../infrastructure/windows/display-state');
const { createEnergyLedger } = require('../infrastructure/windows/energy-ledger');
const { createEnergyMeter } = require('../infrastructure/windows/energy-meter');
const { createPowerPrice } = require('../infrastructure/windows/power-price');
const { readPowerOnHistory } = require('../infrastructure/windows/power-on-history');
const { createLogMaintenance } = require('../services/log-maintenance');
const { createDiskSpaceWatch } = require('../infrastructure/windows/disk-space-watch');
const { createArrivalWatch } = require('../infrastructure/windows/arrival-watch');
const { ImageGenerationService } = require('../ai/image-generation-service');
const { ImageSwitch } = require('../ai/image-switch');
recordModuleStage('complete');

// #endregion

// #region 02 — Composition root Electron

function bootstrapElectron({ env = process.env } = {}) {
  const appRoot = path.resolve(__dirname, '..', '..');
  const sharedDataRoot = path.resolve(String(env.NEXUS_SHARED_DATA_ROOT || app.getPath('userData')));
  const serverMode = process.argv.includes('--server');
  const deviceCoreMode = process.argv.includes('--background');
  const headlessMode = serverMode || deviceCoreMode;
  let ambientVoiceMode = process.argv.includes(AMBIENT_VOICE_ARGUMENT);
  const rendererRoot = path.join(appRoot, 'renderer-dist');
  const releaseConfigPath = path.join(appRoot, 'config', 'public-client.release.json');
  const distributionConfigPath = fs.existsSync(releaseConfigPath) ? releaseConfigPath : path.join(appRoot, 'config', 'public-client.json');
  let distributionConfig = {};
  try { distributionConfig = JSON.parse(fs.readFileSync(distributionConfigPath, 'utf8')); } catch {}
  const publicClientMode = deviceCoreMode || (!serverMode && (env.NEXUS_DISTRIBUTION_MODE === 'public'
    || (app.isPackaged && env.NEXUS_DISTRIBUTION_MODE !== 'developer')));
  const serviceUrl = String(env.NEXUS_SERVICE_URL || distributionConfig.serviceUrl || '').trim();
  const serviceFallbackUrls = String(env.NEXUS_SERVICE_FALLBACK_URLS || (distributionConfig.fallbackUrls || []).join(',')).trim();
  const managedRuntimeEnabled = !publicClientMode && (app.isPackaged || env.NEXUS_MANAGED_OLLAMA === '1')
    && env.NEXUS_USE_SYSTEM_OLLAMA !== '1';
  // Una porta per-sessione impedisce a installazioni Ollama globali, processi
  // orfani o un secondo profilo NexusNXS di essere scambiati per il runtime
  // posseduto dall'app. Il range resta esclusivamente loopback.
  const managedPort = selectManagedRuntimePort(process.pid);
  const managedBaseUrl = `http://127.0.0.1:${managedPort}`;
  // UI desktop accanto al Server (NEXUS_MANAGED_OLLAMA=0): riusa il runtime del Core invece di
  // cercarne uno sulla porta standard, dove non c'è nulla e l'app risulterebbe sempre offline.
  const coreRuntimeUrl = !publicClientMode && !headlessMode && !managedRuntimeEnabled
    && !String(env.NEXUS_OLLAMA_BASE_URL || '').trim()
    ? coreRuntimeBaseUrl(readLock(path.join(sharedDataRoot, 'headless-server.lock')), { isAlive: isProcessAlive })
    : '';
  const runtimeEnvironment = publicClientMode
    ? { ...env, NEXUS_AI_PROVIDER: 'nexus-service', NEXUS_SERVICE_URL: serviceUrl, NEXUS_SERVICE_FALLBACK_URLS: serviceFallbackUrls, NEXUS_AI_CHAT_MODEL: 'automatic', NEXUS_AI_FAST_MODEL: 'automatic', NEXUS_AI_EMBEDDING_MODEL: '' }
    : managedRuntimeEnabled
      ? { ...env, NEXUS_OLLAMA_BASE_URL: managedBaseUrl, NEXUS_OLLAMA_ALLOW_LAN: '0' }
      : coreRuntimeUrl ? { ...env, NEXUS_OLLAMA_BASE_URL: coreRuntimeUrl, NEXUS_OLLAMA_ALLOW_LAN: '0' } : env;
  const runtimeConfig = loadRuntimeConfig(runtimeEnvironment);
  // Stesse opzioni in ogni processo che usa il motore incluso: se cambiassero, Ollama ricaricherebbe il modello.
  if (managedRuntimeEnabled || coreRuntimeUrl) runtimeLoadsDirectly();
  const logger = createLogger({
    level: runtimeConfig.logging.level,
    scope: 'main',
    // I log ruotano nei dati utente e non entrano mai nella directory
    // di installazione dell'applicazione.
    filePath: path.join(sharedDataRoot, 'logs', 'nexus.log')
  });
  const proactiveEvents = new ProactiveEventBus({
    logger,
    quietHours: env.NEXUS_QUIET_HOURS === 'off' ? false : (env.NEXUS_QUIET_HOURS || '22:00-07:00')
  });
  const updateManager = createUpdateManager({
    updateUrl: String(env.NEXUS_UPDATE_URL || distributionConfig.updatesUrl || '').trim(),
    channel: ['preview', 'beta', 'stable'].includes(String(distributionConfig.channel || 'stable')) ? distributionConfig.channel : 'stable',
    manifestPublicKey: String(distributionConfig.manifestPublicKey || '').trim(),
    manifestKeyId: String(distributionConfig.manifestKeyId || '').trim(),
    // Il percorso resta locale e viene soltanto sottoposto ad hash: stabilizza
    // la coorte senza trasmettere hostname, username o identificatori hardware.
    rolloutSeed: sharedDataRoot,
    trustedRendererUrl: RENDERER_ENTRY_URL,
    healthStatePath: path.join(sharedDataRoot, 'updates', 'health.json'),
    // Solo l'app desktop è "in prova" dopo un aggiornamento: server e device core non contano gli avvii.
    bootGuard: !headlessMode,
    logger
  });
  updateManager.setWindowProvider(() => BrowserWindow.getAllWindows()[0] || null);
  app.on('render-process-gone', (_event, _contents, details) => updateManager.reportProcessGone?.(details));
  app.on('child-process-gone', (_event, details) => updateManager.reportProcessGone?.(details));
  const crashReports = new CrashReportStore({
    filePath: path.join(sharedDataRoot, 'logs', 'crash-reports.json'),
    enabled: env.NEXUS_LOCAL_CRASH_REPORTS !== '0'
  });
  app.on('render-process-gone', (_event, _contents, details) => crashReports.append('renderer', details));
  app.on('child-process-gone', (_event, details) => crashReports.append('child', details));
  // Qwen3-TTS è la voce principale dove il suo motore è presente. NEXUS_VOICE_ENGINE=zonos3 o kokoro la escludono.
  const voiceEngine = String(env.NEXUS_VOICE_ENGINE || '').trim().toLowerCase();
  const qwenRoot = process.env.NEXUS_QWEN_VOICE_ROOT || (app.isPackaged ? path.join(process.resourcesPath, 'qwen-voice') : path.join(appRoot, 'vendor', 'qwen-voice'));
  let imagesHoldGpu = () => false;
  // La voce sale sulla scheda solo accanto a un’AI già caricata: prima le toglierebbe il posto.
  const voicePlace = async () => (!managedRuntime.paused && !imagesHoldGpu() && (await managedRuntime.healthReport()).vramBytes > 4 * 1024 ** 3 ? 'gpu' : 'cpu');
  const qwenVoice = () => new QwenSpeechService({ runtimeDirectory: qwenRoot, enabled: !['kokoro', 'zonos3'].includes(voiceEngine), place: voicePlace });
  const qwenSpeechService = qwenVoice();
  const managedRuntime = new ManagedOllamaRuntime({
    // Misurato il 31/12/2026 su RX 9070 XT: AI a 79 parole al secondo, voce pronta in 0,03 s anche mentre l’AI scrive.
    voiceReserveMib: qwenSpeechService.capabilities().available ? 1_664 : 0,
    enabled: managedRuntimeEnabled,
    securityUsage: managedRuntimeSecurityUsage({ serverMode, isPackaged: app.isPackaged }),
    resourcesPath: app.isPackaged ? process.resourcesPath : path.join(appRoot, 'vendor'),
    executablePath: String(env.NEXUS_OLLAMA_EXECUTABLE_PATH || '').trim() || null,
    userDataPath: sharedDataRoot,
    logger,
    // Server: dopo l'accensione del PC il motore AI resta spento finché non lo accendi da Control.
    pauseAfterBoot: serverMode && env.NEXUS_AI_AT_BOOT !== 'on',
    port: managedRuntimeEnabled ? managedPort : 11434
  });
  const smokeTest = env.NEXUS_SMOKE_TEST === '1';
  const smokeStagePath = smokeTest ? String(env.NEXUS_SMOKE_STAGE_PATH || '').trim() : '';
  const startupSpans = [];
  const startupTraceId = createPrivacySpan().traceId;
  let previousStage = { wall: Date.now(), monotonic: performance.now() }, startupSpanSink = null;
  const recordSmokeStage = (stage) => {
    const current = { wall: Date.now(), monotonic: performance.now() };
    const span = createPrivacySpan({ name: `startup.${stage}`, startedAt: previousStage.wall,
      endedAt: previousStage.wall + Math.max(0, current.monotonic - previousStage.monotonic),
      attributes: { component: 'bootstrap', operation: stage, outcome: 'success' }, context: { traceId: startupTraceId } });
    previousStage = current;
    if (startupSpanSink) startupSpanSink(span); else if (startupSpans.length < 32) startupSpans.push(span);
    if (!smokeStagePath) return;
    try {
      fs.mkdirSync(path.dirname(smokeStagePath), { recursive: true });
      fs.appendFileSync(smokeStagePath, `${Date.now()} ${stage}\n`, 'utf8');
    } catch {}
  };
  recordSmokeStage('bootstrap-created');
  const screenshotPath = env.NEXUS_SCREENSHOT_PATH || '';
  const accessibilityReportPath = env.NEXUS_ACCESSIBILITY_REPORT_PATH || '';
  const smokeView = env.NEXUS_SMOKE_VIEW || '';
  const smokeViewport = {
    width: Number(env.NEXUS_SMOKE_WIDTH) || 0,
    height: Number(env.NEXUS_SMOKE_HEIGHT) || 0
  };
  let headlessLock = null;
  let desktopUiLock = null;
  let ambientVoiceActivated = false;
  let ambientVoiceBecameActive = false;
  let ambientVoiceShutdownTimer = null;
  let headlessShutdownRequested = false;
  let actionRuntime;
  let workflowRuntime;
  let remoteGatewayInstance = null;
  let stopNotificationRelay = null;
  const bridgeSecretProtection = createSafeStorageSecretProtection(safeStorage);
  const presenceBridgeClient = createLocalPresenceBridgeClient({
    sharedDataRoot,
    logger,
    unprotectSecret: bridgeSecretProtection.unprotectSecret
  });
  const desktopLibrary = createDesktopLibraryReader({ sharedDataRoot });
  const headlessDesktopControl = createHeadlessDesktopControl({
    appRoot,
    sharedDataRoot,
    env,
    bridgeClient: presenceBridgeClient,
    library: desktopLibrary
  });
  const attachUiShutdownRequest = (lock) => lock?.onShutdownRequested(() => {
    logger.info('Chiusura coordinata dell interfaccia NexusNXS richiesta dal controllo privato.');
    app.quit();
  });
  const promoteAmbientWindow = () => {
    if (!ambientVoiceMode) return true;
    const promoted = new ProcessLock({ filePath: path.join(sharedDataRoot, 'desktop-ui.lock') });
    if (!promoted.acquire()) return false;
    desktopUiLock?.release();
    desktopUiLock = promoted;
    attachUiShutdownRequest(desktopUiLock);
    ambientVoiceMode = false;
    ambientVoiceActivated = false;
    ambientVoiceBecameActive = false;
    if (ambientVoiceShutdownTimer) clearTimeout(ambientVoiceShutdownTimer);
    ambientVoiceShutdownTimer = null;
    return true;
  };
  // Domanda dalla barra rapida (Presence): letta una volta sola e inviata al renderer appena carico.
  const deliverQuickPrompt = (window) => {
    const payload = takeQuickPayload(sharedDataRoot);
    if (!payload) return;
    let waited = 0;
    const send = () => {
      if (window.isDestroyed?.()) return;
      // All'avvio a freddo i gestori IPC arrivano poco dopo la finestra: si attende fino a 5 s per non perdere la cattura.
      if (payload.image && !ipcServices && waited < 20) { waited += 1; setTimeout(send, 250); return; }
      // Cattura dello schermo: registrata come allegato immagine di questa finestra (scade in 30 minuti).
      const attachment = payload.image && ipcServices?.registerImageAttachment
        ? ipcServices.registerImageAttachment({ senderId: window.webContents.id, name: 'Schermo.jpg', mime: 'image/jpeg', data: payload.image })
        : null;
      window.webContents.send(CHANNELS.quickPrompt, { text: payload.text, ...(attachment ? { attachment } : {}) });
    };
    if (window.webContents.isLoadingMainFrame?.()) window.webContents.once('did-finish-load', () => setTimeout(send, 400));
    else send();
  };
  const deliverWakeWordActivation = ({ window, commandLine = [], initial = false } = {}) => {
    if (!window || window.isDestroyed?.()) return false;
    try { deliverQuickPrompt(window); } catch (error) { logger.warn('Barra rapida: domanda non consegnata.', { error }); }
    const argument = commandLine.find((value) => String(value || '').startsWith(WAKE_WORD_ARGUMENT_PREFIX));
    if (!argument) {
      if (!initial && ambientVoiceMode) return !promoteAmbientWindow();
      return false;
    }
    const ticket = String(argument).slice(WAKE_WORD_ARGUMENT_PREFIX.length);
    if (!presenceBridgeClient.verifyActivationTicket(ticket, 'voice')) {
      logger.warn('Richiamo vocale Presence rifiutato: ticket non valido o gia usato.');
      return false;
    }
    ambientVoiceActivated = true;
    if (ambientVoiceShutdownTimer) clearTimeout(ambientVoiceShutdownTimer);
    ambientVoiceShutdownTimer = setTimeout(() => {
      ambientVoiceShutdownTimer = null;
      if (ambientVoiceMode && !ambientVoiceBecameActive) app.quit();
    }, 45_000);
    ambientVoiceShutdownTimer.unref?.();
    const notify = () => {
      if (!window.isDestroyed?.()) window.webContents.send('nexus:wake-word-activation', {
        source: 'local-windows-sapi', detectedAt: Date.now()
      });
    };
    if (window.webContents.isLoadingMainFrame?.()) window.webContents.once('did-finish-load', notify);
    else notify();
    return true;
  };
  let ipcServices = null;
  let storeCloseables = [];
  let maintenanceWarmup = null;
  let aiWarmup = null;
  let aiKeepWarm = null;
  let speechWarmup = null;
  let busyHost = null;
  let proactiveUnsubscribe = null;
  let proactiveSensorHub = null;
  let availabilityMonitor = null;
  let flightRecorder = null;
  let energyLedger = null;
  const proactivePowerListeners = [];
  const whisperDirectory = app.isPackaged
    ? path.join(process.resourcesPath, 'whisper', 'windows-x64')
    : path.join(appRoot, 'vendor', 'whisper', 'windows-x64');
  const speechService = new NativeSpeechService({ whisperDirectory });
  const remoteTranscriptionService = createListening({
    directoryOf: (name) => (app.isPackaged ? path.join(process.resourcesPath, name) : path.join(appRoot, 'vendor', name)),
    fallback: new NativeSpeechService({ whisperDirectory }), logger
  });
  const pythonRuntimeDirectory = app.isPackaged
    ? path.join(process.resourcesPath, 'python', 'windows-x64')
    : path.join(appRoot, ...pythonRuntimeManifest.runtimeDirectory.split('/'));
  const kokoroSpeechService = new NeuralSpeechService({
    workerPath: app.isPackaged
      ? path.join(process.resourcesPath, 'kokoro', 'worker.py')
      : path.join(appRoot, 'src', 'voice', 'neural-worker.py'),
    runtimeDirectory: app.isPackaged
      ? path.join(process.resourcesPath, 'kokoro')
      : path.join(appRoot, 'vendor', 'kokoro'),
    pythonRuntimeDirectory
  });
  // ZONOS3-Mini (processore) parla le lingue che mancano alla voce principale e ne è la riserva; dopo viene Kokoro.
  const zonosRoot = process.env.NEXUS_ZONOS_ROOT || (app.isPackaged ? path.join(process.resourcesPath, 'zonos3') : path.join(appRoot, 'vendor', 'zonos3'));
  const zonosEnabled = voiceEngine !== 'kokoro';
  const zonosSpeechService = new ZonosSpeechService({ runtimeDirectory: zonosRoot, enabled: zonosEnabled });
  const neuralSpeechService = new FallbackSpeechService({ primary: qwenSpeechService, fallback: new FallbackSpeechService({ primary: zonosSpeechService, fallback: kokoroSpeechService }) });
  // Motori separati dal desktop; 24 kHz come la riserva: stessa banda di prima per chi ascolta da fuori casa.
  const remoteNeuralSpeech = new FallbackSpeechService({ primary: qwenVoice(), fallback: new FallbackSpeechService({
    primary: new ZonosSpeechService({ runtimeDirectory: zonosRoot, enabled: zonosEnabled, sampleRate: 24_000 }),
    fallback: new NeuralSpeechService({ runtimeDirectory: kokoroSpeechService.runtimeDirectory, workerPath: kokoroSpeechService.workerPath, pythonRuntimeDirectory })
  }) });
  const remoteSpeechQueue = new RemoteSpeechQueue({ neural: remoteNeuralSpeech });
  /** Spegnere l’AI libera anche la voce: da sola terrebbe più di un gigabyte di RAM per nulla. */
  const pauseAi = (options) => { managedRuntime.pause(options); remoteNeuralSpeech.release(); };
  const registry = new AIProviderRegistry()
    .register('ollama', (config) => new OllamaProvider(config))
    .register('nexus-service', (config) => new NexusServiceProvider({ ...config, service: { ...config.service, privateDoor: readPrivateDoor } }));
  const aiRuntime = new AIRuntime({ registry, logger });
  aiRuntime.initialize(runtimeConfig.ai);
  // Only state names cross the authenticated local bridge: never prompts,
  // responses or model details. The UI publishes richer voice/action states.
  let activitySync = Promise.resolve(), pendingActivity = null, publishingActivity = false;
  const publishActivity = (state) => {
    pendingActivity = state;
    if (publishingActivity) return;
    publishingActivity = true;
    activitySync = (async () => {
      try {
        while (pendingActivity !== null) {
          const next = pendingActivity; pendingActivity = null;
          await presenceBridgeClient.sync({ state: next, activityOnly: true }).catch(() => {});
        }
      } finally { publishingActivity = false; }
    })();
  };
  const stopActivitySync = headlessMode ? aiRuntime.subscribeActivity(publishActivity) : () => {};
  // La ricerca resta nel motore della workstation: i client pubblici non
  // ricevono chiavi, non invocano provider terzi e rimangono renderer leggeri.
  const webResearchService = new WebResearchService({
    ...runtimeConfig.research,
    enabled: runtimeConfig.research.enabled && !publicClientMode,
    logger
  });
  let shutdownPromise = null;
  const shutdownApplication = () => {
    if (shutdownPromise) return shutdownPromise;
    stopActivitySync();
    if (ambientVoiceShutdownTimer) clearTimeout(ambientVoiceShutdownTimer);
    ambientVoiceShutdownTimer = null;
    aiWarmup?.cancel();
    if (aiKeepWarm) clearInterval(aiKeepWarm);
    speechWarmup?.cancel();
    maintenanceWarmup?.cancel();
    busyHost?.stop();
    shutdownPromise = coordinateShutdown({
      logger,
      services: [
        { label: 'richieste e comandi', run: () => ipcServices?.shutdown()
          || Promise.allSettled([workflowRuntime?.shutdown?.(), actionRuntime?.shutdown?.(), aiRuntime.shutdown()]) },
        { label: 'riconoscimento vocale', run: () => speechService.shutdown?.() ?? speechService.stop() },
        { label: 'trascrizione remota', run: () => remoteTranscriptionService.shutdown() },
        { label: 'voce neurale', run: () => neuralSpeechService.shutdown() },
        { label: 'voce remota', run: () => remoteSpeechQueue.shutdown() },
        { label: 'sessione remota', run: () => { stopNotificationRelay?.(); return remoteGatewayInstance?.stop(); } },
        { label: 'bridge presenza', run: async () => {
          if (headlessMode) publishActivity('idle');
          await activitySync;
          presenceBridgeClient.close();
        } },
        { label: 'runtime AI gestito', run: () => managedRuntime.shutdown() },
        { label: 'sensori proattivi', run: () => proactiveSensorHub?.stop() },
        { label: 'eventi proattivi', run: () => {
          proactiveUnsubscribe?.();
          for (const [name, listener] of proactivePowerListeners.splice(0)) powerMonitor.removeListener(name, listener);
          proactiveEvents.close();
        } },
        { label: 'aggiornamenti', run: () => updateManager.stop?.() },
        { label: 'monitor disponibilita', run: () => availabilityMonitor?.stop() },
        { label: 'scatola nera', run: () => flightRecorder?.stop() },
        { label: 'registro della corrente', run: () => energyLedger?.stop() }
      ],
      stores: storeCloseables.splice(0),
      // Il lock viene rilasciato per ultimo: un secondo avvio non può entrare
      // mentre gateway, database o runtime AI stanno ancora terminando.
      finalizers: [
        { label: 'lock UI', run: () => desktopUiLock?.release() },
        { label: 'lock Core', run: () => headlessLock?.release() }
      ]
    });
    return shutdownPromise;
  };

  return startAppLifecycle({
    logger,
    trustedRendererUrl: RENDERER_ENTRY_URL,
    // Il server headless deve convivere con la UI desktop: il task pianificato
    // ne impedisce già i duplicati, mentre il lock Electron resta riservato
    // alle sole finestre interattive.
    singleInstance: !smokeTest && !headlessMode,
    // La X chiude sempre il client desktop. Il server headless, se installato,
    // è un processo indipendente e non viene terminato dal client grafico.
    shouldKeepAlive: () => shouldKeepApplicationAlive({ headless: headlessMode }),
    headless: headlessMode,
    onExternalActivation: deliverWakeWordActivation,
    onShutdown: shutdownApplication,
    createWindow: () => {
      const window = createMainWindow({
        rendererUrl: RENDERER_ENTRY_URL,
        smokeTest,
        startHidden: ambientVoiceMode,
        screenshotPath,
        accessibilityReportPath,
        smokeViewport,
        smokeView,
        logger
      });
      return window;
    },
    onReady: async ({ showPrimaryWindow }) => {
      recordSmokeStage('electron-ready');
      // Stesso URL fidato, UI scelta dalla preferenza: classica o cosmica condivisa con il web.
      registerRendererProtocol(rendererRoot);
      registerSandboxProtocol();
      proactiveUnsubscribe = proactiveEvents.subscribe((proactiveEvent) => {
        for (const window of BrowserWindow.getAllWindows()) {
          if (!window.isDestroyed() && window.webContents.getURL() === RENDERER_ENTRY_URL) {
            window.webContents.send('nexus:proactive-event', proactiveEvent);
          }
        }
        // Anche il Core headless inoltra soltanto metadati ai dispositivi
        // Console autenticati; il canale pubblico Chat non riceve telemetria.
        remoteGatewayInstance?.broadcast?.({ type: 'proactive-event', event: proactiveEvent }, 'console');
      });
      const registerPowerSignal = (name, type, metadata) => {
        const listener = () => proactiveEvents.publish(type, metadata);
        powerMonitor.on(name, listener);
        proactivePowerListeners.push([name, listener]);
      };
      registerPowerSignal('resume', 'system.resume', { state: 'available', summary: 'Sistema nuovamente disponibile' });
      registerPowerSignal('suspend', 'system.suspend', { state: 'suspended', summary: 'Sistema in sospensione' });
      registerPowerSignal('on-ac', 'power.source', { source: 'ac', summary: 'Alimentazione collegata' });
      registerPowerSignal('on-battery', 'power.source', { source: 'battery', summary: 'Alimentazione a batteria' });
      if (headlessMode) {
        headlessLock = new ProcessLock({
          filePath: path.join(sharedDataRoot, 'headless-server.lock')
        });
        if (!headlessLock.acquire()) {
          logger.info('Server NexusNXS già attivo; il secondo avvio termina senza creare processi duplicati.');
          app.quit();
          return;
        }
      } else if (!smokeTest) {
        desktopUiLock = new ProcessLock({
          filePath: path.join(sharedDataRoot, ambientVoiceMode ? 'ambient-voice-ui.lock' : 'desktop-ui.lock')
        });
        if (!desktopUiLock.acquire()) {
          logger.info('Interfaccia NexusNXS gia attiva; il secondo avvio viene inoltrato alla finestra esistente.');
          app.quit();
          return;
        }
        attachUiShutdownRequest(desktopUiLock);
        // La UI completa resta un processo on-demand. Avviando qui la shell
        // leggera, la X può liberare WebGL, voce e richieste AI mentre tray e
        // visualizer continuano a rappresentare NexusNXS senza duplicare il Core.
        launchSystemPresence({ appRoot, env })
          .catch((error) => logger.warn('Presence non avviata insieme alla UI; il client resta comunque utilizzabile.', { error }));
      }
      const coreDescriptor = readLock(path.join(sharedDataRoot, 'headless-server.lock'));
      const independentCoreRunning = !headlessMode && Boolean(coreDescriptor && isProcessAlive(coreDescriptor.pid));
      const hardwareProfile = await detectHardware({
        app,
        storagePath: managedRuntimeEnabled ? sharedDataRoot : app.getPath('home'),
        cachePath: path.join(sharedDataRoot, 'hardware-profile.json')
      });
      recordSmokeStage('hardware-ready');
      const tuning = runtimeTuning(hardwareProfile);
      managedRuntime.configureHardware(tuning);
      const profileId = recommendedProfile(hardwareProfile);
      const requiredModels = publicClientMode ? [] : profileModels(MODEL_PROFILES[profileId]);
      let modelStorageReport = null;
      // Librerie dei modelli (attiva e portatile, anche coincidenti) per lo stato e l’elenco in Control.
      let modelLibraries = [];
      if (managedRuntimeEnabled) {
        const libraryOptions = { env, preferredDriveRoots: [path.resolve(appRoot, '..')] };
        const existingLibrary = resolveOllamaLibrary(requiredModels, libraryOptions);
        if (existingLibrary.existing) {
          managedRuntime.setModelsPath(loaderSafeOllamaLibrary(existingLibrary.path, { projectRoot: appRoot }));
          // La copia portatile è quella che si troverebbe senza l'override della copia veloce.
          const portableLibrary = resolveOllamaLibrary(requiredModels, { ...libraryOptions, env: { ...env, NEXUS_OLLAMA_MODELS: '' } });
          modelLibraries = [existingLibrary.path, portableLibrary.existing ? portableLibrary.path : existingLibrary.path];
          modelStorageReport = createModelStorageReporter({
            activeLibrary: existingLibrary.path,
            portableLibrary: portableLibrary.existing ? portableLibrary.path : existingLibrary.path,
            imageStatePath: path.join(sharedDataRoot, 'runtime', 'image-model-storage.json'),
            imagePidPath: path.resolve(appRoot, '..', '.services', 'comfyui', 'nexusnxs-image.pid')
          });
        }
      }
      const managedRuntimeState = await managedRuntime.start();
      recordSmokeStage('runtime-ready');
      // Backup settimanale cifrato su un disco diverso dai dati (quello dei modelli). Un ripristino scelto da Control si
      // applica qui, prima che chat, memoria e progetti vengano aperti, dopo aver salvato lo stato attuale.
      let weeklyBackup = null;
      if (serverMode) {
        const backupRoot = String(env.NEXUS_BACKUP_ROOT || '').trim()
          || (modelLibraries[0] ? path.join(path.parse(modelLibraries[0]).root, 'NexusNXS', 'backups') : path.join(sharedDataRoot, 'backups', 'settimanali'));
        weeklyBackup = createWeeklyBackup({
          dataRoot: sharedDataRoot,
          backupRoot,
          secrets: bridgeSecretProtection,
          logger,
          notify: (kind) => remoteGatewayInstance?.deviceNotifications?.publish(kind, { reference: `${kind}-${Date.now()}` })
        });
        try { weeklyBackup.applyPendingRestore(); } catch (error) { logger.error('Controllo del ripristino non riuscito.', { error }); }
      }
      // Storico delle accensioni del motore AI: Control lo mostra come grafico.
      const aiStartHistory = createStartHistory({ file: startHistoryPath(sharedDataRoot), logger });
      const localData = localDataLayout(sharedDataRoot);
      // Finché non si sceglie una cartella, le azioni sui file restano in uno spazio vuoto e separato dai dati.
      fs.mkdirSync(localData.workspace, { recursive: true });
      recordSmokeStage('storage-ready');
      const trainingStore = new TrainingStore({
        filePath: path.join(localData.database, 'training-examples.jsonl')
      });
      const communityFeedbackStore = new TrainingStore({
        filePath: path.join(localData.database, 'community-feedback-quarantine.jsonl')
      });
      const memoryStore = new PersonalMemoryStore({
        filePath: path.join(localData.database, 'personal-memory.sqlite3')
      });
      const conversationStore = new ConversationStore({
        filePath: path.join(localData.database, 'conversations.sqlite3')
      });
      // I discorsi con l’assistente stanno solo sul PC del proprietario: l'app pubblica non ne ha.
      const talkArchive = publicClientMode ? null : new TalkArchive({ filePath: path.join(localData.database, 'talk.sqlite3') });
      const projectStore = new ProjectStore({
        filePath: path.join(localData.database, 'projects.sqlite3')
      });
      const securityEventStore = new SecurityEventStore({
        filePath: path.join(localData.logs, 'security-audit.jsonl')
      });
      const performanceStore = new PerformanceMetricsStore({
        filePath: path.join(localData.database, 'performance-metrics.sqlite3'),
        legacyFilePath: path.join(localData.logs, 'performance-metrics.jsonl')
      });
      const privacyTelemetry = new PrivacyTelemetry({
        sampleRate: Number(env.NEXUS_TELEMETRY_SAMPLE_RATE ?? 0.1),
        exporter: (span) => {
          performanceStore.recordSpan(span);
          if (span.name !== 'guest.response') return;
          performanceStore.record({
          kind: 'remote',
          mode: span.attributes.tier || 'fast',
          durationMs: span.durationMs,
          success: span.attributes.outcome === 'success'
          });
        }
      });
      startupSpanSink = span => performanceStore.recordSpan(span);
      const startupTelemetry = new PrivacyTelemetry({ sampleRate: 1, exporter: startupSpanSink });
      for (const span of startupSpans.splice(0)) startupSpanSink(span);
      const responseCache = new SemanticResponseCache({
        filePath: path.join(localData.database, 'response-cache.sqlite3'),
        encrypt: safeStorage.isEncryptionAvailable() ? (value) => safeStorage.encryptString(value).toString('base64') : null,
        decrypt: safeStorage.isEncryptionAvailable() ? (value) => safeStorage.decryptString(Buffer.from(value, 'base64')) : null
      });
      storeCloseables = [
        { label: 'cronologia', close: () => conversationStore.close() },
        { label: 'memoria personale', close: () => memoryStore.close() },
        { label: 'discorsi con NexusNXS', close: () => talkArchive?.close() },
        { label: 'cache risposte', close: () => responseCache.close() },
        { label: 'metriche prestazioni', close: () => performanceStore.close() }
      ];
      const aiWarmupPolicy = runtimeWarmupPolicy({
        publicClientMode,
        serverMode,
        managedRuntimeAvailable: managedRuntimeState.available,
        performanceLevel: hardwareProfile.performanceLevel,
        keepAlive: tuning.keepAlive
      });
      const imageGenerationService = ImageGenerationService.fromEnvironment(env);
      // Una sola GPU per chat e immagini: il modello linguistico cede la VRAM mentre si disegna
      // (mai durante una risposta) e la riprende dalla cache RAM al messaggio successivo.
      imagesHoldGpu = () => imageGenerationService.holdingGpu;
      imageGenerationService.releaseChatMemory = (options) => { remoteNeuralSpeech.leaveGpu(); return aiRuntime.releaseMemory(options); };
      imageGenerationService.restoreChatMemory = () => ipcServices?.warmupAI?.({ preserveLoadedModel: true })
        ?.catch?.((error) => logger.warn('Ripristino del modello dopo l’immagine rimandato.', { error }));
      // Durante la finestra immagini una risposta in arrivo riprende subito la GPU (ComfyUI si chiude).
      aiRuntime.beforeRequest = () => (imageGenerationService.holdingGpu ? imageGenerationService.yieldGpu({ restore: false }) : null);
      // Sul server ComfyUI è un servizio su richiesta: non parte con il server, si accende al preriscaldamento o
      // alla prima immagine e si ferma dopo 3 minuti senza immagini (stdio ignorato, perché ComfyUI erediterebbe
      // una pipe e il comando non terminerebbe mai).
      imageGenerationService.ownerSwitch = new ImageSwitch({
        filePath: serverMode ? path.join(localData.root, 'image-switch.json') : '',
        follows: () => !managedRuntimeEnabled || !managedRuntime.paused
      });
      const imageManager = path.join(appRoot, 'scripts', 'manage-local-image-service.ps1');
      if (serverMode && process.platform === 'win32' && fs.existsSync(imageManager)) {
        const shell = [path.join(env.ProgramFiles || 'C:\\Program Files', 'PowerShell', '7', 'pwsh.exe')].find((candidate) => fs.existsSync(candidate)) || 'pwsh.exe';
        const runImageManager = (action) => new Promise((resolve, reject) => {
          const child = spawnProcess(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', imageManager, '-Action', action], { windowsHide: true, stdio: 'ignore' });
          child.once('error', reject);
          child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Gestione immagini ${action}: codice ${code}`))));
        });
        imageGenerationService.attachProcessControl({
          start: () => { logger.info('Generatore immagini: riaccensione su richiesta.'); return runImageManager('start'); },
          stop: () => { logger.info('Generatore immagini: arresto dopo inattività, risorse liberate.'); return runImageManager('stop'); }
        }, { idleMs: 3 * 60_000 });
      }
      // Ponte locale finestra ↔ server per le richieste di consenso dell'agente (vedi agents/approval-relay).
      const approvalRelay = createApprovalRelay({ directory: path.join(localData.root, 'agent-relay') });
      // Risorse per Control: storico di 24 ore e modalità gioco (libera la GPU e sospende il mantenimento del modello).
      const resourceMonitor = new ResourceMonitor({
        imageService: imageGenerationService,
        modelReport: () => managedRuntime.healthReport(),
        // Motore AI spento dal proprietario: la GPU è già libera, la modalità gioco riesce subito (non «occupato»).
        releaseChat: () => (remoteNeuralSpeech.leaveGpu(), managedRuntime.paused ? Promise.resolve(true) : aiRuntime.releaseMemory().then((result) => Array.isArray(result?.released))),
        warmChat: () => ipcServices?.warmupAI?.({ preserveLoadedModel: true }),
        aiOff: () => managedRuntime.paused === true,
        // Soglia del risparmio automatico di VRAM scelta in Control (sopravvive ai riavvii).
        settingsPath: path.join(localData.root, 'resource-settings.json'),
        // Solo il server misura e conserva: le finestre aperte non scrivono lo stesso file.
        historyPath: serverMode ? path.join(sharedDataRoot, 'metrics', 'resource-history.json') : '',
        // Temperature CPU/GPU nello storico delle 24 ore: stesso campionatore della telemetria live.
        readTemperatures: () => sharedSensorSampler().next()
      });
      if (serverMode) {
        resourceMonitor.startHistory();
        void prepareSharedSensors(path.join(sharedDataRoot, 'runtime')).then(warmSystemReadings);
      }
      // Solo le richieste vere contano come uso: il mantenimento passa da preloadModel, non da qui.
      aiRuntime.subscribeActivity(() => resourceMonitor.noteAiUse());
      const remoteGateway = new RemoteSessionGateway({
        agentApprovals: approvalRelay,
        resourceMonitor,
        statePath: path.join(localData.root, 'remote-access.json'),
        admissionDirectory: serverMode ? path.join(sharedDataRoot, 'runtime') : '',
    requireDeviceKeys: true,
        // Due ingressi: quello pubblico lo apre e lo chiude il proprietario da Control; dal suo PC si entra dalla porta privata.
        publicSwitch: true,
        privateDoorPath: serverMode ? PRIVATE_DOOR_PATH : '',
        conversationStore,
        talkArchive,
        textEmbeddingModel: () => ipcServices?.embeddingModel?.() || '',
        performanceStore,
        telemetry: privacyTelemetry,
        communityFeedbackStore,
        responseCache,
        securityEventStore,
        modelProvider: async () => {
          await assertRuntimeAdmission(managedRuntime, { provider: runtimeConfig.ai.provider, requireDistribution: true });
          return aiRuntime.listModels();
        },
        imageGenerationService,
        imageCapabilityProvider: () => imageGenerationService.capabilityState(),
        researchAvailable: webResearchService?.enabled !== false,
        researchCapabilityProvider: () => webResearchService.capabilityState(),
        researchProbe: () => webResearchService.probeLive(),
        webImageSearch: webResearchService.enabled ? (query, options) => webResearchService.searchImages(query, options) : null,
        // Ricerca per significato dal web: stesso modello di embedding locale del desktop.
        textEmbedder: (texts, options) => ipcServices?.embedSearchTexts ? ipcServices.embedSearchTexts(texts, options) : { vectors: [], model: null },
        voiceTranscriber: ({ audio, language = 'auto', timeoutSeconds = 55, signal, hint = '' }) => privacyTelemetry.measure('voice.stt',
          { component: 'voice', operation: 'transcribe', transport: 'http' }, () => {
          // Ad AI spenta si capisce comunque un ordine a voce, ma la voce del PC non si carica.
          if (!managedRuntime.paused) remoteNeuralSpeech.warmUp();
          return remoteTranscriptionService.transcribeAudio({
          audio,
          language,
          timeoutSeconds,
          signal,
          hint
        }); }),
        voiceWarmUp: () => { void remoteTranscriptionService.warmUp(); if (!managedRuntime.paused) remoteNeuralSpeech.warmUp(); },
        voiceSynthesizer: (request) => privacyTelemetry.measure('voice.tts', { component: 'voice', operation: 'synthesize', transport: 'http' },
          () => remoteSpeechQueue.synthesize({ ...request, delivery: request.delivery || 'warm' })),
        voiceInputCapabilityProvider: () => remoteTranscriptionService.audioAvailable(),
        voiceCapabilityProvider: () => !remoteSpeechQueue.disposed
          && remoteNeuralSpeech.capabilities().available,
        // Il listener headless può accettare health check immediatamente, ma
        // /readyz resta onesto finché il preload del modello rapido non termina.
        readinessProvider: () => {
          // Motore spento dal proprietario: «paused», che il watchdog rispetta senza riavviare il server.
          if (managedRuntime.paused) return { ready: false, status: 'paused' };
          if (!aiWarmupPolicy.requiresReadiness) return true;
          const readiness = ipcServices?.aiReadiness?.();
          return readiness ? { ready: readiness.ready === true, status: readiness.status } : false;
        },
        // Pannello salute: recuperi e VRAM dal runtime, più lo stato del watchdog esterno (se presente).
        runtimeHealthProvider: async () => {
          const report = await managedRuntime.healthReport();
          let watchdog = null;
          try {
            const saved = JSON.parse(fs.readFileSync(path.join(sharedDataRoot, 'metrics', 'watchdog-state.json'), 'utf8'));
            const hourAgo = Date.now() - 3_600_000;
            watchdog = {
              failures: Number(saved.failures) || 0,
              restartsLastHour: (Array.isArray(saved.restarts) ? saved.restarts : []).filter((at) => Date.parse(at) > hourAgo).length,
              checkedAt: Date.parse(saved.checkedAt) || null
            };
          } catch { watchdog = null; }
          let storage = null;
          try { storage = modelStorageReport ? modelStorageReport() : null; } catch { storage = null; }
          // Scadenza delle eccezioni revisionate: Control avvisa prima che il gate blocchi il runtime.
          const securityExceptions = managedRuntimeEnabled
            ? { ...reviewedExceptionStatus(), ...(managedRuntime.securityAdmission ? { runtime: managedRuntime.securityAdmission } : {}) }
            : null;
          return { ...report, watchdog, storage, securityExceptions };
        },
        // Il server puo aprire le due applicazioni autorizzate anche quando la
        // Presence visiva e spenta; se viene avviata manualmente, il bridge
        // autenticato estende il contratto con i controlli del nucleo/display.
        presenceStatusProvider: () => headlessDesktopControl.status(),
        presenceLibraryProvider: () => desktopLibrary.read(),
        presenceActionExecutor: (command) => headlessDesktopControl.execute(command),
        serviceControlExecutor: headlessMode ? async (action, { minutes = 0 } = {}) => {
          // Da spenta: chi la accende la accende per sé, l'ingresso degli altri si richiude (lo fa il gateway).
          const woke = managedRuntimeEnabled && managedRuntime.paused;
          // La ricerca web segue il motore; se non risponde, l'AI parte lo stesso.
          const followSearch = (state) => Promise.resolve().then(() => runSearchControlTask(state))
            .catch((error) => logger.warn('La ricerca web non ha seguito il motore AI.', { state, error }))
            .finally(() => webResearchService.expectChange());
          // Flusso AI: il motore si spegne, si riaccende o si riavvia senza toccare il server e il collegamento di Control.
          if (action === 'ai-stop' || action === 'ai-start' || action === 'ai-restart') {
            if (!managedRuntimeEnabled) return { status: 'unsupported', message: 'Il motore AI non è gestito da NexusNXS su questo PC.' };
            if (action === 'ai-stop') {
              pauseAi({ minutes });
              // Le immagini seguono il motore, se il proprietario non le ha scelte a parte.
              void imageGenerationService.settleSwitch();
              // Una pausa a tempo finisce da sola: la ricerca resta pronta per quando il motore torna.
              if (!minutes) void followSearch('stop');
              return minutes
                ? { status: 'ai-paused', until: managedRuntime.pausedUntil, message: `Motore AI spento per ${minutes / 60} ${minutes === 60 ? 'ora' : 'ore'}: poi si riaccende da solo.` }
                : { status: 'ai-paused', message: 'Motore AI spento. Control resta collegato al PC.' };
            }
            if (action === 'ai-restart') managedRuntime.pause();
            if (action === 'ai-start') void followSearch('start');
            // L'accensione (gate di sicurezza e caricamento del modello) prosegue in background: Control segue lo stato live.
            // Lo storico misura ogni accensione: verifica e avvio del runtime, poi il modello in memoria video.
            void aiStartHistory.measure({
              source: 'control',
              startRuntime: () => managedRuntime.resume(),
              warmup: () => { remoteNeuralSpeech.warmUp(); return ipcServices?.warmupAI?.(); },
              quick: () => managedRuntime.lastScanReused
            }).catch((error) => logger.warn('Riaccensione del motore AI non completata.', { error }));
            return action === 'ai-start'
              ? { status: 'ai-starting', woke, message: 'Motore AI e ricerca web in accensione: pronti tra pochi secondi.' }
              : { status: 'ai-restarting', message: 'Motore AI in riavvio: pronto tra pochi secondi.' };
          }
          if (action === 'all-start' || action === 'all-stop') {
            // Tutto tranne PC e server: ogni parte prosegue anche se un'altra non risponde, l'esito dice cosa non è partito.
            const failed = [], parts = [], part = (name, work) => parts.push(Promise.resolve().then(work).catch(() => { failed.push(name); logger.warn('Una parte non ha seguito il comando.', { part: name, action }); }));
            if (action === 'all-stop') {
              if (managedRuntimeEnabled) pauseAi();
              part('immagini', () => imageGenerationService.setSwitch(managedRuntimeEnabled ? null : false));
              part('ricerca', () => runSearchControlTask('stop'));
            } else {
              // Accese insieme al motore: ComfyUI si sveglia con la prima richiesta.
              part('immagini', () => imageGenerationService.setSwitch(true));
              part('ricerca', () => runSearchControlTask('start'));
              // Solo se il motore è in pausa: se è già acceso non si tocca (niente riavvio involontario).
              if (managedRuntimeEnabled && managedRuntime.paused) {
                void aiStartHistory.measure({
                  source: 'control',
                  startRuntime: () => managedRuntime.resume(),
                  warmup: () => { remoteNeuralSpeech.warmUp(); return ipcServices?.warmupAI?.(); },
                  quick: () => managedRuntime.lastScanReused
                }).catch((error) => logger.warn('Accensione del motore AI non completata.', { error }));
              } else {
                // Già acceso: si prepara ciò che nel frattempo si è riposato, senza ricaricare il modello.
                remoteNeuralSpeech.warmUp();
                void ipcServices?.warmupAI?.({ preserveLoadedModel: true })?.catch?.(() => null);
              }
            }
            // Le parti vanno insieme e Control non aspetta la più lenta: dopo un attimo segue le luci vere.
            await Promise.race([Promise.all(parts), new Promise((resolve) => { setTimeout(resolve, 400); })]);
            webResearchService.expectChange();
            void Promise.all(parts).then(() => webResearchService.expectChange());
            const note = failed.length ? ` Non riuscito: ${failed.join(' e ')}.` : '';
            return action === 'all-start'
              ? { status: 'all-starting', woke, message: `Accendo motore AI, ricerca e immagini: pronti tra pochi secondi.${note}` }
              : { status: 'all-stopping', message: `Spengo motore AI, ricerca e immagini: memoria libera tra pochi secondi.${note}` };
          }
          if (action === 'search-start' || action === 'search-stop') {
            // Attività di Windows separata dal server, così un suo riavvio non ferma la ricerca; installata una volta con scripts/manage-search-control-task.ps1 -Action install.
            await runSearchControlTask(action === 'search-start' ? 'start' : 'stop');
            webResearchService.expectChange();
            return action === 'search-start'
              ? { status: 'search-starting', message: 'Ricerca locale in accensione.' }
              : { status: 'search-stopping', message: 'Ricerca locale in spegnimento.' };
          }
          if (action !== 'stop') throw Object.assign(new Error('Azione servizio non consentita.'), { code: 'SERVICE_ACTION_NOT_ALLOWED' });
          // Senza server ComfyUI non serve: si spegne insieme, la prossima immagine lo riaccende.
          await imageGenerationService.stopService().catch(() => false);
          const timer = setTimeout(() => {
            headlessShutdownRequested = true;
            logger.info('Arresto del server NexusNXS confermato dal dispositivo privato.');
            app.quit();
          }, 750);
          timer.unref?.();
          return { status: 'stopping', message: 'Server NexusNXS in arresto.' };
        } : null,
        logger,
        publicPort: serverMode ? Number(env.NEXUS_PUBLIC_PORT || 32147) : 0
      });
      remoteGatewayInstance = remoteGateway;
      remoteGateway.projectStore = projectStore;
      // Il Core headless possiede il gateway letto da NexusNXS Control: la UI
      // desktop, processo separato, gli inoltra gli eventi tramite il relay locale.
      const notificationRelayDirectory = path.join(sharedDataRoot, 'device-notifications');
      const coreLockPath = path.join(sharedDataRoot, 'headless-server.lock');
      if (headlessMode) {
        stopNotificationRelay = startRelayReader({ directory: notificationRelayDirectory, hub: remoteGateway.deviceNotifications, logger });
        // Eccezioni del runtime in scadenza: avviso a Control prima che il gate fermi la chat.
        if (managedRuntimeEnabled) {
          const stopRuntimeSecurityWatch = startRuntimeSecurityWatch({ status: () => reviewedExceptionStatus(), hub: remoteGateway.deviceNotifications, logger });
          const stopRelay = stopNotificationRelay;
          stopNotificationRelay = () => { stopRuntimeSecurityWatch(); stopRelay?.(); };
        }
        // Processore, GPU o RAM oltre il 90% da cinque minuti: avviso a Control con il processo più pesante in Sistema.
        const loadWatch = startLoadWatch({
          snapshot: () => remoteGateway.telemetrySnapshot(),
          listProcesses: () => remoteGateway.processProvider(),
          hub: remoteGateway.deviceNotifications,
          logger,
          // Un gioco (o un altro programma) tiene la GPU da cinque minuti: modalità gioco automatica, la GPU è sua.
          onAlert: (alert) => {
            if (alert.metric !== 'gpu' || !alert.process || OWN_PROCESS.test(alert.process) || /^python/i.test(alert.process)) return;
            void resourceMonitor.autoGameMode(alert.process).then((started) => {
              if (started) logger.info('Modalità gioco automatica: GPU lasciata al programma in uso.', { process: alert.process });
            }).catch(() => null);
          }
        });
        remoteGateway.loadAlertProvider = loadWatch.current;
        // Pausa a tempo del motore AI: a scadenza si riaccende e si riscalda come dall'Accendi di Control.
        managedRuntime.onPauseEnd = () => aiStartHistory.measure({
          source: 'timer',
          startRuntime: () => managedRuntime.resume(),
          warmup: () => { remoteNeuralSpeech.warmUp(); return ipcServices?.warmupAI?.(); },
          quick: () => managedRuntime.lastScanReused
        }).catch((error) => logger.warn('Riaccensione a fine pausa non completata.', { error }));
        remoteGateway.aiStartHistory = aiStartHistory;
        remoteGateway.weeklyBackup = weeklyBackup;
        if (weeklyBackup) {
          const stopBackups = weeklyBackup.start();
          const stopBeforeBackups = stopNotificationRelay;
          stopNotificationRelay = () => { stopBackups(); stopBeforeBackups?.(); };
          // Ripristino scelto da Control: preparato e verificato, poi il server si riavvia da solo e lo applica.
          remoteGateway.backupRestoreExecutor = (id) => {
            const staged = weeklyBackup.stageRestore(id);
            const timer = setTimeout(() => {
              logger.info('Riavvio del server per applicare il backup scelto da Control.');
              // Riavvio coordinato dal gestore (lo stesso dei rilasci): arresta questo processo e riaccende l'attività.
              try { launchManagedStart({ managerPath: path.join(appRoot, 'scripts', 'manage-headless-server-task.ps1'), logPath: path.join(sharedDataRoot, 'logs', 'restore-restart.log'), env, action: 'restart' }); }
              catch (error) { logger.error('Riavvio per il ripristino non avviato: si applica alla prossima accensione.', { error }); }
            }, 1_500);
            timer.unref?.();
            return staged;
          };
        }
        remoteGateway.aiPauseUntilProvider = () => managedRuntime.pausedUntil;
        remoteGateway.aiPauseReasonProvider = () => managedRuntime.pauseReason;
        // Accensione rapida: Control aperto a motore spento → il runtime si verifica in anticipo.
        remoteGateway.aiQuickStartProvider = () => managedRuntime.quickStartReady;
        // Immagini: accese, spente dal proprietario o al lavoro. Il riposo di ComfyUI non è uno spegnimento: niente orario.
        remoteGateway.imageStateProvider = () => {
          const state = imageGenerationService.resourceState?.();
          return state?.configured ? { state: state.state, stopsAt: 0 } : null;
        };
        // «Spegni PC quando l'AI ha finito»: occupata finché risponde o disegna un'immagine.
        remoteGateway.aiBusyProvider = () => aiRuntime.lastActivity !== 'idle' || Number(imageGenerationService.active) > 0;
        // Storico accensioni e spegnimenti del PC per Control (Sistema): battito al minuto, nuova voce a ogni avvio di Windows.
        const powerLedger = createPowerLedger({ filePath: path.join(sharedDataRoot, 'power-ledger.json'), logger });
        remoteGateway.powerLedger = powerLedger;
        const stopPowerLedger = powerLedger.start();
        // Scatola nera: con Control aperto riusa i suoi sensori; da sola li accende solo mentre il PC lavora, uno ogni 5 s.
        if (serverMode) {
          const slowSensors = createWindowsSensorSampler({ intervalMs: 5_000, staleMs: 15_000 });
          process.once('exit', () => slowSensors.stop());
          const programHistory = createProgramHistory();
          remoteGateway.programHistory = programHistory;
          flightRecorder = createFlightRecorder({
            root: path.join(sharedDataRoot, 'black-box'),
            sensors: (busy) => {
              const live = sharedSensorSampler().peek() || (busy ? slowSensors.read() : slowSensors.peek());
              programHistory.note(live);
              return live;
            },
            notify: () => remoteGateway.deviceNotifications.publish('black-box', { reference: `black-box-${Date.now()}` }),
            logger
          });
          remoteGateway.flightRecorder = flightRecorder;
          // Watt veri di processore e scheda grafica; i monitor rispondono dalla sessione dell'utente.
          const energyMeter = createEnergyMeter();
          process.once('exit', () => energyMeter.stop());
          energyMeter.start();
          remoteGateway.energyMeter = energyMeter;
          const powerPrice = createPowerPrice({ filePath: path.join(sharedDataRoot, 'power-price.json'), months: () => energyLedger.months(), logger });
          energyLedger = createEnergyLedger({
            price: (month) => powerPrice.at(month),
            meter: () => energyMeter.take(),
            displays: createDisplayWatch({ read: () => presenceBridgeClient.displays() }),
            filePath: path.join(sharedDataRoot, 'energy-ledger.json'),
            sensors: (busy) => sharedSensorSampler().peek() || (busy ? slowSensors.read() : slowSensors.peek()),
            aiBusy: () => remoteGateway.aiBusyProvider?.() === true,
            readPast: readPowerOnHistory,
            logger
          });
          remoteGateway.energyLedger = energyLedger;
          energyLedger.start();
          powerPrice.start();
          remoteGateway.mediaExecutor = (command) => presenceBridgeClient.media(command);
          remoteGateway.clipboardExecutor = (command) => presenceBridgeClient.clipboard(command);
          remoteGateway.previewExecutor = (id, small) => presenceBridgeClient.preview(id, small);
          // Download e giochi in arrivo: un avviso a Control quando finiscono, l'elenco in Panoramica.
          const arrivalWatch = createArrivalWatch({
            notify: () => remoteGateway.deviceNotifications.publish('arrival-done', { reference: `arrival-${Date.now()}` }),
            logger
          });
          remoteGateway.arrivalProvider = arrivalWatch.current;
          process.once('exit', () => arrivalWatch.stop());
          void arrivalWatch.start();
          remoteGateway.fileExchange = createFileExchange();
          remoteGateway.fileExchange.clean();
          // Dopo un aggiornamento il server si prova da solo e avvisa solo se qualcosa manca. L'AI resta com'è.
          const updateCheck = createUpdateCheck({
            statePath: path.join(sharedDataRoot, 'update-check.json'),
            fingerprint: () => codeFingerprint(appRoot),
            checks: {
              'Web app': () => pageWorks(`http://127.0.0.1:${remoteGateway.publicPort || remoteGateway.state.port}`),
              'Indirizzo pubblico': () => (/^https:/.test(serviceUrl) ? pageWorks(serviceUrl) : true),
              'App e audio del PC': async () => (await remoteGateway.desktopPresenceStatus(null)).available || !await windowsSessionOpen(),
              Conversazioni: () => Array.isArray(conversationStore.list()),
              'Sensori del PC': async () => Boolean(await sharedSensorSampler().next())
            },
            notify: () => remoteGateway.deviceNotifications.publish('update-trouble', { reference: 'update-trouble' }),
            logger
          });
          remoteGateway.updateCheck = updateCheck;
          updateCheck.start();
          process.once('exit', () => updateCheck.stop());
          void flightRecorder.start();
        }
        const stopBeforePowerLedger = stopNotificationRelay;
        // Pulizia settimanale dei log (età, dimensione per file e totale): primo giro 90 s dopo l'avvio.
        const logMaintenance = createLogMaintenance({
          logsDir: path.join(sharedDataRoot, 'logs'),
          statePath: path.join(sharedDataRoot, 'log-maintenance.json'),
          logger
        });
        remoteGateway.logMaintenance = logMaintenance;
        const stopLogMaintenance = logMaintenance.start();
        // Disco quasi pieno: un avviso a Control per unità, riarmato solo quando torna spazio.
        const diskWatch = createDiskSpaceWatch({
          statePath: path.join(sharedDataRoot, 'disk-space-watch.json'),
          notify: (kind) => remoteGateway.deviceNotifications.publish(kind, { reference: `${kind}-${Date.now()}` }),
          logger
        });
        const stopDiskWatch = diskWatch.start();
        stopNotificationRelay = () => { stopDiskWatch(); stopLogMaintenance(); stopPowerLedger(); stopBeforePowerLedger?.(); };
        remoteGateway.aiPrepareHint = () => managedRuntime.prepareAdmission();
        // «Accendi» sempre rapido: la verifica lunga si fa da sola poco dopo l'avvio e si rinnova prima di scadere.
        // Non accende nulla; durante un gioco si rimanda al giro successivo.
        const stopAdmissionRefresh = keepAdmissionFresh({ prepare: () => managedRuntime.prepareAdmission(), busy: () => resourceMonitor.paused() });
        const stopBeforeAdmissionRefresh = stopNotificationRelay;
        stopNotificationRelay = () => { stopAdmissionRefresh(); stopBeforeAdmissionRefresh?.(); };
        // Modelli davvero in uso, per la scheda di sola lettura in Control.
        if (modelLibraries.length) {
          const imageModelDirectory = () => {
            const portable = path.resolve(appRoot, '..', '.services', 'comfyui', 'app', 'models');
            try {
              const fast = JSON.parse(fs.readFileSync(path.join(sharedDataRoot, 'runtime', 'model-library.json'), 'utf8')).imageModelDirectory;
              return fast && fs.existsSync(fast) ? fast : portable;
            } catch { return portable; }
          };
          remoteGateway.modelInventory = createModelInventory({
            library: modelLibraries[0],
            modelsInUse: () => {
              const installed = listLibraryModels(modelLibraries[0]).map((model) => model.name);
              return [...(ipcServices?.modelsInUse?.() || []), ...requiredModels, preferredVisionModel(installed)];
            },
            extras: [
              // Copia veloce se il disco locale la contiene, altrimenti quella portatile.
              { role: 'image', label: 'MOSS-Image', directories: () => [imageModelDirectory()], only: (file) => /^(?:moss|qwen3\.5_9b)/i.test(file) },
              { role: 'image', label: 'FLUX.2 klein 4B', directories: () => [imageModelDirectory()], only: (file) => /^(?:flux|qwen_3_4b)/i.test(file) },
              { role: 'design', label: 'Ming-Image 0.2 Design', directories: () => [imageModelDirectory()], only: (file) => /^ming_image/i.test(file) },
              { role: 'upscale', label: 'SeedVR2 3B', directories: () => [imageModelDirectory()], only: (file) => /^seedvr2/i.test(file) },
              ...(qwenSpeechService.capabilities().available ? [{ role: 'voice', label: 'Qwen3-TTS', directories: () => [path.join(qwenRoot, 'gguf')] }] : []),
              ...(zonosSpeechService.capabilities().available ? [{ role: 'voice', label: 'ZONOS3-Mini', directories: () => [path.join(zonosRoot, 'gguf')] }] : []),
              { role: 'voice', label: 'Kokoro', directories: () => [path.join(kokoroSpeechService.runtimeDirectory, 'models')] },
              ...(app.isPackaged ? [] : [['Cohere Transcribe 2 Nano', 'cohere'], ['Parakeet', 'parakeet']])
                .map(([label, id]) => ({ role: 'hearing', label, directories: () => [path.join(appRoot, 'vendor', id)] })),
              { role: 'hearing', label: 'Whisper', directories: () => [whisperDirectory] }
            ]
          });
        }
        // Esame dei modelli di chat: solo a motore acceso, a riposo o su richiesta di Control; una domanda vera lo ferma.
        if (serverMode && modelLibraries.length) {
          let lastUseAt = Date.now();
          const chatModel = () => canonicalModelId(ipcServices?.modelsInUse?.()[1] || ipcServices?.modelsInUse?.()[0] || '');
          const ollama = (route, body, signal) => fetch(`${managedRuntime.baseUrl}${route}`, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal
          }).then((response) => { if (!response.ok) throw new Error(`Motore AI: HTTP ${response.status}`); return response.json(); });
          const modelExam = createModelExam({
            statePath: path.join(sharedDataRoot, 'model-exam.json'),
            loadLab: () => {
              const lab = require(path.join(appRoot, 'scripts', 'run-ai-eval-lab.js'));
              const { suite } = lab.loadSuite(path.join(appRoot, 'config', 'evals', 'nexusnxs-core-v1.json'));
              return { suite, hash: lab.suiteHash(suite), evaluate: lab.evaluateInferenceModel };
            },
            models: () => {
              const used = new Set((ipcServices?.modelsInUse?.() || []).map(canonicalModelId));
              return {
                current: chatModel(),
                candidates: listLibraryModels(modelLibraries[0]).map((model) => ({ name: canonicalModelId(model.name), bytes: model.bytes }))
                  .filter((model) => !used.has(model.name) && !VISION_MODELS.includes(model.name) && !/embed/i.test(model.name))
              };
            },
            conversations: () => conversationStore.list(),
            situation: () => ({
              aiOn: !managedRuntime.paused && managedRuntime.hasAdmittedProcess(),
              busy: aiRuntime.busy || Number(imageGenerationService.active) > 0 || Boolean(imageGenerationService.holdingGpu) || Boolean(busyHost?.isBusy()),
              lastUseAt
            }),
            // Stesso contesto e stesso caricamento della chat: il modello in uso non viene ricaricato.
            infer: (payload, signal) => ollama('/api/chat', { ...payload, keep_alive: '15m', options: { ...payload.options, ...loadOptions({ numCtx: tuning.contextTokens }) } }, signal),
            release: async (model) => {
              await ollama('/api/generate', { model, stream: false, keep_alive: 0 }, AbortSignal.timeout(10_000));
              if (!aiRuntime.busy) await ipcServices?.warmupAI?.();
            },
            notify: () => remoteGateway.deviceNotifications.publish('model-exam', { reference: `model-exam-${Date.now()}` }),
            logger
          });
          const stopWatchingUse = aiRuntime.subscribeActivity(() => { lastUseAt = Date.now(); modelExam.yield(); });
          modelExam.start();
          remoteGateway.modelExam = modelExam;
          const stopBeforeExam = stopNotificationRelay;
          stopNotificationRelay = () => { stopWatchingUse(); modelExam.stop(); stopBeforeExam?.(); };
        }
        // Scheda cablata e identità della rete per il Wake-on-LAN dal telefono, in background.
        const wakeTarget = watchWakeTarget();
        remoteGateway.wakeTargetProvider = wakeTarget.get;
        const stopBeforeWakeTarget = stopNotificationRelay;
        // Telefono e orologio in casa arrivano al PC anche senza la rete privata: stesso server, porta e certificato propri.
        const homeIngress = createHomeIngress({
          identityPath: path.join(localData.root, 'home-ingress.json'),
          secrets: bridgeSecretProtection,
          authorize: (request) => remoteGateway.homeDeviceAuthorized(request),
          handle: (request, response) => remoteGateway.handle(request, response),
          onDenied: (address, locked) => securityEventStore?.append?.('home.denied', { severity: locked ? 'critical' : 'warning', address, detail: locked ? 'Tentativi ripetuti: escluso per un minuto' : 'Accesso dalla rete di casa rifiutato' }),
          logger
        });
        remoteGateway.homeTargetProvider = homeIngress.target;
        void homeIngress.start().catch((error) => logger.warn?.('Ingresso di casa non avviato.', { code: error?.code || error?.message }));
        stopNotificationRelay = () => { void homeIngress.stop(); wakeTarget.stop(); stopBeforeWakeTarget?.(); };
        // Nuova versione di Control archiviata: un avviso opaco, una volta per versione.
        const controlUpdateWatch = startControlUpdateWatch({
          hub: remoteGateway.deviceNotifications,
          directory: remoteGateway.controlReleaseDirectory,
          stateFile: path.join(sharedDataRoot, 'control-update-state.json'),
          logger
        });
        remoteGateway.controlVersionReporter = controlUpdateWatch.report;
        const stopRelayAndWatches = stopNotificationRelay;
        stopNotificationRelay = () => { loadWatch.stop(); controlUpdateWatch.stop(); stopRelayAndWatches?.(); };
      }
      const deviceNotificationPublisher = createRelayPublisher({
        directory: notificationRelayDirectory,
        localHub: remoteGateway.deviceNotifications,
        shouldRelay: () => {
          if (headlessMode) return false;
          const core = readLock(coreLockPath);
          return Boolean(core && core.pid !== process.pid && isProcessAlive(core.pid));
        },
        logger
      });
      actionRuntime = new ActionRuntime({
        workspaceRoot: localData.workspace,
        auditPath: path.join(localData.logs, 'action-audit.jsonl'),
        checkpointDirectory: path.join(localData.root, 'action-checkpoints'),
        securityEventStore,
        integrations: new LocalIntegrations({ load: () => {
          try { return connectionsFromFile(path.join(localData.root, 'integrations.json')); }
          catch { logger.warn('Configurazione integrazioni locali non valida: collegamenti disattivati.'); return []; }
        }, persistRevocation: id => disableConnectionInFile(path.join(localData.root, 'integrations.json'), id), env }),
        shell,
        logger
      });
      // Una proposta ancora in attesa dopo la tolleranza diventa un evento
      // "consenso richiesto" opaco per NexusNXS Control; decisa o scaduta, si ritira.
      actionRuntime.proposalObserver = ({ event, id, expiresAt }) => {
        const reference = `proposal:${id}`;
        if (event === 'proposed') deviceNotificationPublisher.publish('consent-required', { reference, expiresAt });
        else deviceNotificationPublisher.resolve(reference);
      };
      workflowRuntime = new WorkflowRuntime({
        actionRuntime,
        checkpointDirectory: path.join(localData.root, 'workflow-checkpoints')
      });
      ipcServices = registerIpcHandlers({
        // Solo la finestra desktop pubblica le richieste; il server headless le legge per Control.
        approvalRelay: headlessMode ? null : approvalRelay,
        deviceNotificationPublisher,
        trustedRendererUrl: RENDERER_ENTRY_URL,
        defaultWorkspacePath: localData.workspace,
        runtimeConfig,
        runtimeEndpointLocked: publicClientMode || managedRuntimeEnabled || Boolean(runtimeEnvironment.NEXUS_OLLAMA_BASE_URL),
        distributionMode: publicClientMode ? 'public' : serverMode ? 'server' : 'developer',
        logger,
        aiRuntime,
        actionRuntime,
        workflowRuntime,
        speechService,
        neuralSpeechService,
        trainingStore,
        memoryStore,
        conversationStore,
        projectStore,
        performanceStore,
        remoteGateway,
        webResearchService,
        hardwareProfile,
        runtimeTuning: tuning,
        managedRuntimeState,
        managedRuntime,
        presenceStateSynchronizer: async (snapshot) => {
          const result = await presenceBridgeClient.sync(snapshot);
          if (!ambientVoiceMode || !ambientVoiceActivated) return result;
          const state = String(snapshot?.state || 'idle');
          if (state !== 'idle') {
            ambientVoiceBecameActive = true;
            if (ambientVoiceShutdownTimer) clearTimeout(ambientVoiceShutdownTimer);
            ambientVoiceShutdownTimer = null;
          } else if (ambientVoiceBecameActive) {
            if (ambientVoiceShutdownTimer) clearTimeout(ambientVoiceShutdownTimer);
            ambientVoiceShutdownTimer = setTimeout(() => app.quit(), 1_800);
            ambientVoiceShutdownTimer.unref?.();
          }
          return result;
        }
      });
      recordSmokeStage('ipc-ready');
      proactiveSensorHub = new ProactiveSensorHub({
        eventBus: proactiveEvents,
        networkProvider: () => net.isOnline(),
        securityProvider: () => securityEventStore.summary(),
        updateProvider: () => updateManager.status(),
        healthProvider: () => {
          const totalMemory = os.totalmem();
          if (totalMemory > 0 && os.freemem() / totalMemory < 0.04) {
            return { state: 'degraded', category: 'memory-pressure', code: 'LOW_MEMORY', summary: 'Memoria di sistema quasi esaurita' };
          }
          if (!securityEventStore.verifyIntegrity()) {
            return { state: 'degraded', category: 'security-journal', code: 'AUDIT_INTEGRITY', summary: 'Il registro di sicurezza richiede una verifica' };
          }
          const warmup = ipcServices?.aiReadiness?.();
          if (warmup?.status === 'failed') {
            return { state: 'degraded', category: 'ai-runtime', code: 'AI_WARMUP_FAILED', summary: 'Il servizio intelligente richiede attenzione' };
          }
          if (headlessMode && remoteGateway.state.enabled && !remoteGateway.status().running) {
            return { state: 'degraded', category: 'remote-gateway', code: 'REMOTE_GATEWAY_OFFLINE', summary: 'Il collegamento remoto non è disponibile' };
          }
          return { state: warmup?.status === 'warming' ? 'warming' : 'healthy' };
        },
        logger
      });
      if (aiWarmupPolicy.startImmediately) {
        let cancelled = false;
        let retryTimer = null;
        let retryIndex = 0;
        const runHeadlessWarmup = () => {
          if (cancelled) return;
          startupTelemetry.measure('startup.model-warmup', { component: 'bootstrap', operation: 'model-warmup' }, () => ipcServices.warmupAI()).catch((error) => {
            if (cancelled) return;
            // Motore spento dal proprietario: nessun tentativo ogni minuto; la riaccensione da Control fa il warm-up.
            if (managedRuntime.paused) {
              logger.info('Warm-up AI sospeso: il motore è spento dal proprietario.');
              return;
            }
            const delay = warmupRetryDelay(error, retryIndex++, aiWarmupPolicy);
            if (delay === null) {
              logger.warn('Warm-up AI headless non completato; il servizio resta non pronto.', { error });
              return;
            }
            logger.warn('Warm-up AI headless rimandato.', { error, retryInMs: delay });
            retryTimer = setTimeout(runHeadlessWarmup, delay);
            retryTimer.unref?.();
          });
        };
        runHeadlessWarmup();
        aiWarmup = { cancel: () => { cancelled = true; if (retryTimer) clearTimeout(retryTimer); } };
      }
      if (headlessMode) {
        // Il canale proprietario passa da Tailscale Serve e resta confinato a
        // loopback per impostazione predefinita. Il bind LAN è un'eccezione
        // esplicita per reti private amministrate, mai un fallback silenzioso.
        const allowLan = env.NEXUS_REMOTE_ALLOW_LAN === '1';
        const serverStateChanged = !remoteGateway.state.enabled || remoteGateway.state.allowLan !== allowLan;
        remoteGateway.state.enabled = true;
        remoteGateway.state.allowLan = allowLan;
        if (serverStateChanged) remoteGateway.persist();
      }
      if (remoteGateway.state.enabled) {
        if (process.platform === 'win32' && app.isPackaged && !serverMode) {
          // Migra dal vecchio LoginItem alla coppia di task Core + presenza:
          // un solo proprietario per ruolo, nessun secondo avvio al login.
          app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, name: 'NexusNXS' });
          configureContinuityTask({ executable: process.execPath, enabled: true, automatic: true, userDataRoot: sharedDataRoot })
            .catch((error) => logger.warn('Watchdog NexusNXS non registrato; resta attivo l’avvio con Windows.', { error }));
        }
        if (headlessMode) {
          // Il listener è il lock operativo definitivo. Attenderlo rende un
          // conflitto EADDRINUSE un errore di bootstrap: main.js attraversa la
          // barriera di shutdown, chiude store/runtime e rilascia il lock file.
          const status = await remoteGateway.start();
          ipcServices.syncRemoteWake(status);
          if (serverMode) {
            const availabilityPolicy = productSlo.objectives.availability;
            availabilityMonitor = createAvailabilityMonitor({
              endpoints: productSlo.objectives.readiness.endpoints,
              historyPath: path.join(sharedDataRoot, 'metrics', 'availability-samples.ndjson'),
              reportPath: path.join(sharedDataRoot, 'metrics', 'availability-report.json'),
              targetPercent: productSlo.objectives.availabilityTargetPercent,
              windowDays: productSlo.windowDays,
              minimumSamples: availabilityPolicy.minimumSamplesPerEndpoint,
              minimumCoveragePercent: availabilityPolicy.minimumCoveragePercent,
              timeoutMs: productSlo.objectives.readiness.maximumLatencyMs,
              skip: () => managedRuntime.paused,
              onStateChange: ({ state, previous, failedEndpoints }) => {
                if (state === 'degraded') {
                  // Disponibilità, non sicurezza: un ingresso giù (es. AI in preparazione sotto carico) è un avviso,
                  // non un evento critico che allarma Control come un attacco.
                  remoteGateway.securityEvents.append('availability.degraded', {
                    severity: 'warning',
                    detail: `${failedEndpoints} ingresso pubblico non disponibile`
                  });
                } else if (previous === 'degraded') {
                  remoteGateway.securityEvents.append('availability.recovered', {
                    severity: 'info',
                    detail: 'Ingressi pubblici nuovamente disponibili'
                  });
                }
              },
              logger
            });
            availabilityMonitor.start();
          }
          headlessLock.onShutdownRequested(() => {
            headlessShutdownRequested = true;
            logger.info('Arresto coordinato del server NexusNXS richiesto dal gestore locale.');
            app.quit();
          });
          if (headlessShutdownRequested) return;
          if (!smokeTest) {
            ipcServices.ensureRemoteServeRoute()
              .catch((error) => logger.warn('Route remota non sincronizzata; il gateway locale resta disponibile.', { error }));
          }
        } else if (independentCoreRunning) {
          // Il Core possiede già gateway, remoto e processi operativi. La UI è
          // soltanto un client interattivo e non tenta un secondo bind locale.
          logger.info('Gateway remoto affidato al Core NexusNXS gia attivo.');
        } else if (!smokeTest && await wakeServerCore({ logger })) {
          // Server installato come servizio ma momentaneamente giù: lo si risveglia e la UI resta
          // client. Mai un gateway posseduto dalla finestra: chiuderla fermerebbe il servizio pubblico.
          logger.info('Gateway remoto riservato al servizio server NexusNXS; la UI resta client.');
        } else {
          remoteGateway.start()
            .then((status) => {
              ipcServices.syncRemoteWake(status);
              return smokeTest ? status : ipcServices.ensureRemoteServeRoute();
            })
            .catch((error) => logger.warn('Sessione remota non avviata.', { error }));
        }
      }
      proactiveSensorHub.start();
      // Preload e IPC sono operativi: la shell può apparire senza attendere la
      // il warm-up vocale o download di modelli.
      if (!headlessMode) {
        showPrimaryWindow();
        recordSmokeStage('window-created');
      }
      // Profilo "PC occupato": se un altro programma satura la CPU, i lavori in background aspettano (fino a 30 minuti).
      busyHost = startBusyHost({ logger });
      if (remoteGatewayInstance) remoteGatewayInstance.hostBusyProvider = busyHost.current;
      const BUSY_HOST_MAX_WAIT_MS = 30 * 60_000;
      const scheduleIdleTask = (callback, delay, { idleSeconds = 2, retryMs = 2_000, maxWaitMs = 120_000 } = {}) => {
        let cancelled = false;
        const startedAt = Date.now();
        let timer = null;
        const attempt = () => {
          if (cancelled) return;
          if (busyHost?.isBusy() && Date.now() - startedAt < BUSY_HOST_MAX_WAIT_MS) {
            timer = setTimeout(attempt, 15_000);
            timer.unref?.();
            return;
          }
          let idle = true;
          try { idle = powerMonitor.getSystemIdleTime() >= idleSeconds; } catch {}
          if (!idle && Date.now() - startedAt < maxWaitMs) {
            timer = setTimeout(attempt, retryMs);
            timer.unref?.();
            return;
          }
          callback();
        };
        timer = setTimeout(attempt, delay);
        timer.unref?.();
        return { cancel: () => { cancelled = true; if (timer) clearTimeout(timer); } };
      };
      // Snapshot e rete non appartengono al percorso del primo paint. Partono
      // quando la shell è già utilizzabile e non competono con font/WebGL/IPC.
      maintenanceWarmup = scheduleIdleTask(() => {
        try {
          snapshotUserData(sharedDataRoot, app.getVersion(), {
            protect: safeStorage.isEncryptionAvailable()
              ? (bytes) => safeStorage.encryptString(bytes.toString('base64'))
              : null
          });
        } catch (error) { logger.warn('Snapshot iniziale rimandato.', { error }); }
        if (!headlessMode) updateManager.start();
      }, hardwareProfile.performanceLevel >= 3 ? 7_500 : 10_000);
      // Se esiste già un modello compatibile, lo seleziona e lo carica dopo
      // l'apertura della shell. Setup, npm start e npm run dev condividono così
      // lo stesso cold-start adattivo senza bloccare la finestra iniziale.
      // Non sovrappone il caricamento del modello alla compilazione WebGL.
      // Un messaggio inviato prima di questa finestra usa comunque il normale
      // percorso on-demand, quindi la reattività funzionale non viene ridotta.
      if (aiWarmupPolicy.enabled && !aiWarmupPolicy.startImmediately) {
        aiWarmup = scheduleIdleTask(() => {
          ipcServices.warmupAI()
            .catch((error) => logger.warn('Warm-up AI differito; verrà riprovato al primo messaggio.', { error }));
        }, aiWarmupPolicy.delayMs, { idleSeconds: aiWarmupPolicy.idleSeconds });
      }
      // Il modello rapido viene mantenuto pronto soltanto sui profili capaci di
      // sostenerlo. Il refresh è meno frequente del keep-alive configurato e non
      // carica il modello profondo: un saluto resta quindi leggero, mentre il
      // primo turno quotidiano non paga nuovamente l'intero cold start.
      aiKeepWarm = aiWarmupPolicy.keepWarm
        ? setInterval(async () => {
          // Mentre si genera un'immagine la VRAM è del generatore: il mantenimento aspetta il giro successivo.
          if (imageGenerationService.active > 0 || imageGenerationService.warming || imageGenerationService.holdingGpu) return;
          // Motore spento da Control: il mantenimento non lo riaccende.
          if (managedRuntime.paused) return;
          // Modalità gioco, o nessuna richiesta oltre la soglia scelta in Control: la VRAM resta libera.
          if (!(await resourceMonitor.keepWarmTick().catch(() => true))) return;
          ipcServices.warmupAI({ preserveLoadedModel: true })
            .catch((error) => logger.warn('Mantenimento AI rimandato.', { error }));
        }, aiWarmupPolicy.keepWarmIntervalMs)
        : null;
      aiKeepWarm?.unref?.();
      // Evita di sovrapporre al primo dialogo il cold start della voce neurale.
      // Il servizio viene preparato soltanto dopo una finestra di inattività;
      // se l'utente parla prima, l'inizializzazione on-demand resta valida.
      // Sulle workstation il cold start del Python incorporato può richiedere
      // diversi secondi (soprattutto al primo avvio dopo l'installazione).
      // Prepararlo quasi subito evita che la prima risposta sembri muta. I PC
      // medi attendono qualche secondo; i profili Lite conservano il fallback
      // di sistema e non caricano un secondo runtime in background.
      // Python/Kokoro parte in una finestra distinta da AI, WebGL e snapshot:
      // era la principale causa dei picchi simultanei subito dopo il paint.
      const speechWarmupDelay = hardwareProfile.performanceLevel >= 3 ? 2_500 : 5_000;
      // Anche il server headless espone voce a Web e Android: tenerlo escluso
      // dal preriscaldamento trasferiva l'intero avvio di Kokoro (circa sette
      // secondi su questa workstation) al primo utente. Solo il profilo Lite
      // conserva il fallback senza runtime neurale residente.
      speechWarmup = hardwareProfile.tier === 'lite' ? null : scheduleIdleTask(() => {
        // Il gateway ha un motore dedicato: preparare quello desktop lasciava
        // comunque al primo utente web l'intero caricamento della voce.
        // AI spenta: nessun motore resta in memoria, la voce si prepara alla riaccensione.
        if (headlessMode && managedRuntimeEnabled && managedRuntime.paused) return;
        (headlessMode ? remoteNeuralSpeech : neuralSpeechService).warmUp();
        // L'orecchio si prepara in meno di due secondi quando l’assistente si apre: fino ad allora non occupa memoria.
        if (serverMode) void ipcServices.warmupAI().catch(() => null);
      }, speechWarmupDelay, { idleSeconds: 1, retryMs: 1_000, maxWaitMs: 30_000 });

      // Sui profili non-lite Kokoro viene preriscaldato dopo il primo paint:
      // la voce naturale può così partire senza cold start nel dialogo live.
      logger.info(serverMode ? 'NEXUSNXS Server avviato.' : deviceCoreMode ? 'NEXUSNXS Core avviato.' : 'NEXUSNXS avviato.', {
        hardwareTier: hardwareProfile.tier,
        managedRuntime: managedRuntimeState.managed
      });
    }
  });
}

module.exports = { bootstrapElectron };

// #endregion
