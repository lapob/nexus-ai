/**
 * @module application/routines
 * @description Percorsi: il proprietario tocca «Registra» in Control, fa quello che fa di solito con le app e l'audio del
 * PC, e da lì in poi tutto si ripete con un tocco. Si registrano solo comandi già ammessi e riusciti, e ripetendoli
 * ognuno ripassa dagli stessi controlli: un percorso non può fare nulla che un tocco non possa già fare.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { normalizePresenceAction, presenceActionChangesState, presencePostconditionSatisfied, PRESENCE_PROTOCOL_VERSION } = require('../remote/desktop-presence-contract');

const SCHEMA = 1;
const MAX_ROUTINES = 12;
const MAX_STEPS = 16;
const RECORDING_MS = 15 * 60_000;
const PARALLEL = 4;
const APPEAR_MS = 8_000;
const POLL_MS = 200;
const OPENS = Object.freeze({ 'open-full-app': ['nexusnxs', 'NexusNXS'], 'open-claude': ['claude', 'Claude'] });
const CLOSES = Object.freeze({ 'close-full-app': ['nexusnxs', 'NexusNXS'], 'close-claude': ['claude', 'Claude'] });
const OUTPUT_ID = /^[0-9a-f]{12}$/;

const failure = (message, code, status = 400) => Object.assign(new Error(message), { code, status });
const words = (value) => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60);

// #region 01 — Passi

/** Un passo riletto dal disco o appena registrato, con i soli campi previsti; null se non è valido. */
function cleanStep(value) {
  const kind = value?.kind, app = String(value?.app || ''), label = words(value?.label);
  if (kind === 'volume') return Number.isInteger(value.level) && value.level >= 0 && value.level <= 100 ? { kind, level: value.level } : null;
  if (kind === 'mute') return { kind, on: value.on === true };
  if (kind === 'output') return OUTPUT_ID.test(value.output) ? { kind, output: value.output, label } : null;
  if (!['open', 'close', 'move'].includes(kind)) return null;
  try { commandOf({ kind, app }); } catch { return null; }
  if (kind !== 'move') return { kind, app, label };
  return Number.isInteger(value.monitor) && value.monitor >= 0 && value.monitor < 8 ? { kind, app, label, monitor: value.monitor } : null;
}

/** Il comando di un passo sulle app, normalizzato dallo stesso contratto dei comandi singoli. */
function commandOf({ kind, app }) {
  const own = kind === 'move' ? null : Object.entries(kind === 'open' ? OPENS : CLOSES).find(([, [id]]) => id === app);
  return normalizePresenceAction(own ? { action: own[0] } : { action: `${kind}-application`, applicationId: app });
}

const aboutApp = (step) => ['open', 'close', 'move'].includes(step.kind);

/** Aggiunge un passo: l'ultimo volume vale per tutti, un'app aperta e richiusa resta com'è stata fatta. */
function addStep(steps, step) {
  const replaces = (old) => old.kind === step.kind && (aboutApp(step) ? old.app === step.app : true);
  const kept = steps.filter((old) => !replaces(old));
  return [...kept, step].slice(-MAX_STEPS);
}

/** «Brave, Claude, volume 40%»: il nome nasce dai passi, senza chiedere di scriverlo. */
function nameOf(steps) {
  const opened = steps.filter((step) => step.kind === 'open').map((step) => step.label);
  const closed = steps.filter((step) => step.kind === 'close').map((step) => step.label);
  const moved = steps.filter((step) => step.kind === 'move' && !opened.includes(step.label)).map((step) => step.label);
  const output = steps.find((step) => step.kind === 'output'), volume = steps.find((step) => step.kind === 'volume'), mute = steps.find((step) => step.kind === 'mute');
  const parts = [...opened, ...moved, ...(closed.length ? [`chiudi ${closed.join(', ')}`] : []), ...(output ? [output.label] : []), ...(volume ? [`volume ${volume.level}%`] : []), ...(mute ? [mute.on ? 'muto' : 'audio acceso'] : [])];
  const name = parts.join(', ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// #endregion

// #region 02 — Servizio

/**
 * @param {object} options
 * @param {string} options.statePath
 * @param {() => Promise<object>} options.status Stato normalizzato delle app.
 * @param {(command:object, context:object) => Promise<unknown>} options.act Comando sulle app.
 * @param {(command:object) => Promise<object>} options.media Comando audio.
 */
function createRoutines({ statePath, status, act, media, now = Date.now, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  let routines = load();
  /** Una registrazione per dispositivo: quello che fa un altro non ci finisce dentro. */
  const recordings = new Map();
  let running = null, last = null;

  function load() {
    try {
      const value = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (value?.schema !== SCHEMA || !Array.isArray(value.routines)) return [];
      return value.routines.slice(0, MAX_ROUTINES).map((entry) => ({ id: String(entry?.id || ''), steps: (Array.isArray(entry?.steps) ? entry.steps : []).slice(0, MAX_STEPS).map(cleanStep).filter(Boolean) }))
        .filter((entry) => /^[0-9a-f-]{36}$/.test(entry.id) && entry.steps.length);
    } catch { return []; /* primo avvio o file illeggibile: nessun percorso */ }
  }

  function save() {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(`${statePath}.tmp`, `${JSON.stringify({ schema: SCHEMA, routines })}\n`);
    fs.renameSync(`${statePath}.tmp`, statePath);
  }

  function recording(deviceId) {
    const current = recordings.get(deviceId);
    if (current && now() - current.at > RECORDING_MS) { recordings.delete(deviceId); return null; }
    return current || null;
  }

  function find(id) {
    const routine = routines.find((entry) => entry.id === String(id || ''));
    if (!routine) throw failure('Questo percorso non esiste più.', 'ROUTINE_MISSING', 404);
    return routine;
  }

  const withName = ({ id, steps }) => ({ id, name: nameOf(steps), steps });

  /** Attende che lo stato soddisfi la condizione; falso allo scadere. */
  async function until(condition) {
    const deadline = now() + APPEAR_MS;
    for (;;) {
      const current = await status();
      if (condition(current)) return true;
      if (now() >= deadline) return false;
      await wait(POLL_MS);
    }
  }

  async function runApp(step, context) {
    const request = commandOf(step);
    const send = () => act({ version: PRESENCE_PROTOCOL_VERSION, requestId: crypto.randomUUID(), action: request.action, ...(request.applicationId ? { applicationId: request.applicationId } : {}) }, { ...context, approvedAt: now() });
    if (step.kind === 'move') {
      // Appena aperta, la finestra può metterci qualche secondo; poi si passa di monitor in monitor fino a quello registrato.
      if (!await until((current) => current.places?.[step.app] !== undefined)) return false;
      let current = await status();
      if (step.monitor >= current.monitors) return false;
      for (let hop = 0; hop < current.monitors && current.places?.[step.app] !== step.monitor; hop += 1) {
        presenceActionChangesState(current, request);
        await send();
        current = await status();
      }
      return current.places?.[step.app] === step.monitor;
    }
    if (!presenceActionChangesState(await status(), request)) return true;
    await send();
    return until((current) => presencePostconditionSatisfied(current, request));
  }

  async function runStep(step, context) {
    try {
      if (aboutApp(step)) return await runApp(step, context);
      await media(step.kind === 'volume' ? { op: 'volume', value: step.level } : step.kind === 'mute' ? { op: 'mute', value: step.on } : { op: 'output', value: step.output });
      return true;
    } catch { return false; }
  }

  /** I passi vicini su app diverse partono insieme; uno spostamento aspetta la sua finestra. */
  async function perform(steps, context, allowed) {
    const failed = [];
    let at = 0;
    while (at < steps.length) {
      if (!allowed()) return failed;
      const group = [steps[at]];
      if (steps[at].kind !== 'move') while (at + group.length < steps.length && group.length < PARALLEL && steps[at + group.length].kind !== 'move') group.push(steps[at + group.length]);
      const outcomes = await Promise.all(group.map((step) => runStep(step, context)));
      outcomes.forEach((done, index) => { if (!done) failed.push(group[index].label || 'Audio'); });
      at += group.length;
      if (running) running.done = at;
    }
    // Aprendole insieme può restare davanti quella più lenta: davanti va l'ultima aperta, come nella registrazione.
    const front = steps.filter((step) => step.kind === 'open').at(-1);
    if (front && steps.filter((step) => step.kind === 'open').length > 1 && !failed.includes(front.label) && allowed()) await runStep(front, context);
    return failed;
  }

  return {
    summary(deviceId) {
      const current = recording(deviceId);
      return { available: true, routines: routines.map(withName), recording: current ? { steps: current.steps, name: nameOf(current.steps) } : null, running, last };
    },
    record(deviceId) { recordings.set(deviceId, { at: now(), steps: [] }); },
    cancel(deviceId) { recordings.delete(deviceId); },
    /** Un comando riuscito di un dispositivo che sta registrando. */
    note(deviceId, step) {
      const current = recording(deviceId), valid = current && cleanStep(step);
      if (!valid) return false;
      current.steps = addStep(current.steps, valid);
      current.at = now();
      return true;
    },
    /** Passo da un comando sulle app, con il nome che l'app ha in quel momento. */
    noteApp(deviceId, request, current) {
      const own = OPENS[request.action] || CLOSES[request.action];
      const app = own ? own[0] : request.applicationId;
      const kind = request.action.split('-')[0];
      const label = own?.[1] || { nexusnxs: 'NexusNXS', claude: 'Claude' }[app] || current.applications?.find((entry) => entry.id === app)?.label || app;
      return this.note(deviceId, { kind, app, label, monitor: current.places?.[app] });
    },
    noteMedia(deviceId, command, state) {
      if (command.op === 'volume') return this.note(deviceId, { kind: 'volume', level: command.value });
      if (command.op === 'mute') return this.note(deviceId, { kind: 'mute', on: command.value === true });
      if (command.op === 'output') return this.note(deviceId, { kind: 'output', output: command.value, label: state?.outputs?.find((entry) => entry.id === command.value)?.name || 'Uscita audio' });
      return false;
    },
    save(deviceId) {
      const current = recording(deviceId);
      if (!current?.steps.length) throw failure('Non c’è ancora nulla da salvare.', 'ROUTINE_EMPTY');
      if (routines.length >= MAX_ROUTINES) throw failure('Hai già dodici percorsi: togline uno.', 'ROUTINE_LIMIT');
      routines = [...routines, { id: crypto.randomUUID(), steps: current.steps }];
      recordings.delete(deviceId);
      save();
    },
    remove(id) { const routine = find(id); routines = routines.filter((entry) => entry !== routine); save(); },
    /** Parte subito e prosegue da solo: chi l'ha chiesto legge l'avanzamento nel riepilogo. */
    run(id, context, { allowed = () => true } = {}) {
      const routine = find(id);
      if (running) throw failure('Un percorso è già in corso.', 'ROUTINE_BUSY', 409);
      running = { id: routine.id, done: 0, total: routine.steps.length };
      return perform(routine.steps, context, allowed).catch(() => ['PC']).then((failed) => {
        last = { id: routine.id, at: now(), failed };
        running = null;
        return last;
      });
    }
  };
}

// #endregion

module.exports = { createRoutines, cleanStep, addStep, nameOf };
