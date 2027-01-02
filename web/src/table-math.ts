/**
 * @module web/table-math
 * @description Che cosa contiene davvero la cella di una tabella e quanto fanno i suoi conti: in chat si legge il risultato, nel
 * foglio Excel restano numero e formula.
 */
import { lang } from './locale.ts';

/** Il testo di una cella, senza i segni della chat. */
export const plain = (text: string) => text.replace(/<br\s*\/?>/gi, '\n').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/^\*([^*]+)\*$/, '$1').trim();

const ITALIAN: Record<string, string> = { SOMMA: 'SUM', MEDIA: 'AVERAGE', SE: 'IF', 'SOMMA.SE': 'SUMIF', 'CONTA.SE': 'COUNTIF', 'CONTA.NUMERI': 'COUNT', 'CONTA.VALORI': 'COUNTA', ARROTONDA: 'ROUND', MIN: 'MIN', MAX: 'MAX', OGGI: 'TODAY' };
const FUNCTIONS = new Set([...Object.values(ITALIAN), 'AND', 'OR', 'NOT', 'ABS', 'INT', 'SUMPRODUCT', 'SUMIFS', 'COUNTIFS', 'AVERAGEIF', 'IFERROR', 'VLOOKUP', 'INDEX', 'MATCH', 'MONTH', 'YEAR', 'DAY', 'DATE', 'MEDIAN', 'PMT', 'ROUNDUP', 'ROUNDDOWN', 'MOD', 'SQRT', 'POWER']);
export type Cell = { kind: 'text' | 'number' | 'money' | 'percent' | 'date' | 'formula'; value: string };

/** Che cosa c'è davvero nella cella: «1.234,50 €» è un importo, «=SOMMA(B2:B9)» una formula, «0123» resta scritto così. */
export function readCell(raw: string): Cell {
  const text = plain(raw);
  if (/^=[A-Z(\d$+-]/i.test(text)) {
    const formula = text.slice(1).replace(/;/g, ',').replace(/[A-Z][A-Z.]*(?=\s*\()/gi, (name) => ITALIAN[name.toUpperCase()] ?? name.toUpperCase());
    // Solo conti sul foglio: niente che apra indirizzi, file o programmi.
    const known = [...formula.matchAll(/([A-Z][A-Z.\d]*)\s*\(/g)].every((match) => FUNCTIONS.has(match[1]));
    if (known && !/[!|[\]{}]/.test(formula)) return { kind: 'formula', value: formula };
    return { kind: 'text', value: text };
  }
  const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (date) {
    const [, day, month, year] = date.map(Number), at = new Date(Date.UTC(year, month - 1, day));
    if (year > 1900 && at.getUTCDate() === day && at.getUTCMonth() === month - 1) return { kind: 'date', value: String(at.getTime() / 86_400_000 + 25_569) };
  }
  const amount = /^(€\s*)?([+\-−]?)(€\s*)?(\d[\d.,\s]*)\s*(€|euro|%)?$/i.exec(text);
  if (!amount) return { kind: 'text', value: text };
  const digits = amount[4].replace(/\s/g, '');
  const number = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(digits) || /^\d+,\d+$/.test(digits) ? digits.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(digits) ? digits.replace(/,/g, '') : digits;
  if (!/^\d+(?:\.\d+)?$/.test(number) || /^0\d/.test(number) || number.length > 15) return { kind: 'text', value: text };
  const value = Number(number) * (/[-−]/.test(amount[2]) ? -1 : 1);
  if (amount[5] === '%') return { kind: 'percent', value: String(Number((value / 100).toPrecision(12))) };
  return { kind: amount[1] || amount[3] || amount[5] ? 'money' : 'number', value: String(value) };
}

/** Il valore di ogni formula; quelle fuori portata restano vuote. Un giro su sé stessa si ferma. */
export function solveTable(rows: string[][]): Array<Array<number | null>> {
  const cells = rows.map((row) => row.map(readCell));
  const known = new Map<string, number | null>();
  const at = (column: number, row: number): number | null => {
    const cell = cells[row]?.[column], key = `${column}:${row}`;
    if (!cell || cell.kind === 'text') return null;
    if (cell.kind !== 'formula') return Number(cell.value);
    if (known.has(key)) return known.get(key)!;
    known.set(key, null);
    const value = solve(cell.value);
    known.set(key, value);
    return value;
  };
  const place = (name: string): [number, number] => { const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(name.replace(/\$/g, ''))!; return [[...letters].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1, Number(digits) - 2]; };
  const solve = (formula: string): number | null => {
    const tokens = formula.replace(/\s+/g, '').match(/[A-Z]+(?=\()|\$?[A-Z]+\$?\d+|\d+(?:\.\d+)?|[-+*/^(),:%]|./g) ?? [];
    let next = 0;
    const list = (): number[] => {
      const values: number[] = [];
      do {
        const [first, colon, last] = tokens.slice(next, next + 3);
        if (colon === ':') {
          next += 3;
          const [[left, top], [right, bottom]] = [place(first), place(last)];
          if ((right - left + 1) * (bottom - top + 1) > 5_000) throw new Error('troppo grande');
          for (let row = top; row <= bottom; row += 1) for (let column = left; column <= right; column += 1) { const value = at(column, row); if (value !== null) values.push(value); }
        } else values.push(sum());
      } while (tokens[next] === ',' && ++next);
      return values;
    };
    const close = () => { if (tokens[next++] !== ')') throw new Error('parentesi'); };
    const atom = (): number => {
      const token = tokens[next++] ?? '';
      if (token === '-') return -power();
      if (token === '+') return power();
      if (token === '(') { const value = sum(); close(); return value; }
      if (/^\d/.test(token)) return Number(token);
      if (/\d$/.test(token)) return at(...place(token)) ?? 0;
      if (tokens[next++] !== '(') throw new Error('segno');
      const values = list(); close();
      const total = values.reduce((all, value) => all + value, 0);
      if (token === 'SUM') return total;
      if (token === 'AVERAGE') return total / values.length;
      if (token === 'MIN') return Math.min(...values);
      if (token === 'MAX') return Math.max(...values);
      if (token === 'COUNT') return values.length;
      if (token === 'ABS') return Math.abs(values[0]);
      if (token === 'ROUND') return Math.round((values[0] + Number.EPSILON) * 10 ** (values[1] ?? 0)) / 10 ** (values[1] ?? 0);
      throw new Error('funzione');
    };
    const power = (): number => { let value = atom(); while (tokens[next] === '%' || tokens[next] === '^') value = tokens[next++] === '%' ? value / 100 : value ** atom(); return value; };
    const times = (): number => { let value = power(); while (tokens[next] === '*' || tokens[next] === '/') value = tokens[next++] === '*' ? value * power() : value / power(); return value; };
    const sum = (): number => { let value = times(); while (tokens[next] === '+' || tokens[next] === '-') value = tokens[next++] === '+' ? value + times() : value - times(); return value; };
    try { const value = sum(); return next === tokens.length && Number.isFinite(value) ? Number(value.toPrecision(12)) : null; } catch { return null; }
  };
  return cells.map((row, line) => row.map((cell, column) => cell.kind === 'formula' ? at(column, line) : null));
}

/** Le celle da leggere in chat: al posto della formula il suo risultato, scritto come il resto della colonna. */
export function readableRows(rows: string[][]): string[][] {
  if (!rows.some((row) => row.some((cell) => /^\W{0,3}=/.test(cell)))) return rows;
  const solved = solveTable(rows);
  return rows.map((row, line) => row.map((cell, column) => {
    const value = solved[line][column];
    if (value === null || value === undefined) return cell;
    const kind = rows.map((other) => readCell(other[column] ?? '').kind).find((found) => found === 'money' || found === 'percent' || found === 'number') ?? 'number';
    const text = kind === 'percent' ? value.toLocaleString(lang, { style: 'percent', maximumFractionDigits: 2 }) : kind === 'money' ? `${value.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' as never })} €` : value.toLocaleString(lang, { maximumFractionDigits: 4 });
    return cell.includes('**') ? `**${text}**` : text;
  }));
}
