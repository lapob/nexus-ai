/**
 * @module application/writing-constraints
 * @description Vincoli di scrittura che si possono controllare con una regola (numero di parole o frasi, lettere e parole
 * vietate o obbligatorie, iniziali, acrostici, JSON puro). Un modello non sa contare le proprie parole mentre scrive: qui
 * si misura il testo finito e, se serve, si riprova dicendo esattamente che cosa non torna.
 */

const COUNTS = { un: 1, una: 1, uno: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUMBER = `(\\d{1,3}|${Object.keys(COUNTS).join('|')})`;
const QUOTED = '[«"“\'‘]([^»"”\'’\\n]{1,40})[»"”\'’]';
const JSON_ONLY = /\b(?:solo|soltanto|esclusivamente|only|just)\s+(?:con\s+|with\s+)?(?:(?:un|an?|il|the)\s+)?(?:(?:oggetto|array|object)\s+)?json\b|\bjson\s+valido\b/iu;
const ATTEMPTS = 5;

const countOf = (token) => COUNTS[token.toLocaleLowerCase('it')] ?? Number(token);
const words = (text) => text.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || [];
const sentences = (text) => text.trim().split(/(?<=[.!?…])["»”]?\s+(?=\S)/u).filter((part) => /[\p{L}\p{N}]/u.test(part));
const lines = (text) => text.split('\n').map((line) => line.replace(/^[\s>*_#•-]+/u, '').trim()).filter(Boolean);
const bare = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('it');
const initial = (text) => bare(text.match(/[\p{L}\p{N}]/u)?.[0] || '');

// #region Regole

/** Ogni regola: `ask` la ripete al modello, `check` restituisce il difetto misurato oppure ''. */
function writingConstraints(question = '') {
  const text = String(question || '');
  // Un documento incollato contiene frasi che non sono istruzioni.
  if (text.length > 1_500 || /```/u.test(text)) return [];
  const rules = [];
  const add = (ask, check) => rules.push({ ask, check });

  const wordCount = text.match(new RegExp(`\\b(esattamente|massimo|non più di|almeno|minimo|exactly|at most|no more than|at least)\\s+${NUMBER}\\s+(?:parole?|words?)(?![\\p{L}])`, 'iu'));
  if (wordCount) {
    const mode = /^(?:esattamente|exactly)$/iu.test(wordCount[1]) ? 'exact' : /^(?:almeno|minimo|at least)$/iu.test(wordCount[1]) ? 'min' : 'max';
    const wanted = countOf(wordCount[2]);
    add(`${mode === 'exact' ? 'esattamente' : mode === 'min' ? 'almeno' : 'al massimo'} ${wanted} parole`, (output) => {
      const found = words(output).length;
      return (mode === 'exact' ? found === wanted : mode === 'min' ? found >= wanted : found <= wanted) ? '' : `le parole sono ${found}`;
    });
  }

  const sentenceCount = text.match(new RegExp(`\\b(?:(esattamente|exactly|in|scrivi|scrivimi|write)\\s+)${NUMBER}\\s+(?:sol[aei]\\s+)?(?:frasi|frase|sentences?)(?![\\p{L}])`, 'iu'));
  if (sentenceCount && !wordCount) {
    const wanted = countOf(sentenceCount[2]);
    add(`esattamente ${wanted} ${wanted === 1 ? 'frase' : 'frasi'}`, (output) => { const found = sentences(output).length; return found === wanted ? '' : `le frasi sono ${found}`; });
  }

  const letter = text.match(/\b(?:senza|non)\s+(?:mai\s+)?(?:usare|utilizzare|contenere)\s+(?:mai\s+)?la\s+lettera\s+[«"“'‘]?(\p{L})(?![\p{L}])/iu);
  if (letter) {
    const banned = bare(letter[1]);
    add(`nessuna parola con la lettera «${banned}»`, (output) => {
      const found = words(output).filter((word) => bare(word).includes(banned));
      return found.length ? `contengono «${banned}»: ${[...new Set(found)].slice(0, 8).join(', ')}` : '';
    });
  }

  for (const [, term] of text.matchAll(new RegExp(`\\b(?:senza|non)\\s+(?:mai\\s+)?(?:usare|utilizzare|scrivere|nominare|citare)\\s+(?:mai\\s+)?(?:la\\s+parola|il\\s+termine)\\s+${QUOTED}`, 'giu'))) {
    add(`senza la parola «${term}»`, (output) => (words(output).some((word) => bare(word) === bare(term)) || bare(output).includes(` ${bare(term)} `) ? `compare «${term}»` : ''));
  }
  for (const [, term] of text.matchAll(new RegExp(`\\b(?:con|includi|inserisci|usa|usando|contenga|contenere)\\s+(?:la\\s+parola|il\\s+termine)\\s+${QUOTED}`, 'giu'))) {
    if (!rules.some((rule) => rule.ask === `senza la parola «${term}»`)) add(`con la parola «${term}»`, (output) => (bare(output).includes(bare(term)) ? '' : `manca «${term}»`));
  }

  const start = text.match(/\b(?:ogni|ciascuna|tutte\s+le)\s+(fras[ei]|rig(?:a|he)|vers[oi]|parol[ae])\s+(?:deve\s+|devono\s+|che\s+)?(?:iniziare|inizi|inizia|iniziano|cominciare|cominci|comincia)\s+(?:con|per)\s+(?:la\s+lettera\s+)?[«"“'‘]?(\p{L})(?![\p{L}])/iu);
  if (start) {
    const wanted = bare(start[2]);
    const [unit, split] = /^fras/iu.test(start[1]) ? ['frase', sentences] : /^parol/iu.test(start[1]) ? ['parola', words] : ['riga', lines];
    add(`ogni ${unit} comincia con «${wanted.toUpperCase()}»`, (output) => {
      const wrong = split(output).filter((part) => initial(part) !== wanted);
      return wrong.length ? `non cominciano con «${wanted.toUpperCase()}»: ${wrong.slice(0, 3).map((part) => `«${part.slice(0, 40)}»`).join(', ')}` : '';
    });
  }

  const acrostic = text.match(/\bacrostico\s+(?:(?:della|con\s+la|sulla|per\s+la)\s+parola|(?:di|con|su|per))\s+[«"“'‘]?(\p{L}{2,16})/iu);
  if (acrostic) {
    const wanted = bare(acrostic[1]);
    add(`una riga per ogni lettera di ${wanted.toUpperCase()}, nell’ordine, ciascuna iniziata da quella lettera`, (output) => {
      const found = lines(output).map(initial).join('');
      return found === wanted ? '' : `le iniziali delle righe formano «${found.toUpperCase()}»`;
    });
  }

  if (JSON_ONLY.test(text)) add('soltanto JSON valido, senza blocchi di codice né altro testo', (output) => { try { JSON.parse(output); return ''; } catch { return 'non è JSON puro'; } });
  return rules;
}

/** Difetti misurati nel testo, uno per vincolo non rispettato. */
const brokenConstraints = (rules, output) => rules.map((rule) => rule.check(String(output || '').trim())).filter(Boolean);

/** Ciò che si aggiusta senza richiamare il modello: il JSON chiuso in un blocco di codice. */
function tidyStrictOutput(question, output) {
  const text = String(output || '').trim();
  if (!JSON_ONLY.test(String(question || ''))) return text;
  const inner = text.match(/^```(?:json)?\s*\n([\s\S]*?)\n?\s*```$/iu)?.[1]?.trim();
  if (!inner) return text;
  try { JSON.parse(inner); return inner; } catch { return text; }
}

// #endregion
// #region Nuovi tentativi

/**
 * Riporta il testo dentro i vincoli: ogni tentativo riceve le regole e il difetto appena misurato. Restituisce il primo
 * testo che le rispetta tutte, altrimenti '' (e resta la risposta originale).
 * @param {{question:string, answer:string, messages:Array<object>, generate:(messages:Array<object>, options:{temperature:number,attempt:number}) => Promise<string>}} options
 */
async function satisfyConstraints({ question, answer, messages, generate }) {
  const rules = writingConstraints(question);
  let last = tidyStrictOutput(question, answer);
  if (!rules.length || !brokenConstraints(rules, last).length) return last;
  const asked = rules.map((rule) => `- ${rule.ask}`).join('\n');
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const broken = brokenConstraints(rules, last);
    // Da capo una volta su due: insistere sullo stesso testo lo fa girare intorno allo stesso errore.
    const retry = attempt % 2 && last ? [{ role: 'assistant', content: last }] : [];
    const text = await generate([...messages, ...retry, {
      role: 'user',
      content: `${retry.length ? `Non va ancora bene: ${broken.join('; ')}.` : 'Attenzione ai vincoli.'} Riscrivi il testo rispettando tutte queste regole insieme:\n${asked}\nFrasi naturali e corrette in italiano o nella lingua della richiesta. Restituisci soltanto il testo finale.`
    }], { temperature: 0.4 + attempt * 0.12, attempt });
    last = tidyStrictOutput(question, text) || last;
    if (!brokenConstraints(rules, last).length) return last;
  }
  return '';
}

// #endregion

module.exports = { writingConstraints, brokenConstraints, tidyStrictOutput, satisfyConstraints };
