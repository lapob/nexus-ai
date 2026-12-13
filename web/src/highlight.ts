/**
 * @module web/highlight
 * @description Evidenziazione leggera per il diff della revisione: parole chiave, stringhe, numeri, commenti e
 * chiamate per JS/TS, JSON, CSS, Python, PowerShell e shell. Lavora riga per riga (come arrivano nel diff) portando
 * avanti solo lo stato dei commenti a blocco. Nessuna dipendenza e nessun HTML: restituisce segmenti da rendere.
 */

export type Token = 'k' | 's' | 'n' | 'c' | 'f' | 't' | null;
export type Segment = [Token, string];
export type Lang = 'js' | 'json' | 'css' | 'py' | 'ps' | 'sh' | 'plain';
export interface LineState { block: boolean }

const KEYWORDS: Record<Exclude<Lang, 'plain' | 'json' | 'css'>, Set<string>> = {
  js: new Set('as async await break case catch class const continue debugger default delete do else enum export extends false finally for from function get if implements import in instanceof interface let new null of private protected public readonly return set static super switch this throw true try type typeof undefined var void while with yield'.split(' ')),
  py: new Set('and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return self True try while with yield'.split(' ')),
  ps: new Set('begin break catch class continue do else elseif end exit filter finally for foreach function if in param process return switch throw trap try until while'.split(' ')),
  sh: new Set('case do done elif else esac export fi for function if in local return then until while'.split(' '))
};

const EXTENSIONS: Record<string, Lang> = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', mts: 'js', cts: 'js', tsx: 'js',
  json: 'json', css: 'css', scss: 'css', py: 'py', ps1: 'ps', psm1: 'ps', sh: 'sh', bash: 'sh'
};

export function langOf(path: string): Lang {
  return EXTENSIONS[path.split('.').pop()?.toLowerCase() || ''] ?? 'plain';
}

const WORD = /[A-Za-z_$][\w$]*/y;
const NUMBER = /(?:0[xXbBoO][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)n?/y;

/** Segmenti di una riga; `state.block` indica un commento a blocco aperto dalla riga precedente. */
export function highlightLine(text: string, lang: Lang, state: LineState = { block: false }): { segments: Segment[]; state: LineState } {
  if (lang === 'plain' || text.length > 2_000) return { segments: [[null, text]], state };
  const segments: Segment[] = [];
  const push = (token: Token, value: string) => {
    if (!value) return;
    const last = segments[segments.length - 1];
    if (last && last[0] === token) last[1] += value; else segments.push([token, value]);
  };
  const blockComments = lang === 'js' || lang === 'css';
  const lineComment = lang === 'js' ? '//' : lang === 'py' || lang === 'ps' || lang === 'sh' ? '#' : '';
  let block = state.block;
  let index = 0;
  while (index < text.length) {
    if (block) {
      const end = text.indexOf('*/', index);
      if (end < 0) { push('c', text.slice(index)); return { segments, state: { block: true } }; }
      push('c', text.slice(index, end + 2)); index = end + 2; block = false; continue;
    }
    const char = text[index];
    if (blockComments && text.startsWith('/*', index)) {
      const end = text.indexOf('*/', index + 2);
      if (end < 0) { push('c', text.slice(index)); return { segments, state: { block: true } }; }
      push('c', text.slice(index, end + 2)); index = end + 2; continue;
    }
    if (lineComment && text.startsWith(lineComment, index)) { push('c', text.slice(index)); break; }
    if (char === '"' || char === '\'' || char === '`') {
      let end = index + 1;
      while (end < text.length && text[end] !== char) end += text[end] === '\\' ? 2 : 1;
      const value = text.slice(index, Math.min(end + 1, text.length));
      // In JSON le chiavi sono stringhe seguite da «:»: restano del colore del testo, i valori diventano stringhe.
      const isKey = lang === 'json' && /^\s*:/.test(text.slice(end + 1));
      push(isKey ? 't' : 's', value); index += value.length; continue;
    }
    NUMBER.lastIndex = index;
    if (/\d/.test(char) && !/[\w$]/.test(text[index - 1] || '')) {
      const match = NUMBER.exec(text);
      if (match) { push('n', match[0]); index += match[0].length; continue; }
    }
    if (lang === 'ps' && char === '$') {
      const variable = text.slice(index).match(/^\$[\w:]+/)?.[0];
      if (variable) { push('t', variable); index += variable.length; continue; }
    }
    WORD.lastIndex = index;
    const word = /[A-Za-z_$]/.test(char) ? WORD.exec(text)?.[0] : undefined;
    if (word) {
      const keywords = lang === 'js' || lang === 'py' || lang === 'ps' || lang === 'sh' ? KEYWORDS[lang] : null;
      const next = text.slice(index + word.length).match(/^\s*\(/);
      const token: Token = lang === 'json' ? (word === 'true' || word === 'false' || word === 'null' ? 'k' : null)
        : keywords?.has(lang === 'ps' ? word.toLowerCase() : word) ? 'k'
          : next ? 'f'
            : /^[A-Z][a-z]/.test(word) && lang !== 'css' ? 't' : null;
      push(token, word); index += word.length; continue;
    }
    push(null, char); index += 1;
  }
  return { segments, state: { block } };
}
