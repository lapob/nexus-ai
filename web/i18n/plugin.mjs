/**
 * @module web/i18n/plugin
 * @description Alla compilazione avvolge i testi italiani in `t(posto, testo, valori)` e crea un dizionario per lingua, da
 * scaricare solo quando serve. Ciò che manca in una lingua resta in inglese.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTexts } from './extract.mjs';

const FOLDER = join(dirname(fileURLToPath(import.meta.url)), 'lang');
const LIST = 'virtual:dictionaries';
const ONE = 'virtual:dictionary/';

export const languages = () => readdirSync(FOLDER).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5));
export const dictionary = (code) => JSON.parse(readFileSync(join(FOLDER, `${code}.json`), 'utf8'));

/** Il sorgente con i testi del catalogo avvolti; `null` se non ne ha. */
export function wrapTexts(code, file, places) {
  const texts = findTexts(code, file).filter((item) => places.has(item.text));
  if (!texts.length) return null;
  const render = (start, end, inside) => {
    let out = '', at = start;
    for (const item of inside) {
      if (item.start < at || item.end > end) continue;
      const nested = (from, to) => render(from, to, texts.filter((other) => other !== item && other.start >= from && other.end <= to));
      const args = item.args.map(([from, to]) => nested(from, to));
      const call = `${item.jsx && args.length ? '_tx' : '_t'}(${places.get(item.text)},${JSON.stringify(item.text)}${args.length ? `,[${args.join(',')}]` : ''})`;
      out += code.slice(at, item.start) + (item.jsx ? `{${call}}` : call);
      at = item.end;
    }
    return out + code.slice(at, end);
  };
  return `import { t as _t, tx as _tx } from '/src/locale.ts';${render(0, code.length, texts)}`;
}

export default function translations() {
  const english = dictionary('en');
  const places = new Map(Object.keys(english.ui).map((text, index) => [text, index]));
  return {
    name: 'nexus-translations',
    enforce: 'pre',
    // I dizionari si riconoscono dal nome: ogni visitatore ne scarica uno solo.
    config: () => ({ build: { rolldownOptions: { output: { chunkFileNames: (chunk) => `assets/${chunk.facadeModuleId?.startsWith(`\0${ONE}`) ? 'lang-' : ''}[name]-[hash].js` } } } }),
    resolveId: (id) => (id === LIST || id.startsWith(ONE) ? `\0${id}` : null),
    load(id) {
      if (id === `\0${LIST}`) return `export const dictionaries={${languages().map((code) => `${JSON.stringify(code)}:()=>import('${ONE}${code}')`).join(',')}};`;
      if (!id.startsWith(`\0${ONE}`)) return null;
      const own = dictionary(id.slice(ONE.length + 1));
      const pick = (part) => Object.keys(english[part]).map((text) => own[part]?.[text] ?? english[part][text]);
      return `export default ${JSON.stringify({ ui: pick('ui'), server: Object.fromEntries(Object.keys(english.server).map((text, index) => [text, pick('server')[index]])) })};`;
    },
    transform(code, id) {
      const file = id.split('?')[0].replaceAll('\\', '/');
      if (!/\/web\/src\/[^/]+\.tsx?$/.test(file) || /\/(?:locale|language|main)\.ts$/.test(file)) return null;
      const wrapped = wrapTexts(code, file, places);
      return wrapped && { code: wrapped, map: null };
    }
  };
}