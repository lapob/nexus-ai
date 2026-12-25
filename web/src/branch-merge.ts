/**
 * @module web/branch-merge
 * @description Unire due rami: le parti di una risposta, quelle scelte e la richiesta che le fonde. Solo calcolo.
 */
import type { Conversation, Message } from './store.ts';

type Source = NonNullable<Message['sources']>[number];

const LIST = /^\s*(?:[-*+]|\d+[.)])\s/;
const HEADING = /^#{1,6}\s|^\*\*[^*]+\*\*:?$/;

/** Parti intere di una risposta: capoversi, elenchi, tabelle, blocchi di codice. Un titolo resta con ciò che introduce. */
export function answerParts(text: string): string[] {
  const chunks: string[] = [];
  let lines: string[] = [];
  let fence = '';
  const flush = () => { if (lines.some((line) => line.trim())) chunks.push(lines.join('\n').replace(/^\n+|\s+$/g, '')); lines = []; };
  for (const line of text.split(/\r?\n/)) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? '';
    if (fence) { lines.push(line); if (mark.startsWith(fence) && !line.trim().slice(mark.length)) { fence = ''; } continue; }
    if (mark) { fence = mark; lines.push(line); continue; }
    if (!line.trim()) { flush(); continue; }
    lines.push(line);
  }
  flush();
  const parts: string[] = [];
  let title = '';
  for (const chunk of chunks) {
    const last = parts.at(-1);
    // Voci separate da righe vuote, e i loro rientri, sono un elenco solo.
    if (!title && last && /^\s*(?:[-*+]|\d+[.)])\s|^\s{2,}\S/.test(last.split('\n\n').at(-1)!) && (LIST.test(chunk) || /^\s{2,}\S/.test(chunk))) { parts[parts.length - 1] = `${last}\n\n${chunk}`; continue; }
    if (HEADING.test(chunk) && !chunk.includes('\n')) { title = title ? `${title}\n\n${chunk}` : chunk; continue; }
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(chunk)) continue;
    parts.push(title ? `${title}\n\n${chunk}` : chunk);
    title = '';
  }
  if (title) parts.push(title);
  return parts;
}

/** Una parte scelta: ramo, posizione della risposta, testo. L'ordine è quello dei tocchi. */
export interface Pick { branch: Conversation; at: number; text: string }
/** Ciò che serve per far nascere il ramo unito. `text` è la risposta se l'AI non può fonderla. */
export interface Seam { id: string; keep: number; prompt: string; text: string; sources: Source[] }

export function mergePicks(picks: Pick[]): Seam {
  const [{ branch, at }] = picks;
  const sources: Source[] = [];
  // I due rami numerano le fonti ognuno per conto suo: qui diventano un elenco solo.
  const parts = picks.map((pick) => {
    const own = pick.branch.messages[pick.at].sources ?? [];
    return pick.text.replace(/\[(\d{1,2})\](?!\()/g, (mark, number) => {
      const source = own[Number(number) - 1];
      if (!source) return mark;
      let index = sources.findIndex((item) => item.url === source.url);
      if (index < 0) index = sources.push(source) - 1;
      return `[${index + 1}]`;
    });
  });
  const question = branch.messages[at - 1]?.role === 'user' ? branch.messages[at - 1].content : '';
  return { id: branch.id, keep: at, sources, text: parts.join('\n\n'), prompt: [
    'Unisci in una risposta sola le parti qui sotto, scelte da due risposte alla stessa domanda.',
    'Tieni tutte le informazioni nell’ordine dato, togli le ripetizioni e lega bene i passaggi. Se due parti si contraddicono, dillo in una riga. Non aggiungere fatti nuovi. Lascia identici codice, numeri e citazioni come [1]. Scrivi solo la risposta, nella lingua delle parti, senza presentarla.',
    ...(question ? [`Domanda: ${question.slice(0, 2_000)}`] : []),
    ...parts.map((part, index) => `<parte ${index + 1}>\n${part}\n</parte ${index + 1}>`)
  ].join('\n\n') };
}
