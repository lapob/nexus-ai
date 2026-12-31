/**
 * @module preload
 * @description Bridge sandboxed che espone al renderer soltanto le capability IPC autorizzate.
 */
const { contextBridge, ipcRenderer } = require('electron');

// #region 01 — Canali duplicati intenzionalmente per la sandbox

// Un preload sandboxed dispone del require limitato di Electron e non può
// caricare moduli locali. Questi nomi rispecchiano il contratto autoritativo
// validato nel main process da application/ipc-contracts.js.
const CHANNELS = Object.freeze({
  bootstrap: 'nexus:bootstrap',
  settings: 'nexus:settings',
  listModels: 'nexus:list-models',
  modelBenchmark: 'nexus:model-benchmark',
  cancel: 'nexus:cancel',
  copy: 'nexus:copy',
  openExternal: 'nexus:open-external',
  chat: 'nexus:chat',
  health: 'nexus:ai-health',
  diagnostics: 'nexus:diagnostics',
  setModel: 'nexus:set-model',
  streamChat: 'nexus:stream-chat',
  streamEvent: 'nexus:stream-event',
  embed: 'nexus:embed',
  agentCapabilities: 'nexus:agent-capabilities',
  integrationRevoke: 'nexus:integration-revoke',
  agentPlan: 'nexus:agent-plan',
  agentExecute: 'nexus:agent-execute',
  agentApproval: 'nexus:agent-approval',
  workflowCreate: 'nexus:workflow-create',
  workflowNext: 'nexus:workflow-next',
  workflowDecide: 'nexus:workflow-decide',
  workflowCancel: 'nexus:workflow-cancel',
  workflowStatus: 'nexus:workflow-status',
  workflowList: 'nexus:workflow-list',
  voiceCapabilities: 'nexus:voice-capabilities',
  voiceDevices: 'nexus:voice-devices',
  voiceTranscribe: 'nexus:voice-transcribe',
  voiceTranscribeAudio: 'nexus:voice-transcribe-audio',
  voiceActivity: 'nexus:voice-activity',
  voicePartial: 'nexus:voice-partial',
  voiceStop: 'nexus:voice-stop',
  voiceFinish: 'nexus:voice-finish',
  neuralVoiceCapabilities: 'nexus:neural-voice-capabilities',
  neuralVoiceSpeak: 'nexus:neural-voice-speak',
  neuralVoiceStop: 'nexus:neural-voice-stop',
  neuralVoiceChunk: 'nexus:neural-voice-chunk',
  trainingExample: 'nexus:training-example',
  responseRating: 'nexus:response-rating',
  trainingStats: 'nexus:training-stats',
  trainingEvaluation: 'nexus:training-evaluation',
  trainingClear: 'nexus:training-clear',
  memoryList: 'nexus:memory-list',
  memoryForget: 'nexus:memory-forget',
  memoryUpdate: 'nexus:memory-update',
  memoryExport: 'nexus:memory-export',
  conversationPdf: 'nexus:conversation-pdf',
  memoryDigest: 'nexus:memory-digest',
  embedTexts: 'nexus:embed-texts',
  translateTexts: 'nexus:translate-texts',
  imageCapability: 'nexus:image-capability',
  imageWarm: 'nexus:image-warm',
  imageCreate: 'nexus:image-create',
  memoryConfirm: 'nexus:memory-confirm',
  responseCacheStats: 'nexus:response-cache-stats',
  responseCacheClear: 'nexus:response-cache-clear',
  backupExport: 'nexus:backup-export',
  backupImport: 'nexus:backup-import',
  actionHistory: 'nexus:action-history',
  actionUndo: 'nexus:action-undo',
  actionTimeline: 'nexus:action-timeline',
  actionRewind: 'nexus:action-rewind',
  windowCompact: 'nexus:window-compact',
  presenceSync: 'nexus:presence-sync',
  provisioningStatus: 'nexus:provisioning-status',
  provisioningStart: 'nexus:provisioning-start',
  provisioningCancel: 'nexus:provisioning-cancel',
  provisioningEvent: 'nexus:provisioning-event',
  provisioningEngine: 'nexus:provisioning-engine',
  voiceSettings: 'nexus:voice-settings',
  selectAttachments: 'nexus:select-attachments',
  workspaceGet: 'nexus:workspace-get',
  workspaceSelect: 'nexus:workspace-select',
  workspaceClear: 'nexus:workspace-clear',
  historyList: 'nexus:history-list',
  historySave: 'nexus:history-save',
  historyReviseArtifact: 'nexus:history-revise-artifact',
  historyRemove: 'nexus:history-remove',
  historyImport: 'nexus:history-import',
  projectsList: 'nexus:projects-list',
  projectsSave: 'nexus:projects-save',
  projectsRemove: 'nexus:projects-remove',
  projectFolders: 'nexus:project-folders',
  projectFolderLink: 'nexus:project-folder-link',
  projectFolderUnlink: 'nexus:project-folder-unlink',
  projectFolderEvent: 'nexus:project-folder-event',
  remoteStatus: 'nexus:remote-status',
  remoteConfigure: 'nexus:remote-configure',
  remotePair: 'nexus:remote-pair',
  serviceAccess: 'nexus:service-access',
  remoteRevoke: 'nexus:remote-revoke',
  remoteSetup: 'nexus:remote-setup',
  startupStatus: 'nexus:startup-status',
  startupConfigure: 'nexus:startup-configure',
  updateStatus: 'nexus:update-status',
  updateCheck: 'nexus:update-check',
  updateInstall: 'nexus:update-install',
  updateDownload: 'nexus:update-download',
  updateEvent: 'nexus:update-event',
  proactiveEvent: 'nexus:proactive-event',
  wakeWordActivation: 'nexus:wake-word-activation',
  quickPrompt: 'nexus:quick-prompt',
  confirmRequest: 'nexus:confirm-request',
  confirmAnswer: 'nexus:confirm-answer',
  windowAction: 'nexus:window-action',
  windowState: 'nexus:window-state'
});

// #endregion

// #region 02 — Bridge renderer

// API minima e intenzionale: il renderer non vede filesystem, shell o ipcRenderer.
// Ogni argomento sarà nuovamente validato nel processo principale.
contextBridge.exposeInMainWorld('nexus', {
  bootstrap: () => ipcRenderer.invoke(CHANNELS.bootstrap),
  chat: (payload) => ipcRenderer.invoke(CHANNELS.chat, payload),
  listModels: () => ipcRenderer.invoke(CHANNELS.listModels),
  benchmarkModels: () => ipcRenderer.invoke(CHANNELS.modelBenchmark),
  cancel: (requestId) => ipcRenderer.invoke(CHANNELS.cancel, requestId),
  copyText: (text) => ipcRenderer.invoke(CHANNELS.copy, text),
  openExternal: (url) => ipcRenderer.invoke(CHANNELS.openExternal, url),
  saveSettings: (settings) => ipcRenderer.invoke(CHANNELS.settings, settings),
  health: () => ipcRenderer.invoke(CHANNELS.health),
  diagnostics: () => ipcRenderer.invoke(CHANNELS.diagnostics),
  setModel: (model) => ipcRenderer.invoke(CHANNELS.setModel, model),
  streamChat: (payload) => ipcRenderer.invoke(CHANNELS.streamChat, payload),
  onStreamEvent: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on(CHANNELS.streamEvent, handler); return () => ipcRenderer.removeListener(CHANNELS.streamEvent, handler); },
  embed: (input, options) => ipcRenderer.invoke(CHANNELS.embed, { input, ...options }),
  listAgentCapabilities: () => ipcRenderer.invoke(CHANNELS.agentCapabilities),
  revokeIntegration: (id) => ipcRenderer.invoke(CHANNELS.integrationRevoke, id),
  planAction: (instruction) => ipcRenderer.invoke(CHANNELS.agentPlan, instruction),
  executeAction: (ticketId, approved) => ipcRenderer.invoke(CHANNELS.agentExecute, { ticketId, approved }),
  // Decisione dalla scheda di revisione nella chat (diff, comando): vale solo per la richiesta aperta da questa finestra.
  decideAgentApproval: (ticketId, approved, selection) => ipcRenderer.invoke(CHANNELS.agentApproval, { ticketId, approved: approved === true, ...(selection && Array.isArray(selection.files) ? { selection: { files: selection.files.slice(0, 20).map((file) => ({ path: String(file?.path || '').slice(0, 1024), rejected: Array.isArray(file?.rejected) ? file.rejected.filter(Number.isInteger).slice(0, 2000) : [] })) } } : {}) }),
  createWorkflow: (workflow) => ipcRenderer.invoke(CHANNELS.workflowCreate, workflow),
  nextWorkflowStep: (workflowId) => ipcRenderer.invoke(CHANNELS.workflowNext, { workflowId }),
  decideWorkflowStep: (workflowId, ticketId, approved) => ipcRenderer.invoke(CHANNELS.workflowDecide, { workflowId, ticketId, approved }),
  cancelWorkflow: (workflowId) => ipcRenderer.invoke(CHANNELS.workflowCancel, { workflowId }),
  workflowStatus: (workflowId) => ipcRenderer.invoke(CHANNELS.workflowStatus, { workflowId }),
  listWorkflows: (options = {}) => ipcRenderer.invoke(CHANNELS.workflowList, options),
  voiceCapabilities: () => ipcRenderer.invoke(CHANNELS.voiceCapabilities),
  voiceDevices: () => ipcRenderer.invoke(CHANNELS.voiceDevices),
  transcribeVoice: (options) => ipcRenderer.invoke(CHANNELS.voiceTranscribe, options),
  transcribeVoiceAudio: (audio) => ipcRenderer.invoke(CHANNELS.voiceTranscribeAudio, audio),
  onVoiceActivity: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on(CHANNELS.voiceActivity, handler); return () => ipcRenderer.removeListener(CHANNELS.voiceActivity, handler); },
  onVoicePartial: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on(CHANNELS.voicePartial, handler); return () => ipcRenderer.removeListener(CHANNELS.voicePartial, handler); },
  stopVoice: () => ipcRenderer.invoke(CHANNELS.voiceStop),
  finishVoice: () => ipcRenderer.invoke(CHANNELS.voiceFinish),
  neuralVoiceCapabilities: () => ipcRenderer.invoke(CHANNELS.neuralVoiceCapabilities),
  synthesizeVoice: (options) => ipcRenderer.invoke(CHANNELS.neuralVoiceSpeak, options),
  stopSpeaking: () => ipcRenderer.invoke(CHANNELS.neuralVoiceStop),
  onVoiceChunk: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on(CHANNELS.neuralVoiceChunk, handler); return () => ipcRenderer.removeListener(CHANNELS.neuralVoiceChunk, handler); },
  saveTrainingExample: (example) => ipcRenderer.invoke(CHANNELS.trainingExample, example),
  rateResponse: (rating) => ipcRenderer.invoke(CHANNELS.responseRating, rating),
  trainingStats: () => ipcRenderer.invoke(CHANNELS.trainingStats),
  trainingEvaluation: () => ipcRenderer.invoke(CHANNELS.trainingEvaluation),
  clearTrainingExamples: () => ipcRenderer.invoke(CHANNELS.trainingClear),
  listMemories: () => ipcRenderer.invoke(CHANNELS.memoryList),
  forgetMemory: (id) => ipcRenderer.invoke(CHANNELS.memoryForget, id),
  memoryDigest: () => ipcRenderer.invoke(CHANNELS.memoryDigest),
  confirmMemory: (id) => ipcRenderer.invoke(CHANNELS.memoryConfirm, id),
  embedTexts: (texts) => ipcRenderer.invoke(CHANNELS.embedTexts, texts),
  translateTexts: (request) => ipcRenderer.invoke(CHANNELS.translateTexts, request),
  imageCapability: () => ipcRenderer.invoke(CHANNELS.imageCapability),
  warmImages: () => ipcRenderer.invoke(CHANNELS.imageWarm),
  createImage: (request) => ipcRenderer.invoke(CHANNELS.imageCreate, request),
  updateMemory: (id, content, options = {}) => ipcRenderer.invoke(CHANNELS.memoryUpdate, { id, content, options }),
  exportMemories: () => ipcRenderer.invoke(CHANNELS.memoryExport),
  saveConversationPdf: (name) => ipcRenderer.invoke(CHANNELS.conversationPdf, name),
  responseCacheStats: () => ipcRenderer.invoke(CHANNELS.responseCacheStats),
  clearResponseCache: () => ipcRenderer.invoke(CHANNELS.responseCacheClear),
  exportPersonalData: (clientData, passphrase) => ipcRenderer.invoke(CHANNELS.backupExport, { clientData, passphrase }),
  importPersonalData: (passphrase) => ipcRenderer.invoke(CHANNELS.backupImport, { passphrase }),
  actionHistory: () => ipcRenderer.invoke(CHANNELS.actionHistory),
  undoLastAction: () => ipcRenderer.invoke(CHANNELS.actionUndo),
  actionTimeline: () => ipcRenderer.invoke(CHANNELS.actionTimeline),
  rewindActions: (id) => ipcRenderer.invoke(CHANNELS.actionRewind, { id: String(id || '').slice(0, 64) }),
  setCompactWindow: (enabled) => ipcRenderer.invoke(CHANNELS.windowCompact, enabled),
  syncPresence: (snapshot) => ipcRenderer.invoke(CHANNELS.presenceSync, snapshot),
  provisioningStatus: () => ipcRenderer.invoke(CHANNELS.provisioningStatus),
  startProvisioning: (profile) => ipcRenderer.invoke(CHANNELS.provisioningStart, profile),
  cancelProvisioning: () => ipcRenderer.invoke(CHANNELS.provisioningCancel),
  onProvisioningEvent: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on(CHANNELS.provisioningEvent, handler); return () => ipcRenderer.removeListener(CHANNELS.provisioningEvent, handler); },
  openEngineInstaller: () => ipcRenderer.invoke(CHANNELS.provisioningEngine),
  openVoiceSettings: () => ipcRenderer.invoke(CHANNELS.voiceSettings),
  selectAttachments: () => ipcRenderer.invoke(CHANNELS.selectAttachments),
  getWorkspace: () => ipcRenderer.invoke(CHANNELS.workspaceGet),
  selectWorkspace: () => ipcRenderer.invoke(CHANNELS.workspaceSelect),
  clearWorkspace: () => ipcRenderer.invoke(CHANNELS.workspaceClear),
  listConversationHistory: () => ipcRenderer.invoke(CHANNELS.historyList),
  saveConversationHistory: (record) => ipcRenderer.invoke(CHANNELS.historySave, record),
  reviseConversationArtifact: (payload) => ipcRenderer.invoke(CHANNELS.historyReviseArtifact, payload),
  removeConversationHistory: (id) => ipcRenderer.invoke(CHANNELS.historyRemove, id),
  importConversationHistory: (records) => ipcRenderer.invoke(CHANNELS.historyImport, records),
  // Progetti su disco, condivisi con la web app collegata tramite lo stesso archivio del server.
  listProjects: () => ipcRenderer.invoke(CHANNELS.projectsList),
  saveProject: (project) => ipcRenderer.invoke(CHANNELS.projectsSave, project),
  removeProject: (id) => ipcRenderer.invoke(CHANNELS.projectsRemove, id),
  // Cartelle vive: la scelta avviene nella finestra di Windows, qui passano solo nome e testi.
  projectFolders: () => ipcRenderer.invoke(CHANNELS.projectFolders),
  linkProjectFolder: (id) => ipcRenderer.invoke(CHANNELS.projectFolderLink, id),
  unlinkProjectFolder: (id) => ipcRenderer.invoke(CHANNELS.projectFolderUnlink, id),
  remoteStatus: () => ipcRenderer.invoke(CHANNELS.remoteStatus),
  configureRemote: (options) => ipcRenderer.invoke(CHANNELS.remoteConfigure, options),
  serviceAccess: () => ipcRenderer.invoke(CHANNELS.serviceAccess),
  createRemotePairing: () => ipcRenderer.invoke(CHANNELS.remotePair),
  revokeRemoteDevice: (id) => ipcRenderer.invoke(CHANNELS.remoteRevoke, id),
  setupRemoteAccess: (mode) => ipcRenderer.invoke(CHANNELS.remoteSetup, mode),
  startupStatus: () => ipcRenderer.invoke(CHANNELS.startupStatus),
  configureStartup: (enabled) => ipcRenderer.invoke(CHANNELS.startupConfigure, enabled),
  updateStatus: () => ipcRenderer.invoke(CHANNELS.updateStatus),
  checkForUpdates: () => ipcRenderer.invoke(CHANNELS.updateCheck),
  installUpdate: () => ipcRenderer.invoke(CHANNELS.updateInstall),
  downloadUpdate: () => ipcRenderer.invoke(CHANNELS.updateDownload),
  onProjectFolder: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on(CHANNELS.projectFolderEvent, handler); return () => ipcRenderer.removeListener(CHANNELS.projectFolderEvent, handler); },
  onUpdateEvent: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on(CHANNELS.updateEvent, handler); return () => ipcRenderer.removeListener(CHANNELS.updateEvent, handler); },
  // Conferme del processo principale (consensi, ripristino) mostrate con il dialogo integrato.
  // Solo testo, lunghezze limitate; la risposta torna con l'id monouso ricevuto.
  onConfirmRequest: (listener) => {
    const text = (value, max) => String(value ?? '').slice(0, max);
    const handler = (_event, payload) => {
      const id = text(payload?.id, 64);
      if (!/^[a-f0-9]{32}$/.test(id)) return;
      const tone = ['danger', 'warning'].includes(payload?.tone) ? payload.tone : 'default';
      listener(Object.freeze({ id, tone, title: text(payload?.title, 200), message: text(payload?.message, 600), detail: text(payload?.detail, 2400),
        confirmLabel: text(payload?.confirmLabel, 40), cancelLabel: text(payload?.cancelLabel, 40) }));
    };
    ipcRenderer.on(CHANNELS.confirmRequest, handler);
    return () => ipcRenderer.removeListener(CHANNELS.confirmRequest, handler);
  },
  // Controlli finestra integrati nella barra: solo tre azioni note, lo stato torna come booleani.
  windowAction: (action) => ipcRenderer.invoke(CHANNELS.windowAction, ['minimize', 'toggle-maximize', 'close', 'state'].includes(action) ? action : 'state'),
  onWindowState: (listener) => {
    const handler = (_event, payload) => listener(Object.freeze({ maximized: payload?.maximized === true, fullscreen: payload?.fullscreen === true, focused: payload?.focused !== false }));
    ipcRenderer.on(CHANNELS.windowState, handler);
    return () => ipcRenderer.removeListener(CHANNELS.windowState, handler);
  },
  answerConfirm: (id, answer) => ipcRenderer.invoke(CHANNELS.confirmAnswer, { id: String(id).slice(0, 64), answer: answer === 'shown' ? 'shown' : answer === true }),
  onProactiveEvent: (listener) => { const handler = (_event, payload) => listener(payload); ipcRenderer.on(CHANNELS.proactiveEvent, handler); return () => ipcRenderer.removeListener(CHANNELS.proactiveEvent, handler); },
  onQuickPrompt: (listener) => {
    const handler = (_event, payload) => {
      const text = String(payload?.text || '').slice(0, 4000).trim();
      if (text) listener(Object.freeze({ text }));
    };
    ipcRenderer.on(CHANNELS.quickPrompt, handler);
    return () => ipcRenderer.removeListener(CHANNELS.quickPrompt, handler);
  },
  onWakeWordActivation: (listener) => {
    const handler = (_event, payload) => listener(Object.freeze({
      source: 'local-windows-sapi',
      detectedAt: Number.isFinite(Number(payload?.detectedAt)) ? Number(payload.detectedAt) : Date.now()
    }));
    ipcRenderer.on(CHANNELS.wakeWordActivation, handler);
    return () => ipcRenderer.removeListener(CHANNELS.wakeWordActivation, handler);
  }
});

// #endregion
