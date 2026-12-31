/**
 * @module application/ipc-contracts
 * @description Definisce canali IPC autoritativi e validatori dei payload.
 */
const { NexusError } = require('../core/errors');
const { effortOf } = require('./intelligence-routing');

// #region 01 — Canali autorizzati

const CHANNELS = Object.freeze({
  bootstrap: 'nexus:bootstrap',
  settings: 'nexus:settings',
  listModels: 'nexus:list-models',
  cancel: 'nexus:cancel',
  copy: 'nexus:copy',
  openExternal: 'nexus:open-external',
  chat: 'nexus:chat',
  health: 'nexus:ai-health',
  diagnostics: 'nexus:diagnostics',
  modelBenchmark: 'nexus:model-benchmark',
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

// #region 02 — Primitive e payload AI

function asText(value, { name, max, required = false, requiredMessage }) {
  const text = String(value ?? '').trim();
  if (required && !text) throw new NexusError(requiredMessage || `${name} è obbligatorio.`, { code: 'IPC_INPUT_REQUIRED' });
  if (text.length > max) throw new NexusError(`${name} supera il limite di ${max} caratteri.`, { code: 'IPC_INPUT_TOO_LARGE' });
  return text;
}

function selectReasoningMode(question, requestedMode = 'fast') {
  // La modalità scelta dal chiamante è autoritativa. Promuovere in base a
  // singole parole caricava il 14B durante normali conversazioni vocali,
  // causando attese imprevedibili. L'approfondimento resta sempre disponibile
  // come scelta esplicita, mentre voce e chat ordinaria restano sul modello 8B.
  void question;
  return requestedMode === 'deep' ? 'deep' : 'fast';
}

function parseExternalUrl(value) {
  const text = asText(value, { name: 'Il collegamento', max: 2048, required: true });
  let url;
  try { url = new URL(text); }
  catch { throw new NexusError('Collegamento non valido.', { code: 'IPC_INPUT_INVALID' }); }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new NexusError('Sono consentiti soltanto collegamenti HTTPS pubblici.', { code: 'IPC_INPUT_INVALID' });
  }
  return url.toString();
}

/** @param {{ turns?: number }} options quante battute precedenti accompagnano la domanda */
function parseChatRequest(payload = {}, { turns = 16 } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new NexusError('Richiesta chat non valida.', { code: 'IPC_INPUT_INVALID' });
  const question = asText(payload.question, { name: 'La domanda', max: 48000, required: true, requiredMessage: 'La domanda è obbligatoria.' });
  const mode = selectReasoningMode(question, ['deep', 'peak'].includes(payload.mode) ? 'deep' : 'fast');
  const history = Array.isArray(payload.history)
    ? payload.history.slice(-turns).filter((item) => item && ['user', 'assistant'].includes(item.role)).map((item) => ({
      role: item.role,
      content: asText(item.content, { name: 'Il messaggio', max: 48000 })
    }))
    : [];
  const attachmentIds = Array.isArray(payload.attachmentIds)
    ? payload.attachmentIds.slice(0, 8).map((value) => asText(value, { name: 'ID allegato', max: 128, required: true }))
    : [];
  return { question, mode, ...(payload.mode === 'peak' ? { peak: true } : {}), history, attachmentIds, effort: effortOf(payload.effort), ...(payload.canDraw === true ? { canDraw: true } : {}), ...(payload.canSave === true ? { canSave: true } : {}) };
}

const IMAGE_SIZES = new Set(['768x768', '1024x1024', '1024x1536', '1536x1024']);
const MAX_IMAGE_SOURCE = 12 * 1024 * 1024;

/** Immagine da creare, cambiare o ingrandire. */
function parseImageRequest(payload = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new NexusError('Richiesta immagine non valida.', { code: 'IPC_INPUT_INVALID' });
  const prompt = asText(payload.prompt, { name: 'La descrizione', max: 2_000, required: true });
  const size = IMAGE_SIZES.has(payload.size) ? payload.size : '1024x1024';
  if (!['edit', 'upscale'].includes(payload.mode)) return { prompt, size };
  const image = payload.image instanceof Uint8Array ? payload.image : null;
  if (!image?.byteLength || image.byteLength > MAX_IMAGE_SOURCE) throw new NexusError('Immagine di partenza non valida.', { code: 'IPC_INPUT_INVALID' });
  const strength = Number(payload.strength);
  return { prompt, size, mode: payload.mode, base: asText(payload.base, { name: 'La descrizione di partenza', max: 2_000 }), image, ...(strength > 0 && strength <= 1 ? { strength } : {}) };
}

function parseClipboardText(value) {
  return String(value ?? '').slice(0, 100000);
}

function parseRequestId(value) { return asText(value, { name: 'requestId', max: 128, required: true }); }
function parseModelName(value) { const model = asText(value, { name: 'Il modello', max: 128, required: true }); if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(model)) throw new NexusError('Nome modello non valido.', { code: 'IPC_INPUT_INVALID' }); return model; }
function parseEmbeddingRequest(value = {}) { if (!value || typeof value !== 'object') throw new NexusError('Richiesta embedding non valida.', { code: 'IPC_INPUT_INVALID' }); const items = Array.isArray(value.input) ? value.input : [value.input]; if (!items.length || items.length > 128) throw new NexusError('Numero input embedding non valido.', { code: 'IPC_INPUT_INVALID' }); return { input: items.map((item) => asText(item, { name: 'Input embedding', max: 12000, required: true })), model: value.model ? parseModelName(value.model) : undefined }; }
function parseTrainingExample(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new NexusError('Esempio di apprendimento non valido.', { code: 'IPC_INPUT_INVALID' });
  return {
    requestId: parseRequestId(value.requestId),
    prompt: asText(value.prompt, { name: 'Prompt approvato', max: 12000, required: true }),
    response: asText(value.response, { name: 'Risposta approvata', max: 30000, required: true }),
    ...(value.originalResponse ? {
      originalResponse: asText(value.originalResponse, { name: 'Risposta originale', max: 30000, required: true })
    } : {}),
    model: parseModelName(value.model),
    mode: value.mode === 'deep' ? 'deep' : 'fast'
  };
}

// #endregion

// #region 03 — Payload delle azioni

// Le azioni multi-pass reinseriscono una porzione verificata dei file letti nel
// planner. Il limite resta rigido per evitare payload IPC e contesti illimitati.
function parseAgentInstruction(value) { return asText(value, { name: 'La richiesta operativa', max: 24000, required: true }); }
function parseAgentPlanningRequest(value) {
  if (typeof value === 'string') return { instruction: parseAgentInstruction(value), observations: [] };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new NexusError('Richiesta operativa non valida.', { code: 'IPC_INPUT_INVALID' });
  }
  const instruction = asText(value.instruction, { name: 'La richiesta operativa originale', max: 12000, required: true, requiredMessage: 'La richiesta operativa originale è obbligatoria.' });
  const observations = Array.isArray(value.observations)
    ? value.observations.slice(0, 8).map((item) => asText(item, { name: 'L’osservazione dello strumento', max: 18000, required: true }))
    : [];
  if (observations.reduce((total, item) => total + item.length, 0) > 24000) {
    throw new NexusError('Le osservazioni operative superano il limite consentito.', { code: 'IPC_INPUT_TOO_LARGE' });
  }
  return { instruction, observations };
}
function parseActionTicket(value) { return asText(value, { name: 'Il ticket azione', max: 128, required: true }); }
function parseWorkflowId(value) {
  const id = asText(value, { name: 'Il workflow', max: 64, required: true });
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NexusError('ID workflow non valido.', { code: 'IPC_INPUT_INVALID' });
  return id;
}
function parseWorkflowCreate(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new NexusError('Workflow non valido.', { code: 'IPC_INPUT_INVALID' });
  const summary = asText(value.summary, { name: 'La sintesi workflow', max: 1000, required: true });
  if (!Array.isArray(value.steps) || !value.steps.length || value.steps.length > 8) throw new NexusError('Il workflow deve contenere da 1 a 8 passaggi.', { code: 'IPC_INPUT_INVALID' });
  let totalBytes = 0;
  const steps = value.steps.map((step, index) => {
    if (!step || typeof step !== 'object' || Array.isArray(step)) throw new NexusError(`Passaggio ${index + 1} non valido.`, { code: 'IPC_INPUT_INVALID' });
    const tool = asText(step.tool, { name: `Lo strumento del passaggio ${index + 1}`, max: 64, required: true });
    if (!/^[a-z][a-z0-9_]*$/.test(tool)) throw new NexusError(`Strumento del passaggio ${index + 1} non valido.`, { code: 'IPC_INPUT_INVALID' });
    const argumentsValue = step.arguments && typeof step.arguments === 'object' && !Array.isArray(step.arguments) ? step.arguments : {};
    try { totalBytes += Buffer.byteLength(JSON.stringify(argumentsValue), 'utf8'); }
    catch { throw new NexusError(`Argomenti del passaggio ${index + 1} non validi.`, { code: 'IPC_INPUT_INVALID' }); }
    return {
      id: step.id ? asText(step.id, { name: `L’ID del passaggio ${index + 1}`, max: 80, required: true }) : undefined,
      tool,
      arguments: argumentsValue
    };
  });
  if (totalBytes > 1_000_000) throw new NexusError('Il workflow supera il limite consentito.', { code: 'IPC_INPUT_TOO_LARGE' });
  return { summary, steps };
}
function parseWorkflowDecision(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.approved !== 'boolean') {
    throw new NexusError('Decisione workflow non valida.', { code: 'IPC_INPUT_INVALID' });
  }
  return {
    workflowId: parseWorkflowId(value.workflowId),
    ticketId: parseActionTicket(value.ticketId),
    approved: value.approved
  };
}
function parseProvisioningProfile(value) { const profile = asText(value, { name: 'Il profilo AI', max: 32, required: true }); if (!['lite', 'essential', 'complete', 'ultra'].includes(profile)) throw new NexusError('Profilo AI non valido.', { code: 'IPC_INPUT_INVALID' }); return profile; }

module.exports = { CHANNELS, parseChatRequest, parseImageRequest, parseClipboardText, parseExternalUrl, parseEmbeddingRequest, parseModelName, parseRequestId, parseAgentInstruction, parseAgentPlanningRequest, parseActionTicket, parseWorkflowId, parseWorkflowCreate, parseWorkflowDecision, parseTrainingExample, parseProvisioningProfile, selectReasoningMode };

// #endregion
