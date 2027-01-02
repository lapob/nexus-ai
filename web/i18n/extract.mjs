/**
 * @module web/i18n/extract
 * @description Trova i testi dell'interfaccia nei sorgenti: il codice resta leggibile in italiano, la compilazione li
 * avvolge in `t(…)` e le altre lingue arrivano dai dizionari di questa cartella.
 */
import { parseSync } from 'vite';

const LETTERS = /\p{L}{2}/u;
/** Attributi che si leggono o si ascoltano; gli altri (className, type, role…) non sono testi. */
const SPOKEN = new Set(['title', 'aria-label', 'placeholder', 'alt', 'label', 'hint', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'text', 'detail', 'empty', 'confirmLabel', 'cancelLabel', 'message']);
const SILENT = new Set(['className', 'type', 'role', 'key', 'id', 'style', 'd', 'rel', 'target', 'href', 'src']);
/** Posti in cui una stringa è un valore del programma, mai una frase. */
const COMPARE = new Set(['===', '!==', '==', '!=', 'in']);
const TYPES = /^(?:Import|ExportAll|TS(?!As|Satisfies|NonNull))/;
const ENTITIES = { '&nbsp;': '\u00a0', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'" };
const decode = (text) => text.replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39);/g, (entity) => ENTITIES[entity]);

/** Le stesse regole di JSX: le righe vuote spariscono, gli a capo tra le parole diventano uno spazio. */
function squeeze(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  const last = lines.findLastIndex((line) => /[^ \t]/.test(line));
  return lines.map((line, index) => {
    let text = line.replace(/\t/g, ' ');
    if (index) text = text.replace(/^ +/, '');
    if (index !== lines.length - 1) text = text.replace(/ +$/, '');
    return text && index < last ? `${text} ` : text;
  }).join('');
}

function hasJsx(node) {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(hasJsx);
  return node.type === 'JSXElement' || node.type === 'JSXFragment' || Object.values(node).some((value) => typeof value === 'object' && hasJsx(value));
}

/** Ogni testo: `{ start, end, text, args, jsx, where }`. `args` sono gli intervalli delle espressioni al posto di {0}, {1}… */
export function findTexts(code, file) {
  const { program, errors } = parseSync(file, code, { lang: file.endsWith('x') ? 'tsx' : 'ts', sourceType: 'module' });
  if (errors?.length) throw new Error(`${file}: ${errors[0].message}`);
  const found = [];
  const add = (node, text, where, more = {}) => found.push({ start: node.start, end: node.end, text, args: [], where, ...more });

  const children = (list) => {
    let run = [];
    const close = () => {
      const written = run.some((node) => node.type === 'JSXText' && LETTERS.test(node.value));
      if (written) {
        const args = [];
        const text = run.map((node) => {
          if (node.type === 'JSXText') return decode(squeeze(code.slice(node.start, node.end)));
          if (node.expression.type === 'Literal' && typeof node.expression.value === 'string') return node.expression.value;
          args.push([node.expression.start, node.expression.end]);
          return `{${args.length - 1}}`;
        }).join('');
        add({ start: run[0].start, end: run.at(-1).end }, text, 'jsx', { args, jsx: true });
      }
      for (const node of run) if (node.type !== 'JSXText' && !(written && node.expression.type === 'Literal')) walk(node.expression);
      run = [];
    };
    for (const child of list) {
      if (child.type === 'JSXText' || (child.type === 'JSXExpressionContainer' && child.expression.type !== 'JSXEmptyExpression' && !hasJsx(child.expression))) run.push(child);
      else { close(); walk(child); }
    }
    close();
  };

  const walk = (node, key) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((item) => walk(item, key)); return; }
    if (TYPES.test(node.type ?? '')) return;
    switch (node.type) {
      case 'JSXElement': node.openingElement.attributes.forEach((item) => walk(item)); children(node.children); return;
      case 'JSXFragment': children(node.children); return;
      case 'JSXAttribute': {
        const name = node.name.name ?? '';
        if (node.value?.type === 'Literal') { if (SPOKEN.has(name) && LETTERS.test(node.value.value)) add(node.value, decode(node.value.value), `@${name}`, { jsx: true }); }
        else if (!SILENT.has(name)) walk(node.value, name);
        return;
      }
      case 'BinaryExpression':
        if (!COMPARE.has(node.operator)) break;
        for (const side of [node.left, node.right]) if (side.type === 'Literal') { if (typeof side.value === 'string') add(side, side.value, 'compare'); } else walk(side);
        return;
      case 'SwitchCase': node.consequent.forEach((item) => walk(item)); return;
      case 'MemberExpression': walk(node.object); if (node.computed && node.property.type !== 'Literal') walk(node.property); return;
      case 'Property': if (node.computed) walk(node.key); walk(node.value, String(node.key.name ?? node.key.value ?? '')); return;
      case 'TaggedTemplateExpression': return;
      case 'Literal': if (typeof node.value === 'string' && LETTERS.test(node.value)) add(node, node.value, key ? `.${key}` : 'string'); return;
      case 'TemplateLiteral': {
        const text = node.quasis.map((part, index) => part.value.cooked + (index < node.expressions.length ? `{${index}}` : '')).join('');
        if (LETTERS.test(text.replace(/\{\d+\}/g, ''))) add(node, text, 'template', { args: node.expressions.map((item) => [item.start, item.end]) });
        walk(node.expressions); return;
      }
    }
    for (const [name, value] of Object.entries(node)) if (value && typeof value === 'object') walk(value, name === 'arguments' ? undefined : key);
  };
  walk(program.body);
  return found.sort((a, b) => a.start - b.start || b.end - a.end);
}
