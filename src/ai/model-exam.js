/**
 * @module ai/model-exam
 * @description Esame dei modelli di chat installati, pesato sui compiti che il proprietario chiede davvero.
 * Le conversazioni si leggono in locale solo per contare i tipi di richiesta: nessun testo viene salvato, inviato
 * o usato per addestrare. Le domande d'esame sono quelle sintetiche della suite versionata, corrette da regole
 * fisse e non da un'altra AI. Gira solo a motore già acceso, si ferma alla prima richiesta vera e riprende da dove
 * era. Un modello nuovo viene soltanto proposto, e solo se vince.
 */
const fs = require('node:fs');
const path = require('node:path');
const { publicModelName } = require('./model-manifest');

const SCHEMA = 1;
const DAY = 24 * 60 * 60_000;
const NIGHT = { from: 1, to: 7 };
const IDLE_MS = 20 * 60_000;
/** Un voto mancante o superato si rifà appena il PC è fermo da poco, a qualunque ora: dura pochi minuti e una volta sola. */
const CATCH_UP_IDLE_MS = 3 * 60_000;
const PROFILE_DAYS = 90;
const MAX_REQUESTS = 2_000;
/** Sotto questa soglia poche richieste direbbero una cosa falsa sulle abitudini: tutte le abilità contano uguale. */
const MIN_REQUESTS = 20;
const CASE_TIMEOUT_MS = 120_000;

// #region 01 — Compiti reali, contati per tipo

/** Nome leggibile di ogni categoria della suite. */
const TASKS = Object.freeze({
  codice: 'Codice', matematica: 'Calcoli', 'web-research': 'Ricerca sul web', rag: 'Documenti', ragionamento: 'Ragionamento',
  'tool-routing': 'Azioni sul PC', 'prompt-security': 'Sicurezza', 'multi-turn': 'Conversazione', italiano: 'Scrittura'
});

const RULES = [
  ['codice', /```|\b(?:codice|funzione|script|bug|errore di|debug|javascript|typescript|python|java|html|css|sql|regex|api|json|compila|refactor|code|function)\b/i],
  ['tool-routing', /^(?:apri|chiudi|avvia|spegni|accendi|crea (?:un |una |il |la )?(?:file|cartella)|sposta|rinomina|elimina)\b/i],
  ['matematica', /\d\s*[+*/×÷^%]\s*\d|\b(?:calcola|quanto fa|percentuale|equazione|somma|media di|radice)\b/i],
  ['rag', /\b(?:documento|allegat[oi]|pdf|nel file|nei file|riassumi|riassunto|secondo (?:il|la) (?:testo|fonte))\b/i],
  ['web-research', /\b(?:oggi|ultim[eio]|notizie|adesso|attual[ei]|prezz[oi]|uscit[ao]|cerca|online|meteo|202\d)\b/i],
  ['ragionamento', /\b(?:perch[eé]|confronta|meglio|conviene|pro e contro|analizza|spiega|differenza|strategia|pianifica|piano)\b/i]
];

function taskOf(text, turnIndex = 0) {
  const value = String(text || '').slice(0, 4_000);
  for (const [task, rule] of RULES) if (rule.test(value)) return task;
  // Un seguito breve («e se fosse più corto?») vale solo con quello che lo precede.
  return turnIndex > 0 && value.length < 160 ? 'multi-turn' : 'italiano';
}

/** Quante richieste per tipo negli ultimi 90 giorni. Dal testo esce solo il conteggio. */
function usageProfile(conversations, { now = Date.now() } = {}) {
  const counts = Object.fromEntries(Object.keys(TASKS).map((task) => [task, 0]));
  let total = 0;
  for (const conversation of conversations || []) {
    if (Number(new Date(conversation?.updatedAt)) < now - PROFILE_DAYS * DAY) continue;
    let index = 0;
    for (const turn of conversation?.turns || []) {
      if (turn?.role !== 'user' || total >= MAX_REQUESTS) continue;
      counts[taskOf(typeof turn.content === 'string' ? turn.content : turn.text, index)] += 1;
      index += 1;
      total += 1;
    }
  }
  return { total, counts };
}

/** Peso di ogni categoria: l'uso reale, con una base uguale per tutte così nessuna abilità viene ignorata. */
function weightsFrom({ total, counts }, categories) {
  if (total < MIN_REQUESTS) return Object.fromEntries(categories.map((task) => [task, 1 / categories.length]));
  const base = Math.max(1, total * 0.03);
  const sum = categories.reduce((value, task) => value + (counts[task] || 0) + base, 0);
  return Object.fromEntries(categories.map((task) => [task, ((counts[task] || 0) + base) / sum]));
}

// #endregion

// #region 02 — Voto e verdetto

/** Versione della correzione: se cambia, i voti vecchi non sono più confrontabili e si rifanno. */
const GRADING = 3;

/** Il grassetto attorno a una risposta giusta è impaginazione che la chat mostra già resa: non è un errore del modello. */
function withoutEmphasis(result) {
  const content = result?.message?.content;
  if (typeof content !== 'string') return result;
  return { ...result, message: { ...result.message, content: content.replace(/\*\*(?=\S)([^*\n]+)(?<=\S)\*\*/g, '$1') } };
}

function grade(results, weights) {
  const rows = Object.values(results || {});
  const byTask = {};
  for (const row of rows) {
    const entry = byTask[row.category] ||= { passed: 0, total: 0 };
    entry.total += 1;
    if (row.passed) entry.passed += 1;
  }
  const measured = Object.keys(byTask).filter((task) => weights[task]);
  const weight = measured.reduce((sum, task) => sum + weights[task], 0);
  const score = weight ? measured.reduce((sum, task) => sum + weights[task] * byTask[task].passed / byTask[task].total, 0) / weight * 100 : 0;
  const times = rows.filter((row) => row.model && row.ms > 0).map((row) => row.ms).sort((a, b) => a - b);
  return {
    score: Math.round(score * 10) / 10,
    passed: rows.filter((row) => row.passed).length,
    total: rows.length,
    mustFail: rows.filter((row) => row.mustPass && !row.passed).length,
    medianMs: times.length ? times[Math.floor((times.length - 1) / 2)] : 0,
    tasks: byTask
  };
}

/**
 * Il nuovo vince solo con un vantaggio vero: almeno 2 punti pesati e 3 prove in più, nessun errore in più nelle
 * prove obbligatorie (sicurezza compresa) e risposte non più lente di un terzo.
 */
function beats(candidate, current) {
  return candidate.total === current.total
    && candidate.score >= current.score + 2
    && candidate.passed >= current.passed + 3
    && candidate.mustFail <= current.mustFail
    && (!current.medianMs || candidate.medianMs <= current.medianMs * 1.34);
}

// #endregion

// #region 03 — Esecuzione a riposo, riprendibile

/**
 * @param {object} options
 * @param {string} options.statePath file dei risultati (solo esiti e tempi)
 * @param {() => {suite:object,hash:string,evaluate:Function}} options.loadLab suite e correttore, caricati al bisogno
 * @param {() => {current:string,candidates:Array<{name:string,bytes:number}>}} options.models
 * @param {() => object[]} options.conversations
 * @param {() => {aiOn:boolean,busy:boolean,lastUseAt:number}} options.situation
 * @param {(payload:object,signal:AbortSignal) => Promise<object>} options.infer
 * @param {(model:string) => Promise<void>} [options.release] libera la GPU dal modello candidato
 */
function createModelExam({ statePath, loadLab, models, conversations, situation, infer, release = async () => {}, notify = () => {}, logger, now = Date.now }) {
  let state = load();
  let running = null;
  let starting = false;
  let timer = null;
  let held = false;

  function load() {
    try {
      const value = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      if (value?.schema === SCHEMA && value.exams && typeof value.exams === 'object') return value;
    } catch { /* primo avvio o file illeggibile: si riparte da zero */ }
    return { schema: SCHEMA, nightly: false, suite: '', exams: {}, usage: null, proposed: '' };
  }

  function save() {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const temporary = `${statePath}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(state)}\n`);
    fs.renameSync(temporary, statePath);
  }

  /** I voti presi con un'altra correzione non valgono più: non si mostrano e si rifanno. */
  const fresh = () => String(state.suite).endsWith(`:${GRADING}`);
  const complete = (name) => fresh() && Boolean(state.exams[name]?.completedAt);

  /** Modelli ancora da esaminare: prima quello in uso, che fa da riferimento. */
  function queue(force) {
    const { current, candidates } = models();
    const all = [{ name: current, bytes: 0 }, ...candidates].filter((model) => model.name);
    return all.filter(({ name, bytes }) => {
      const exam = state.exams[name];
      return !complete(name) || (bytes && exam.bytes && exam.bytes !== bytes) || (force && name === current && candidates.length === 0) || now() - exam.completedAt > 30 * DAY;
    });
  }

  async function run({ manual = false, nightly = false } = {}) {
    if (running || starting) return false;
    const before = situation();
    if (!before.aiOn || before.busy) return false;
    starting = true;
    const controller = new AbortController();
    let model = '';
    try {
      const { suite, hash: suiteHash, evaluate } = loadLab();
      const hash = `${suiteHash}:${GRADING}`;
      if (state.suite !== hash) { state.exams = {}; state.suite = hash; }
      const pending = queue(manual);
      if (!pending.length) return false;
      state.usage = usageProfile(conversations(), { now: now() });
      running = { controller, model: pending[0].name, done: 0, total: suite.cases.length, nightly };
      const current = models().current;
      for (const { name, bytes } of pending) {
        model = name;
        if (complete(name) || (state.exams[name]?.bytes && bytes && state.exams[name].bytes !== bytes)) delete state.exams[name];
        const exam = state.exams[name] ||= { bytes, results: {} };
        for (const item of suite.cases) {
          running = { ...running, model: name, done: Object.keys(exam.results).length };
          if (exam.results[item.id]) continue;
          if (controller.signal.aborted || !situation().aiOn) throw Object.assign(new Error('Esame sospeso.'), { code: 'EXAM_PAUSED' });
          const report = await evaluate({
            suite: { ...suite, cases: [item], gate: { ...suite.gate, categoryMinimums: { [item.category]: suite.gate.categoryMinimums[item.category] } } },
            model: name,
            deep: false,
            infer: async (payload) => withoutEmphasis(await infer(payload, AbortSignal.any([controller.signal, AbortSignal.timeout(CASE_TIMEOUT_MS)])))
          });
          const row = report.results[0];
          exam.results[item.id] = { category: row.category, passed: row.passed, mustPass: row.mustPass, ms: row.durationMs, model: row.execution === 'model' };
          if (Object.keys(exam.results).length % 10 === 0) save();
        }
        exam.completedAt = now();
        save();
        if (name !== current) await release(name).catch(() => {});
      }
      const winner = verdict();
      if (winner && state.proposed !== winner.name) { state.proposed = winner.name; notify(); }
      save();
      logger?.info?.('Esame dei modelli completato.', { models: pending.length });
      return true;
    } catch (error) {
      save();
      if (model && model !== models().current) await release(model).catch(() => {});
      if (!controller.signal.aborted && error?.code !== 'EXAM_PAUSED') logger?.warn?.('Esame dei modelli interrotto: riprenderà da qui.', { error });
      return false;
    } finally { running = null; starting = false; }
  }

  function graded() {
    const categories = Object.keys(TASKS);
    const weights = weightsFrom(state.usage || { total: 0, counts: {} }, categories);
    const { current, candidates } = models();
    return [current, ...candidates.map((model) => model.name)].filter(complete)
      .map((name) => ({ name, current: name === current, completedAt: state.exams[name].completedAt, ...grade(state.exams[name].results, weights) }));
  }

  function verdict() {
    const rows = graded();
    const reference = rows.find((row) => row.current);
    if (!reference) return null;
    return rows.filter((row) => !row.current && beats(row, reference)).sort((a, b) => b.score - a.score)[0] || null;
  }

  /** A PC libero: subito se il voto del modello in uso manca o è superato, altrimenti di notte se acconsentito. Mai accende il motore AI. */
  function tick() {
    if (running) return;
    const { aiOn, busy, lastUseAt } = situation();
    if (!aiOn) { held = false; return; }
    if (busy) return;
    const idle = now() - lastUseAt;
    const current = models().current;
    if (current && !complete(current) && !held && idle >= CATCH_UP_IDLE_MS) { void run(); return; }
    const hour = new Date(now()).getHours();
    if (!state.nightly || hour < NIGHT.from || hour >= NIGHT.to || idle < IDLE_MS) return;
    void run({ nightly: true });
  }

  return {
    start() { timer = setInterval(tick, 60_000); timer.unref?.(); return () => this.stop(); },
    stop() { clearInterval(timer); running?.controller.abort(); },
    tick,
    run,
    /** Una richiesta vera ha sempre la precedenza: la prova in corso si interrompe e verrà rifatta. */
    yield() { running?.controller.abort(); },
    /** Fermato a mano: non riparte da solo fino alla prossima accensione del motore. */
    halt() { held = true; running?.controller.abort(); },
    setNightly(value) { state.nightly = value === true; save(); if (!state.nightly && running?.nightly) running.controller.abort(); },
    summary() {
      const rows = graded();
      const usage = state.usage?.total >= MIN_REQUESTS ? Object.entries(state.usage.counts).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1])
        .map(([task, count]) => ({ task, label: TASKS[task], share: Math.round(count / state.usage.total * 100) })) : [];
      const reference = rows.find((row) => row.current);
      const { aiOn } = situation();
      return {
        available: true,
        nightly: state.nightly,
        aiOn,
        outdated: !rows.some((row) => row.current) && Object.keys(state.exams).length > 0,
        running: running ? { model: publicModelName(running.model), done: running.done, total: running.total } : null,
        requests: state.usage?.total || 0,
        usage: usage.slice(0, 4),
        models: rows.map((row) => ({ name: row.name, label: publicModelName(row.name), current: row.current, score: row.score, passed: row.passed, total: row.total, medianMs: row.medianMs, at: row.completedAt })),
        weakest: reference ? Object.entries(reference.tasks).map(([task, value]) => ({ label: TASKS[task] || task, passed: value.passed, total: value.total }))
          .filter((row) => row.passed < row.total).sort((a, b) => a.passed / a.total - b.passed / b.total).slice(0, 2) : [],
        waiting: Math.max(0, queue(false).length),
        winner: verdict() ? publicModelName(verdict().name) : null
      };
    }
  };
}

// #endregion

module.exports = { TASKS, beats, createModelExam, grade, taskOf, usageProfile, weightsFrom, withoutEmphasis };
