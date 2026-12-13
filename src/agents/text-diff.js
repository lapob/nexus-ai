'use strict';

/**
 * @module agents/text-diff
 * @description Diff a righe per la revisione delle azioni dell'agente: blocchi (hunk) con contesto e numeri di riga,
 * come una revisione del codice. Taglia prima le parti uguali in testa e in coda, poi confronta il resto con la
 * sottosequenza comune più lunga; oltre una soglia di dimensione il centro diventa una sostituzione intera, così la
 * revisione resta istantanea anche su file grandi. Nessuna dipendenza, nessun accesso al disco.
 */

// #region 01 — Confronto delle righe

const LCS_CELL_LIMIT = 2_000_000;
const LINE_TEXT_LIMIT = 400;

function splitLines(text) {
  const value = String(text ?? '');
  if (!value) return [];
  const lines = value.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Operazioni elementari: ' ' uguale, '-' solo nel vecchio, '+' solo nel nuovo. */
function operations(oldLines, newLines) {
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start += 1;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) { oldEnd -= 1; newEnd -= 1; }
  const ops = [];
  for (let index = 0; index < start; index += 1) ops.push([' ', index, index]);
  const a = oldLines.slice(start, oldEnd);
  const b = newLines.slice(start, newEnd);
  if (a.length * b.length > LCS_CELL_LIMIT) {
    a.forEach((_, index) => ops.push(['-', start + index, -1]));
    b.forEach((_, index) => ops.push(['+', -1, start + index]));
  } else if (a.length || b.length) {
    const width = b.length + 1;
    const table = new Uint32Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i -= 1) {
      for (let j = b.length - 1; j >= 0; j -= 1) {
        table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { ops.push([' ', start + i, start + j]); i += 1; j += 1; }
      // A parità prima la riga tolta, poi quella nuova: l'ordine abituale di una revisione.
      else if (i < a.length && (j >= b.length || table[(i + 1) * width + j] >= table[i * width + j + 1])) { ops.push(['-', start + i, -1]); i += 1; }
      else { ops.push(['+', -1, start + j]); j += 1; }
    }
  }
  const shift = newEnd - oldEnd;
  for (let index = oldEnd; index < oldLines.length; index += 1) ops.push([' ', index, index + shift]);
  return ops;
}

// #endregion
// #region 02 — Blocchi per la revisione

/**
 * Diff tra due testi. `maxLines` limita le righe mostrate (le statistiche restano esatte e `truncated` lo segnala).
 * @returns {{ added: number, removed: number, truncated: boolean, hunks: Array<{ oldStart: number, newStart: number, lines: Array<{ kind: ' '|'+'|'-', text: string, old: number|null, new: number|null }> }> }}
 */
/**
 * Raggruppa le operazioni in blocchi: ogni cambio con `context` righe uguali attorno; cambi vicini (contesto che si
 * toccherebbe) restano nello stesso blocco. Unica fonte di verità per la revisione e per l'applicazione parziale.
 */
function groupHunks(ops, context) {
  const changed = ops.map((op, index) => (op[0] === ' ' ? -1 : index)).filter((index) => index >= 0);
  const groups = [];
  let cursor = 0;
  while (cursor < changed.length) {
    const from = Math.max(0, changed[cursor] - context);
    let to = Math.min(ops.length - 1, changed[cursor] + context);
    let next = cursor + 1;
    while (next < changed.length && changed[next] - context <= to + 1) { to = Math.min(ops.length - 1, changed[next] + context); next += 1; }
    groups.push({ from, to, first: changed[cursor], last: changed[next - 1] });
    cursor = next;
  }
  return groups;
}

function lineDiff(before, after, { context = 3, maxLines = 400 } = {}) {
  const oldLines = splitLines(before);
  const newLines = splitLines(after);
  const ops = operations(oldLines, newLines);
  const added = ops.filter((op) => op[0] === '+').length;
  const removed = ops.filter((op) => op[0] === '-').length;
  const hunks = [];
  let shown = 0;
  let truncated = false;
  for (const { from, to } of groupHunks(ops, context)) {
    const lines = [];
    for (let index = from; index <= to; index += 1) {
      if (shown >= maxLines) { truncated = true; break; }
      const [kind, oldIndex, newIndex] = ops[index];
      const text = kind === '+' ? newLines[newIndex] : oldLines[oldIndex];
      lines.push({ kind, text: text.length > LINE_TEXT_LIMIT ? `${text.slice(0, LINE_TEXT_LIMIT)}…` : text, old: oldIndex >= 0 ? oldIndex + 1 : null, new: newIndex >= 0 ? newIndex + 1 : null });
      shown += 1;
    }
    if (lines.length) {
      const firstOld = lines.find((line) => line.old !== null)?.old ?? (ops[from][1] + 1 || 1);
      const firstNew = lines.find((line) => line.new !== null)?.new ?? (ops[from][2] + 1 || 1);
      hunks.push({ oldStart: firstOld, newStart: firstNew, lines });
    }
    if (truncated) break;
  }
  return { added, removed, truncated, hunks };
}

// #endregion
// #region 03 — Applicazione parziale

/**
 * Ricostruisce il testo applicando solo i blocchi accettati: nei blocchi rifiutati restano le righe originali.
 * Gli indici sono quelli di `lineDiff` con lo stesso `context`. Senza rifiuti restituisce `after` identico; con tutti
 * i blocchi rifiutati restituisce `before` identico. Fine riga e a capo finale seguono il testo nuovo.
 * @returns {{ text: string, total: number, applied: number }}
 */
function mergeHunks(before, after, rejected, { context = 3 } = {}) {
  const oldText = String(before ?? '');
  const newText = String(after ?? '');
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const ops = operations(oldLines, newLines);
  const groups = groupHunks(ops, context);
  const skip = new Set([...(rejected || [])].filter((index) => Number.isInteger(index) && index >= 0 && index < groups.length));
  if (!skip.size) return { text: newText, total: groups.length, applied: groups.length };
  if (skip.size === groups.length) return { text: oldText, total: groups.length, applied: 0 };
  const owner = new Int32Array(ops.length).fill(-1);
  groups.forEach((group, index) => { for (let op = group.first; op <= group.last; op += 1) owner[op] = index; });
  const lines = [];
  ops.forEach(([kind, oldIndex, newIndex], index) => {
    if (kind === ' ') lines.push(oldLines[oldIndex]);
    else if (kind === '-' && skip.has(owner[index])) lines.push(oldLines[oldIndex]);
    else if (kind === '+' && !skip.has(owner[index])) lines.push(newLines[newIndex]);
  });
  const eol = /\r\n/.test(newText) ? '\r\n' : /\r\n/.test(oldText) && !/\n/.test(newText) ? '\r\n' : '\n';
  const trailing = /\r?\n$/.test(newText) || (!newText && /\r?\n$/.test(oldText));
  return { text: lines.length ? lines.join(eol) + (trailing ? eol : '') : '', total: groups.length, applied: groups.length - skip.size };
}

// #endregion

module.exports = { lineDiff, mergeHunks, splitLines };
