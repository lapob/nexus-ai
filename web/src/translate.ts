/**
 * @module web/translate
 * @description Traduce i testi di un documento a gruppi, in ordine di lettura: ogni gruppo vede la fine del precedente,
 * i testi ripetuti si traducono una volta sola e un gruppo non riuscito si divide finché non si trova il brano difficile.
 */
import { untag, type Segment } from './document-text.ts';

// #region Gruppi

export interface TranslationRequest { texts: string[]; target: string; context?: string }
/** `wait`: riprovare fra poco. `incomplete`: il gruppo va diviso. Ogni altro errore ferma il lavoro. */
export type TranslateCall = (request: TranslationRequest, signal: AbortSignal) => Promise<string[]>;
export const failure = (message: string, kind?: 'wait' | 'incomplete') => Object.assign(new Error(message), { kind });

const GROUP_CHARS = 2_400;
const GROUP_TEXTS = 24;
const LONGEST = 3_600;
const MAX_WAITS = 40;

interface Job { text: string; owner: Unit; at: number }
interface Unit { segments: Segment[]; parts: string[] }

/** Parole da tradurre: numeri, simboli, indirizzi ed email restano come sono. */
export const needsTranslation = (text: string) => /\p{L}/u.test(untag(text)) && !/^(?:https?:\/\/|www\.)\S+$|^[\w.+-]+@[\w.-]+$/i.test(untag(text).trim());

/** Ciò che nessuna lingua cambia: indirizzi, email, sigle con cifre e nomi come «NexusNXS». */
const FIXED = /https?:\/\/[^\s<>"»)]+|[\w.+-]+@[\w-]+\.[\w.-]+\w|\b(?=[\p{L}\d_-]*\p{L})(?=[\p{L}\d_-]*\d)[\p{L}\d]+(?:[-_][\p{L}\d]+)*\b|\b\p{Lu}?\p{Ll}+\p{Lu}[\p{L}\d]*\b/gu;
export const keepsNames = (text: string, answer: string) => { const kept = untag(answer); return (untag(text).match(FIXED) ?? []).every((name) => kept.includes(name)); };

const TERM = 48;
/** Termini già tradotti che tornano in questi testi, poi la fine di ciò che precede: così ogni parola resta la stessa in tutto il documento. */
function contextFor(texts: string[], terms: Map<string, string>, tail: string): string {
  const here = texts.join('\n').toLowerCase();
  const found = [...terms].filter(([term]) => here.includes(term.toLowerCase())).sort((a, b) => b[0].length - a[0].length).slice(0, 10).map(([term, value]) => `${term} → ${value}`).join('\n').slice(0, 500);
  return [found, tail].filter(Boolean).join('\n');
}

/** Un capoverso lunghissimo si divide fra una frase e l'altra. */
export function splitLong(text: string, limit = LONGEST): string[] {
  if (text.length <= limit) return [text];
  const parts = [''];
  for (const sentence of untag(text).match(/[^.!?。！？\n]+[.!?。！？\n]*\s*|[.!?。！？\n]+\s*/g) ?? [text]) {
    for (let from = 0; from < sentence.length; from += limit) {
      const piece = sentence.slice(from, from + limit);
      if (parts[parts.length - 1].length + piece.length > limit) parts.push(piece); else parts[parts.length - 1] += piece;
    }
  }
  return parts.filter((part) => part.trim());
}

// #endregion
// #region Lavoro

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

/** Traduce e rimette al loro posto i testi. Restituisce quanti sono rimasti nella lingua di partenza. */
export async function translateSegments(segments: Segment[], target: string, call: TranslateCall, { signal, onProgress = () => {}, waitMs = 6_000 }: { signal: AbortSignal; onProgress?: (done: number) => void; waitMs?: number }): Promise<{ left: number }> {
  const units = new Map<string, Unit>();
  for (const segment of segments) {
    if (!needsTranslation(segment.text)) continue;
    const known = units.get(segment.text);
    if (known) known.segments.push(segment); else units.set(segment.text, { segments: [segment], parts: [] });
  }
  const jobs: Job[] = [...units].flatMap(([text, owner]) => splitLong(text).map((part, at) => ({ text: part, owner, at })));
  const total = jobs.reduce((sum, job) => sum + job.text.length, 0) || 1;
  let done = 0;
  let left = 0;
  let tail = '';
  const terms = new Map<string, string>();
  const attempt = async (group: Job[]): Promise<void> => {
    let answers: string[] = [];
    const context = contextFor(group.map((job) => job.text), terms, tail);
    for (let waits = 0; ; waits += 1) {
      signal.throwIfAborted();
      try { answers = await call({ texts: group.map((job) => job.text), target, ...(context ? { context } : {}) }, signal); break; }
      catch (error) {
        signal.throwIfAborted();
        const kind = (error as { kind?: string }).kind;
        if (kind === 'incomplete') break;
        if (kind !== 'wait' || waits >= MAX_WAITS) throw error;
        await pause(waitMs, signal);
      }
    }
    const missing = group.filter((job, index) => {
      const answer = answers[index]?.trim();
      if (!answer) return true;
      // Un nome o un codice cambiato: quel brano si ritraduce da solo, una volta.
      if (group.length > 1 && !keepsNames(job.text, answer)) return true;
      const [term, value] = [untag(job.text).trim(), untag(answer).trim()];
      if (term.length <= TERM && value.length <= TERM * 2 && term !== value) terms.set(term, value);
      job.owner.parts[job.at] = answer;
      return false;
    });
    done += group.filter((job) => !missing.includes(job)).reduce((sum, job) => sum + job.text.length, 0);
    onProgress(done / total);
    if (missing.length && group.length > 1) {
      // Nessuna risposta: si divide a metà. Solo qualcuno: ognuno per conto suo.
      if (missing.length < group.length) { for (const job of missing) await attempt([job]); return; }
      const half = Math.ceil(missing.length / 2);
      await attempt(missing.slice(0, half));
      if (missing.length > half) await attempt(missing.slice(half));
    } else if (missing.length) { missing[0].owner.parts[missing[0].at] = untag(missing[0].text); left += 1; done += missing[0].text.length; onProgress(done / total); }
  };
  for (let from = 0; from < jobs.length;) {
    let to = from;
    let size = 0;
    while (to < jobs.length && to - from < GROUP_TEXTS && (to === from || size + jobs[to].text.length <= GROUP_CHARS)) { size += jobs[to].text.length; to += 1; }
    const group = jobs.slice(from, to);
    await attempt(group);
    tail = untag(group.map((job) => job.text).join('\n')).slice(-450);
    from = to;
  }
  for (const unit of units.values()) { const text = unit.parts.map((part, index) => (index && !/^\s/.test(part) ? ` ${part}` : part)).join(''); for (const segment of unit.segments) segment.put(text); }
  return { left };
}

// #endregion