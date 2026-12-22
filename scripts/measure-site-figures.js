/**
 * @module scripts/measure-site-figures
 * @description Misure pubbliche del sito, prese davvero su questo PC a motore AI acceso: velocità della chat su domande
 * sintetiche e voti dell'esame locale. Scrive solo numeri aggregati: nessun testo, indirizzo o dato di chi lo usa.
 * Uso: node scripts/measure-site-figures.js --out <file.json> [--port 17640]
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TASKS } = require('../src/ai/model-exam');
const { loadOptions } = require('../src/ai/providers/ollama-provider');
const { suite } = require('./run-ai-eval-lab').loadSuite(path.join(__dirname, '..', 'config', 'evals', 'nexusnxs-core-v1.json'));

const argument = (name, fallback) => { const index = process.argv.indexOf(`--${name}`); return index > 0 ? process.argv[index + 1] : fallback; };
const PROMPTS = ['Spiega in modo semplice come nasce una stella.', 'Scrivi una funzione JavaScript che ordina date italiane e spiegala.', 'Organizza un fine settimana a Torino con la pioggia.',
  'Quali sono i pro e i contro di lavorare da casa?', 'Racconta la storia del caffè in Italia.', 'Come si prepara un colloquio di lavoro?', 'Spiega la differenza tra RAM e disco.', 'Dammi un piano di allenamento per principianti.'];
const median = (values) => { const sorted = [...values].sort((a, b) => a - b); const half = sorted.length >> 1; return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2; };

async function askOnce(port, model, content, load) {
  const started = performance.now();
  const response = await fetch(`http://127.0.0.1:${port}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }], stream: true, think: false, options: { num_predict: 300, ...load } }) });
  if (!response.ok) throw new Error(`Motore AI: HTTP ${response.status}`);
  let first = null, buffer = '', last = null, text = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n'); buffer = lines.pop();
    for (const line of lines.filter(Boolean)) { last = JSON.parse(line); text += last.message?.content ?? ''; if (first === null && last.message?.content) first = performance.now() - started; }
  }
  const seconds = last.eval_duration / 1e9;
  return { firstMs: first, tokens: last.eval_count / seconds, words: text.split(/\s+/).filter(Boolean).length / seconds };
}

async function main() {
  const out = argument('out');
  if (!out) throw new Error('Manca --out <file.json>.');
  const data = path.resolve(process.env.NEXUS_DATA_DIR || path.join(__dirname, '..', '..', '.nexus-data'));
  const exams = JSON.parse(fs.readFileSync(path.join(data, 'model-exam.json'), 'utf8')).exams;
  const [model, exam] = Object.entries(exams).filter(([, item]) => item.completedAt).sort((a, b) => b[1].completedAt - a[1].completedAt)[0] || [];
  if (!model) throw new Error('Nessun esame completo: avvialo da Control.');
  const port = argument('port', '17640');
  // Stesse opzioni con cui lo tiene l'app: diverse, il motore lo ricaricherebbe e si misurerebbe un'altra cosa.
  const loaded = (await (await fetch(`http://127.0.0.1:${port}/api/ps`)).json()).models?.find((item) => item.model === model);
  if (!loaded) throw new Error('Modello non caricato: accendi il motore AI da Control.');
  const load = loadOptions({ numCtx: loaded.context_length });
  await askOnce(port, model, 'Ciao', load); // riscaldamento: il caricamento del modello non è velocità di risposta
  const runs = [];
  for (const prompt of PROMPTS) runs.push(await askOnce(port, model, prompt, load));
  const skills = Object.entries(TASKS).map(([task, label]) => {
    const cases = suite.cases.filter((item) => item.category === task && exam.results[item.id]);
    return { label, passed: cases.filter((item) => exam.results[item.id].passed).length, total: cases.length };
  }).filter((item) => item.total);
  const figures = { measuredAt: new Date().toISOString().slice(0, 10), model, processor: os.cpus()[0].model.replace(/\s+\d+-Core Processor/, '').trim(), graphics: 'AMD Radeon RX 9070 XT, 16 GB',
    speed: { runs: runs.length, wordsPerSecond: Math.round(median(runs.map((run) => run.words))), tokensPerSecond: Math.round(median(runs.map((run) => run.tokens))), firstWordMs: Math.round(median(runs.map((run) => run.firstMs))), slowestFirstWordMs: Math.round(Math.max(...runs.map((run) => run.firstMs))) },
    exam: { date: new Date(exam.completedAt).toISOString().slice(0, 10), passed: skills.reduce((sum, item) => sum + item.passed, 0), total: skills.reduce((sum, item) => sum + item.total, 0), skills } };
  fs.writeFileSync(out, `${JSON.stringify(figures, null, 2)}\n`);
  console.log(JSON.stringify(figures, null, 1));
}

main().catch((error) => { console.error(error.message); process.exit(1); });