/**
 * @module application/automations
 * @description Attività AI programmate («ogni giorno alle 8 riassumi le notizie») e regole «se succede, allora» sul PC.
 * Le attività nascono dalla chat o da Control, girano solo a motore AI già acceso e libero e lasciano il risultato in
 * una conversazione propria. Le regole leggono temperature e memoria e possono avvisare o spegnere il motore AI: mai il
 * PC, mai un programma. Nulla parte se il proprietario non l'ha creato.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = 1;
const MAX_TASKS = 20;
const MAX_RULES = 8;
const MAX_PROMPT = 1_000;
const TICK_MS = 15_000;
const RUN_TIMEOUT_MS = 5 * 60_000;
const SUSTAIN_MS = 45_000;
const COOLDOWN_MS = 30 * 60_000;
const DAYS = Object.freeze(['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']);
const EVERY_DAY = Object.freeze([0, 1, 2, 3, 4, 5, 6]);

/** Cosa si può sorvegliare: soglie proposte e limiti entro cui una soglia ha senso. */
const SENSORS = Object.freeze({
  gpuC: Object.freeze({ label: 'Temperatura GPU', unit: ' °C', choices: Object.freeze([75, 80, 85, 90]) }),
  cpuC: Object.freeze({ label: 'Temperatura CPU', unit: ' °C', choices: Object.freeze([80, 85, 90, 95]) }),
  ram: Object.freeze({ label: 'RAM occupata', unit: '%', choices: Object.freeze([80, 85, 90, 95]) })
});
const ACTIONS = Object.freeze({ notify: 'Avvisami', 'ai-stop': 'Avvisami e spegni l’AI' });

// #region 01 — Dalla frase alla pianificazione

const TIME = String.raw`(?:alle?\s+(?:ore\s+)?(\d{1,2})(?:[:.](\d{2}))?|all['’]una|a\s+(mezzogiorno|mezzanotte))`;
const DAY = 'luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|sabato|domenica';
const WHEN = new RegExp(String.raw`(?:(ogni\s+giorno|tutti\s+i\s+giorni)|ogni\s+(mattina|pomeriggio|sera)|(nei\s+giorni\s+feriali|dal\s+luned[iì]\s+al\s+venerd[iì])|(nel\s+(?:fine\s*settimana|weekend))|(?:ogni|tutti\s+i|tutte\s+le)\s+((?:${DAY})(?:(?:\s*,\s*|\s+e\s+)(?:${DAY}))*)|(oggi|domani))(?:[,\s]+${TIME})?`, 'iu');
const PART_OF_DAY = Object.freeze({ mattina: 8, pomeriggio: 15, sera: 20 });
const LIST_CUE = /^(?:mostra(?:mi)?|elenca|quali\s+sono|vedi)\s+(?:le\s+)?(?:mie\s+)?attività\s+programmate[?.!\s]*$/iu;
const WEB_CUE = /\b(?:notizi[ae]|meteo|temp[oi]\s+(?:fa|farà)|prezz[oi]|quotazion[ei]|borsa|risultat[oi]|uscit[ae]|novità|cerca|online|sul\s+web|traffico)\b/iu;

// Un'attività è un ordine: «mi alzo ogni giorno alle 7» racconta, «dimmi…» chiede.
const COMMAND = /^(?:(?:riassum|elenc|cerc|trov|controll|verific|scriv|legg|prepar|propon|suggerisc|consigli|cre|gener|analizz|spieg|tradu|raccont|insegn|raccogli|confront|calcol|aggiorn|avvis|ricord|mand|invi|mostr|pianific|organizz)(?:a|i|ci|gli)?(?:mi|ci)?|(?:di|fa|da)mmi|fai|dammi)(?=[\s,:]|$)/iu;

const dayIndex = (name) => DAYS.findIndex((day) => day.slice(0, 3) === name.toLocaleLowerCase('it-IT').slice(0, 3));

/**
 * Riconosce una pianificazione solo in testa o in coda alla frase, e solo se resta qualcosa da fare: «che si fa ogni
 * giorno alle 8 in palestra?» non deve creare nulla.
 */
function parseSchedule(source, now = new Date()) {
  const text = String(source || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!text || text.length > MAX_PROMPT || /\?\s*$/.test(text)) return null;
  const match = WHEN.exec(text);
  if (!match) return null;
  const [whole, daily, part, weekdays, weekend, names, once, hourText, minuteText, special] = match;
  const before = text.slice(0, match.index).replace(/[\s,;:]+$/, '');
  const after = text.slice(match.index + whole.length).replace(/^[\s,;:.]+/, '');
  if (before && after.replace(/[.!\s]+$/, '')) return null;
  const hasTime = /all|a\s+mezz/i.test(whole.slice((daily || part || weekdays || weekend || names || once).length));
  if (!hasTime && !part) return null;
  const hour = special ? (/giorno/i.test(special) ? 12 : 0) : hourText !== undefined ? Number(hourText) : hasTime ? 13 : PART_OF_DAY[part.toLowerCase()];
  const minute = Number(minuteText || 0);
  if (hour > 23 || minute > 59) return null;
  const prompt = (before || after).replace(/^(?:e\s+|poi\s+|per favore[,\s]+)/i, '').trim();
  if (prompt.length < 4 || !COMMAND.test(prompt)) return null;
  const days = weekdays ? [1, 2, 3, 4, 5] : weekend ? [0, 6] : names ? [...new Set(names.split(/\s*,\s*|\s+e\s+/i).map(dayIndex))].sort() : [...EVERY_DAY];
  const result = { prompt: prompt[0].toLocaleUpperCase('it-IT') + prompt.slice(1), hour, minute, days, once: '' };
  if (once) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (/domani/i.test(once) ? 1 : 0), hour, minute);
    if (day <= now) return null;
    result.once = dateKey(day);
  }
  return result;
}

function dateKey(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }

function clock({ hour, minute }) { return `${hour}:${String(minute).padStart(2, '0')}`; }

/** «ogni giorno alle 8:00», «lunedì e giovedì alle 18:30», «il 24 dicembre alle 9:00». */
function describeSchedule(task) {
  const at = ` alle ${clock(task)}`;
  if (task.once) {
    const [year, month, day] = task.once.split('-').map(Number);
    return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long' }).format(new Date(year, month - 1, day)).replace(/^/, 'il ') + at;
  }
  const days = task.days.join('');
  if (days === '0123456') return `ogni giorno${at}`;
  if (days === '12345') return `dal lunedì al venerdì${at}`;
  if (days === '06') return `sabato e domenica${at}`;
  const names = [...task.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((day) => DAYS[day]);
  return `${names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : `ogni ${names[0]}`}${at}`;
}

/** Il momento previsto oggi, se l'attività tocca oggi ed è già passato; altrimenti null. */
function dueAt(task, now) {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), task.hour, task.minute).getTime();
  if (at > now.getTime() || at < task.createdAt) return null;
  if (task.once ? task.once !== dateKey(now) : !task.days.includes(now.getDay())) return null;
  return task.lastDay === dateKey(now) ? null : at;
}

function nextAt(task, now) {
  if (!task.enabled) return 0;
  for (let offset = 0; offset < 8; offset += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, task.hour, task.minute);
    if (day <= now || (task.once ? task.once !== dateKey(day) : !task.days.includes(day.getDay()))) continue;
    return day.getTime();
  }
  return 0;
}

// #endregion

// #region 02 — Regole

/** Supera la soglia per 45 secondi di fila; poi tace mezz'ora e finché il valore non è sceso di 5. */
function evaluateRule(rule, value, memory, now) {
  const state = memory[rule.id] ||= { since: 0, armed: true, firedAt: 0 };
  if (!Number.isFinite(value) || value <= 0) { state.since = 0; return false; }
  if (value <= rule.above - 5) state.armed = true;
  if (value < rule.above) { state.since = 0; return false; }
  state.since ||= now;
  if (!state.armed || now - state.since < SUSTAIN_MS || (state.firedAt && now - state.firedAt < COOLDOWN_MS)) return false;
  Object.assign(state, { armed: false, firedAt: now });
  return true;
}

const describeRule = (rule) => `${SENSORS[rule.sensor].label} oltre ${rule.above}${SENSORS[rule.sensor].unit}`;

// #endregion

// #region 03 — Servizio

/**
 * @param {object} options
 * @param {string} options.statePath
 * @param {{get:Function,save:Function}} options.conversations
 * @param {(request:object) => Promise<object>} options.ask stessa strada di una domanda del proprietario
 * @param {() => {aiOn:boolean,busy:boolean}} options.situation
 * @param {() => {gpuC?:number,cpuC?:number,ram?:number}} options.sample
 * @param {() => void} options.stopAi
 * @param {(kind:string, reference:string) => void} options.notify
 */
function createAutomations({ statePath, conversations, ask, situation, sample = () => ({}), stopAi = () => {}, notify = () => {}, logger, now = Date.now }) {
  let state = load();
  const memory = {};
  let timer = null;
  let running = null;

  function load() {
    try {
      const value = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (value?.schema === SCHEMA && Array.isArray(value.tasks) && Array.isArray(value.rules)) return value;
    } catch { /* primo avvio o file illeggibile: nessuna attività */ }
    return { schema: SCHEMA, tasks: [], rules: [] };
  }

  function save() {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(`${statePath}.tmp`, `${JSON.stringify(state)}\n`);
    fs.renameSync(`${statePath}.tmp`, statePath);
  }

  const invalid = (message) => Object.assign(new Error(message), { status: 400, code: 'AUTOMATION_INVALID' });
  const find = (list, id) => list.find((item) => item.id === String(id || '')) || (() => { throw Object.assign(new Error('Non esiste più.'), { status: 404, code: 'AUTOMATION_MISSING' }); })();

  function addTask({ prompt, hour, minute = 0, days = EVERY_DAY, once = '', web }) {
    const text = String(prompt || '').replace(/\u0000/g, '').trim();
    const chosen = [...new Set((Array.isArray(days) ? days : []).map(Number))].filter((day) => EVERY_DAY.includes(day)).sort();
    if (!text || text.length > MAX_PROMPT) throw invalid('Scrivi cosa deve fare l’AI.');
    if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) throw invalid('Orario non valido.');
    if (!chosen.length || (once && !/^\d{4}-\d{2}-\d{2}$/.test(once))) throw invalid('Scegli almeno un giorno.');
    if (state.tasks.length >= MAX_TASKS) throw invalid(`Al massimo ${MAX_TASKS} attività programmate: togline una.`);
    const task = { id: crypto.randomUUID(), prompt: text, hour, minute, days: chosen, once, web: web === undefined ? WEB_CUE.test(text) : web === true, enabled: true, createdAt: now(), lastDay: '', lastAt: 0, status: '', answer: '', conversationId: '' };
    state.tasks.push(task);
    save();
    return task;
  }

  function setRule({ sensor, above, action }) {
    if (!SENSORS[sensor]?.choices.includes(above) || !Object.hasOwn(ACTIONS, action)) throw invalid('Regola non valida.');
    const same = state.rules.find((rule) => rule.sensor === sensor && rule.action === action);
    if (!same && state.rules.length >= MAX_RULES) throw invalid('Troppe regole: togline una.');
    const rule = same || { id: crypto.randomUUID(), sensor, action, lastAt: 0, lastValue: 0 };
    Object.assign(rule, { above, enabled: true });
    if (!same) state.rules.push(rule);
    delete memory[rule.id];
    save();
    return rule;
  }

  async function runTask(task, { manual = false } = {}) {
    if (running) return false;
    running = task.id;
    const started = new Date(now());
    try {
      const at = now();
      const record = (task.conversationId && conversations.get(task.conversationId))
        || conversations.save({ id: crypto.randomUUID(), title: `Programmata: ${task.prompt.slice(0, 70)}`, createdAt: at, updatedAt: at, incomplete: false, turns: [] });
      task.conversationId = record.id;
      // Ogni volta una domanda nuova: le risposte di ieri restano nella cronologia ma non influenzano quella di oggi.
      const updated = await ask({ conversation: { ...record, turns: [] }, text: task.prompt, web: task.web, signal: AbortSignal.timeout(RUN_TIMEOUT_MS) });
      const turns = Array.isArray(updated?.turns) ? updated.turns : [];
      conversations.save({ ...record, updatedAt: now(), incomplete: false, turns: [...record.turns.slice(-58), ...turns] });
      task.answer = String(turns.findLast((turn) => turn.role === 'assistant')?.content || '').slice(0, 4_000);
      task.status = 'done';
    } catch (error) {
      task.status = 'failed';
      logger?.warn?.('Attività programmata non completata.', { error });
    } finally {
      running = null;
      // Una prova a mano non sostituisce il giro previsto più tardi.
      const passed = new Date(started.getFullYear(), started.getMonth(), started.getDate(), task.hour, task.minute) <= started;
      if (!manual || passed) task.lastDay = dateKey(started);
      task.lastAt = now();
      if (task.once && !manual) task.enabled = false;
      save();
    }
    notify(task.status === 'done' ? 'task-done' : 'task-failed', `task-${task.id}-${task.lastAt}`);
    return true;
  }

  async function tick() {
    const at = now();
    const active = state.rules.filter((rule) => rule.enabled);
    if (active.length) {
      let values = null;
      try { values = await sample(); } catch { values = null; }
      for (const rule of active) {
        const value = Number(values?.[rule.sensor]);
        if (!evaluateRule(rule, value, memory, at)) continue;
        Object.assign(rule, { lastAt: at, lastValue: Math.round(value) });
        save();
        if (rule.action === 'ai-stop' && situation().aiOn) stopAi();
        notify('rule-fired', `rule-${rule.id}-${at}`);
      }
    }
    const today = new Date(at);
    let changed = false;
    for (const task of state.tasks) {
      if (task.enabled && task.once && task.once < dateKey(today)) { task.enabled = false; task.status = 'missed'; changed = true; }
    }
    if (changed) save();
    const due = state.tasks.find((task) => task.enabled && dueAt(task, today));
    if (!due || running) return;
    const { aiOn, busy } = situation();
    if (aiOn && !busy) await runTask(due);
  }

  return {
    start() { timer = setInterval(() => void tick(), TICK_MS); timer.unref?.(); return () => this.stop(); },
    stop() { clearInterval(timer); },
    tick,
    addTask,
    setRule,
    /** Esegue adesso; il risultato arriva come notifica. */
    runNow(id) {
      const task = find(state.tasks, id);
      const { aiOn, busy } = situation();
      if (!aiOn) throw Object.assign(new Error('Accendi prima il motore AI.'), { status: 409, code: 'AI_OFF' });
      if (busy || running) throw Object.assign(new Error('L’AI sta già lavorando: riprova tra poco.'), { status: 409, code: 'AI_BUSY' });
      return runTask(task, { manual: true });
    },
    setEnabled(id, on) { const item = find([...state.tasks, ...state.rules], id); item.enabled = on === true; delete memory[item.id]; save(); },
    remove(id) { find([...state.tasks, ...state.rules], id); state.tasks = state.tasks.filter((item) => item.id !== id); state.rules = state.rules.filter((item) => item.id !== id); save(); },
    /** Risposta alla frase che crea o elenca attività; null se la frase non parla di questo. */
    fromChat(text) {
      if (LIST_CUE.test(String(text || '').trim())) {
        const active = state.tasks.filter((task) => task.enabled);
        return active.length ? `Le attività programmate sono:\n\n${active.map((task) => `- **${task.prompt}**, ${describeSchedule(task)}`).join('\n')}\n\nSi sospendono e si tolgono da Control, in Servizi.` : 'Non c’è nessuna attività programmata. Per crearne una scrivi, ad esempio: «Ogni giorno alle 8 riassumi le notizie».';
      }
      const parsed = parseSchedule(text, new Date(now()));
      if (!parsed) return null;
      let task;
      try { task = addTask(parsed); } catch (error) { return error.message; }
      return `Fatto: **${task.prompt}**, ${describeSchedule(task)}.\n\nParte solo se il motore AI è acceso; se a quell’ora è spento, la faccio appena lo accendi, nella stessa giornata. Il risultato arriva su Control e in una conversazione dedicata. Puoi sospenderla o toglierla da Control, in Servizi.`;
    },
    summary() {
      const at = new Date(now());
      const { aiOn } = situation();
      return {
        available: true, aiOn,
        tasks: state.tasks.map((task) => ({
          id: task.id, prompt: task.prompt, when: describeSchedule(task), enabled: task.enabled, web: task.web, lastAt: task.lastAt, answer: task.answer,
          status: running === task.id ? 'running' : task.enabled && dueAt(task, at) ? 'waiting' : task.status, nextAt: nextAt(task, at)
        })),
        rules: state.rules.map((rule) => ({ id: rule.id, title: describeRule(rule), action: rule.action, actionLabel: ACTIONS[rule.action], enabled: rule.enabled, lastAt: rule.lastAt, lastValue: rule.lastValue ? `${rule.lastValue}${SENSORS[rule.sensor].unit}` : '' })),
        sensors: Object.entries(SENSORS).map(([id, sensor]) => ({ id, label: sensor.label, unit: sensor.unit, choices: sensor.choices })),
        actions: Object.entries(ACTIONS).map(([id, label]) => ({ id, label }))
      };
    }
  };
}

// #endregion

module.exports = { createAutomations, describeSchedule, dueAt, evaluateRule, parseSchedule };