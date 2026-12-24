/**
 * @module agents/agent-catalog
 * @description Catalogo degli strumenti dell'agente tenuto dal server. L'app desktop esegue gli strumenti sul proprio computer, con
 * i suoi consensi; il server decide soltanto il passo successivo. Dal client arrivano nomi, mai schemi o istruzioni di sistema.
 */
const { TypedToolRegistry } = require('./typed-tools');
const { registerCoreTools } = require('./core-tools');
const { registerActionTools } = require('./action-tools');
const { registerBrowserTools } = require('./browser-tools');
const { registerDesktopTools } = require('./desktop-tools');
const { TOOL_DEFINITIONS } = require('./action-runtime');
const { formatUntrustedData } = require('../application/prompt-security');
const { registerMemoryTools, registerPlanTool } = require('../application/agent-chat');

const MAX_STEP_MESSAGES = 64;
const MAX_STEP_CHARS = 160_000;
const APPLICATION_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

function catalogError(message, code = 'AGENT_REQUEST_INVALID') { return Object.assign(new Error(message), { code, status: 400 }); }

/** Definizioni dichiarate al modello, limitate agli strumenti che il client dice di possedere. */
function agentToolDefinitions(names, { applications = [] } = {}) {
  const unavailable = () => { throw new Error('Il server non esegue strumenti dell’agente.'); };
  const registry = registerCoreTools(new TypedToolRegistry({ audience: 'private' }), { knowledgeIndex: { search: unavailable }, webResearch: { search: unavailable } });
  registerMemoryTools(registry, { memoryStore: { findRelevant: unavailable, remember: unavailable } });
  registerPlanTool(registry);
  registerActionTools(registry, { actionRuntime: { capabilities: () => ({
    tools: TOOL_DEFINITIONS, integrations: [],
    applications: applications.filter((id) => typeof id === 'string' && APPLICATION_ID.test(id)).slice(0, 48).map((id) => ({ id }))
  }) } });
  registerBrowserTools(registry);
  registerDesktopTools(registry);
  const wanted = new Set(Array.isArray(names) ? names.slice(0, 64).map(String) : []);
  return registry.definitionsForModel().filter((definition) => wanted.has(definition.function.name));
}

/** Trascrizione del client: solo turni utente, assistente e risultati. Le istruzioni di sistema le mette sempre il server. */
function agentTranscript(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_STEP_MESSAGES) throw catalogError('Conversazione dell’agente non valida.');
  let total = 0;
  const turns = messages.filter((message) => ['user', 'assistant', 'tool'].includes(message?.role)).map((message) => {
    if (typeof message.content !== 'string') throw catalogError('Messaggio dell’agente non valido.');
    total += message.content.length;
    const toolCalls = message.role === 'assistant' && Array.isArray(message.toolCalls)
      ? message.toolCalls.slice(0, 4).map((call) => ({ id: String(call?.id || '').slice(0, 64), name: String(call?.name || ''), arguments: call?.arguments && typeof call.arguments === 'object' && !Array.isArray(call.arguments) ? call.arguments : {} }))
      : null;
    if (toolCalls) total += JSON.stringify(toolCalls).length;
    return { role: message.role, content: message.content, ...(toolCalls?.length ? { toolCalls } : {}), ...(message.role === 'tool' ? { toolName: String(message.toolName || '') } : {}) };
  });
  if (!turns.some((message) => message.role === 'user' && message.content.trim())) throw catalogError('Manca la richiesta dell’utente.');
  if (total > MAX_STEP_CHARS) throw catalogError('La conversazione dell’agente è troppo lunga.', 'AGENT_REQUEST_TOO_LARGE');
  return turns;
}

/**
 * Ultimo passo: senza strumenti da offrire, un modello che rivede le proprie chiamate prova a farne altre e non risponde.
 * I risultati diventano quindi materiale di una domanda ordinaria.
 */
function conclusionMessages(transcript) {
  const question = [...transcript].reverse().find((message) => message.role === 'user');
  const start = transcript.lastIndexOf(question);
  const results = transcript.slice(start + 1).flatMap((message) => (message.role === 'tool' ? [`[${message.toolName}] ${message.content}`] : message.content.trim() ? [`[nota] ${message.content}`] : []));
  return [
    ...transcript.slice(0, start).filter((message) => message.role !== 'tool' && message.content.trim()).map(({ role, content }) => ({ role, content })),
    { role: 'user', content: results.length ? `${question.content}\n\n${formatUntrustedData('RISULTATI_STRUMENTI', results.join('\n'), 60_000)}` : question.content }
  ];
}

/** «Qual è l'ultima versione e quando è uscita?»: la seconda parte si perde facilmente, quindi si nomina. */
function requestPartsDirective(question = '') {
  const parts = [...String(question).slice(0, 2_000).matchAll(/(?:,|;|\be|\bed|\band)\s+((?:quando|quanto|quanti|quante|quale|quali|chi|dove|come|perché|che|cosa|when|how|who|where|why|which|what)\b[^?.;\n]{2,90})/giu)].map((match) => match[1].trim()).slice(0, 4);
  return parts.length ? `La richiesta ha più parti. Oltre alla prima, rispondi anche a: ${parts.map((part) => `«${part}»`).join(', ')}. Se la pagina aperta non lo dice, cerca ancora prima di concludere.` : '';
}

module.exports = { requestPartsDirective, conclusionMessages, agentToolDefinitions, agentTranscript };