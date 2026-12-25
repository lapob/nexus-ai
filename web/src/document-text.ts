/**
 * @module web/document-text
 * @description I testi di un documento, uno per capoverso, e come rimetterli al loro posto: stili, tabelle, immagini e
 * diapositive non si toccano. Il file si apre e si ricompone su questo dispositivo.
 */
import { OFFICE } from './attachments.ts';
import { joinText, pagesOf, pageStyle, pairPage, pairText, pairWord, twinSlides, widen, type Twin } from './bilingual.ts';
import { readPart, readZip, writeZip } from './zip.ts';

// #region Tipi

/** Un capoverso: `text` è ciò che si traduce, `put` rimette la traduzione dove stava. */
export interface Segment { text: string; put(value: string): void }
export interface OpenDocument { segments: Segment[]; save(language: string): Promise<Blob> }

export const TRANSLATABLE = /\.(?:docx|pptx|xlsx|odt|odp|ods|txt|md|srt|vtt|html?)$/i;
export const TRANSLATE_ACCEPT = '.docx,.pptx,.xlsx,.odt,.odp,.ods,.txt,.md,.srt,.vtt,.html,.htm';
export const MAX_DOCUMENT = 60 * 1024 * 1024;

const printable = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
/** Gli spazi intorno restano quelli del documento: la traduzione riguarda solo le parole. */
const within = (original: string, value: string) => (/^\s*/.exec(original)![0]) + value.trim() + (/\S/.test(original) ? /\s*$/.exec(original)![0] : '');

// #endregion
// #region Capoversi con formattazione

interface Rules {
  paragraph: (element: Element) => boolean;
  /** Il testo sta solo dentro questi elementi; assente: qualunque testo del capoverso. */
  holder?: string;
  breaks: Set<string>;
  skip: Set<string>;
  /** Formattazione del tratto: due tratti vicini con la stessa sono un tratto solo. */
  format: (holder: Element) => unknown;
  spaces?: boolean;
}

interface Run { nodes: Text[]; text: string; key: unknown }

/** Tratti di un capoverso, divisi dove c'è un a capo o una tabulazione. */
function pieces(paragraph: Element, rules: Rules): Run[][] {
  const list: Run[][] = [[]];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
      const holder = node.parentElement!;
      if (rules.holder && holder.localName !== rules.holder) return;
      const text = node as Text;
      const current = list[list.length - 1];
      const last = current[current.length - 1];
      const key = rules.format(holder);
      if (last && (last.key === key || !text.data.trim())) { last.nodes.push(text); last.text += text.data; }
      else if (text.data) current.push({ nodes: [text], text: text.data, key });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element !== paragraph && (rules.skip.has(element.localName) || rules.paragraph(element))) return;
    if (rules.breaks.has(element.localName)) { list.push([]); return; }
    for (const child of [...element.childNodes]) walk(child);
  };
  walk(paragraph);
  return list.filter((runs) => runs.some((run) => run.text.trim()));
}

function fill(run: Run, value: string, rules: Rules) {
  run.nodes.forEach((node, index) => { node.data = index ? '' : printable(rules.holder === 't' && !rules.spaces ? value : value.replace(/\s*\n\s*/g, ' ')); });
  if (rules.spaces) run.nodes[0].parentElement?.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
}

const TAG = /<(\d+)>([\s\S]*?)<\/\1>/g;
export const untag = (text: string) => text.replace(/<\/?\d+>/g, '');

/** Legge la traduzione con i segnaposto: ognuno una volta sola, nell'ordine in cui la lingua li vuole. Null se non tornano. */
export function readTags(value: string, count: number): Array<{ id: number; text: string }> | null {
  const found: Array<{ id: number; text: string }> = [];
  let from = 0;
  let lead = '';
  for (const match of value.matchAll(TAG)) {
    const between = value.slice(from, match.index);
    if (found.length) found[found.length - 1].text += between; else lead = between;
    found.push({ id: Number(match[1]), text: match[2] });
    from = match.index + match[0].length;
  }
  if (found.length !== count || new Set(found.map((item) => item.id)).size !== count || found.some((item) => item.id < 1 || item.id > count || /<\/?\d+>/.test(item.text))) return null;
  found[0].text = lead + found[0].text;
  found[count - 1].text += value.slice(from);
  return found;
}

/** Se la lingua cambia l'ordine delle parole, i tratti si spostano con la loro formattazione. */
function reorder(paragraph: Element, runs: Run[], order: number[]): boolean {
  const units = runs.map((run) => [...new Set(run.nodes.map((node) => { let element: Node = node; while (element.parentNode && element.parentNode !== paragraph) element = element.parentNode; return element; }))]);
  const all = units.flat();
  if (new Set(all).size !== all.length || all.some((unit) => unit.parentNode !== paragraph)) return false;
  const slots = units.map(([first]) => { const slot = paragraph.ownerDocument.createComment(''); paragraph.insertBefore(slot, first); return slot; });
  order.forEach((id, place) => { for (const unit of units[id - 1]) paragraph.insertBefore(unit, slots[place]); });
  for (const slot of slots) slot.remove();
  return true;
}

function segmentsOf(paragraph: Element, rules: Rules): Segment[] {
  return pieces(paragraph, rules).map((runs) => {
    const original = runs.map((run) => run.text).join('');
    const tagged = runs.length > 1 && !/<\/?\d+>/.test(original);
    return {
      text: (tagged ? runs.map((run, index) => `<${index + 1}>${run.text}</${index + 1}>`).join('') : original).trim(),
      put: (value) => {
        const parts = tagged ? readTags(value, runs.length) : null;
        if (parts && (parts.every((part, index) => part.id === index + 1) || reorder(paragraph, runs, parts.map((part) => part.id)))) {
          for (const part of parts) fill(runs[part.id - 1], part.text, rules);
          return;
        }
        // Un tratto solo, o segnaposto perduti: tutto nel tratto più lungo, con la sua formattazione.
        const main = runs.reduce((best, run) => (run.text.length > best.text.length ? run : best));
        for (const run of runs) fill(run, run === main ? within(original, untag(value)) : '', rules);
      }
    };
  });
}

// #endregion
// #region Word, PowerPoint, Excel, OpenDocument

const LOCALE: Record<string, string> = { en: 'en-US', pt: 'pt-PT', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', uk: 'uk-UA', sv: 'sv-SE', el: 'el-GR' };
const localeOf = (language: string) => LOCALE[language] ?? `${language}-${language.toUpperCase()}`;
const MIME: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', odt: 'application/vnd.oasis.opendocument.text',
  odp: 'application/vnd.oasis.opendocument.presentation', ods: 'application/vnd.oasis.opendocument.spreadsheet'
};

/** Proprietà del tratto senza ciò che non si vede (lingua, correttore). */
const properties = (holder: Element) => {
  const run = holder.parentElement;
  const list = [...(run?.children ?? [])].find((child) => child.localName === 'rPr');
  const style = list ? new XMLSerializer().serializeToString(list).replace(/<w:(?:lang|noProof|proofErr)\b[^>]*\/>/g, '').replace(/ (?:lang|altLang|dirty|err|noProof)="[^"]*"/g, '').replace(/ xmlns(?::\w+)?="[^"]*"/g, '') : '';
  return `${run?.parentElement?.localName === 'hyperlink' ? 'link' : ''}${/^<[\w:]+(?:\s*\/>|><\/[\w:]+>)$/.test(style) ? '' : style}`;
};

const OOXML: Omit<Rules, 'paragraph'> = { holder: 't', breaks: new Set(['br', 'tab', 'cr', 'ptab']), skip: new Set(['fld', 'rPh', 'delText', 'instrText', 'pPr', 'rPr']), format: properties };
const RULES: Record<string, { parts: RegExp; rules: Rules }> = {
  docx: { parts: /^word\/(?:document\d*|header\d*|footer\d*|footnotes|endnotes)\.xml$/, rules: { ...OOXML, spaces: true, paragraph: (element) => element.localName === 'p' && element.prefix !== 'a' } },
  pptx: { parts: /^ppt\/(?:slides|notesSlides|diagrams)\/[^/]+\.xml$/, rules: { ...OOXML, paragraph: (element) => element.localName === 'p' && element.prefix === 'a' } },
  xlsx: { parts: /^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/, rules: { ...OOXML, spaces: true, paragraph: (element) => element.localName === 'si' || element.localName === 'is' } }
};
const ODF: Rules = {
  paragraph: (element) => element.prefix === 'text' && (element.localName === 'p' || element.localName === 'h'),
  breaks: new Set(['tab', 'line-break', 's']), skip: new Set(['note-citation', 'annotation', 'page-number', 'page-count', 'tracked-changes']),
  format: (holder) => holder
};

function parse(source: string, name: string): Document {
  const document_ = new DOMParser().parseFromString(source, 'application/xml');
  if (document_.getElementsByTagName('parsererror').length) throw new Error(`Una parte del documento non si legge (${name}).`);
  return document_;
}

const serialize = (document_: Document, source: string) => {
  const text = new XMLSerializer().serializeToString(document_);
  const head = /^\uFEFF?\s*(<\?xml[^>]*\?>)/.exec(source)?.[1];
  return head && !text.startsWith('<?xml') ? `${head.replace(/encoding="[^"]*"/i, 'encoding="UTF-8"')}\n${text}` : text;
};

/**
 * Excel: le intestazioni di una tabella vivono anche nella sua definizione e nelle formule. Se cambiano solo nelle celle
 * il file risulta danneggiato: si aggiornano insieme oppure, dove una formula o una tabella pivot le nomina, restano com'erano.
 */
async function workbookNames(archive: ReturnType<typeof readZip>, sheets: Map<string, { source: string }>) {
  const tables = await Promise.all(archive.filter((entry) => /^xl\/tables\/[^/]+\.xml$/.test(entry.name)).map(async ({ name }) => { const source = await readPart(archive, name); return { name, source, xml: parse(source, name) }; }));
  const columns = tables.flatMap((table) => [...table.xml.getElementsByTagNameNS('*', 'tableColumn')]);
  const fixed = archive.some((entry) => entry.name.startsWith('xl/pivotCache/')) || [...sheets.values()].some(({ source }) => /<f\b[^>]*>[^<]*\[/.test(source));
  return { tables, names: new Set(columns.map((column) => column.getAttribute('name') ?? '')), columns, fixed };
}

async function openOffice(bytes: Uint8Array<ArrayBuffer>, kind: string, both: boolean): Promise<OpenDocument> {
  const archive = readZip(bytes);
  const { parts, rules } = RULES[kind] ?? { parts: /^(?:content|styles)\.xml$/, rules: ODF };
  const order = (name: string) => name.replace(/\d+/g, (digits) => digits.padStart(6, '0'));
  // Prima il corpo, poi intestazioni e note: così il contesto segue la lettura.
  const chosen = archive.map((entry) => entry.name).filter((name) => parts.test(name)).sort((a, b) => Number(/document|content|slides\//.test(b)) - Number(/document|content|slides\//.test(a)) || order(a).localeCompare(order(b)));
  if (!chosen.length) throw new Error('Questo file non contiene testo da tradurre.');
  const open = new Map<string, { source: string; xml: Document | null }>();
  for (const name of chosen) open.set(name, { source: await readPart(archive, name), xml: null });
  const book = kind === 'xlsx' ? await workbookNames(archive, open) : null;
  const renamed = new Map<string, { now: string; restore: () => void }>();
  const segments: Segment[] = [];
  const twins: Twin[] = [];
  const paired = both && (kind === 'docx' || kind === 'odt');
  let pages: (() => void) | null = null;
  for (const [name, part] of open) {
    // I fogli di calcolo contengono testo solo se scritto nella cella: gli altri restano intatti, anche nei byte.
    if (name.startsWith('xl/worksheets/') && !part.source.includes('inlineStr')) continue;
    part.xml = parse(part.source, name);
    if (both && kind === 'odp' && name === 'content.xml') pages = pagesOf(part.xml);
    for (const element of [...part.xml.getElementsByTagName('*')].filter(rules.paragraph)) {
      const copy = paired ? element.cloneNode(true) as Element : null;
      const found = segmentsOf(element, rules);
      if (copy && found.length) twins.push({ element, copy, before: element.textContent! });
      // Nei fogli di calcolo la cella resta una: «Voce / Item».
      if (both && (kind === 'xlsx' || kind === 'ods')) for (const segment of found) { const { put, text } = segment; segment.put = (value) => put(joinText(text, value)); }
      const heading = book?.names.has(element.textContent ?? '');
      if (heading && book?.fixed) continue;
      if (heading) for (const segment of found) { const { put } = segment; const before = element.textContent!; segment.put = (value) => { put(value); renamed.set(before, { now: element.textContent!, restore: () => put(segment.text) }); }; }
      segments.push(...found);
    }
  }
  return {
    segments,
    save: async (language) => {
      const changed = new Map<string, string>();
      const locale = localeOf(language);
      const touched = new Set<string>();
      if (book && renamed.size) {
        // Due colonne non possono avere lo stesso nome: la seconda resta com'era, qui e nella sua cella.
        for (const table of book.tables) {
          const used = new Set<string>();
          for (const column of [...table.xml.getElementsByTagNameNS('*', 'tableColumn')]) {
            const before = column.getAttribute('name') ?? '';
            const change = renamed.get(before);
            let next = change?.now ?? before;
            if (change && used.has(next.toLowerCase())) { change.restore(); next = before; }
            used.add(next.toLowerCase());
            column.setAttribute('name', next);
          }
          changed.set(table.name, serialize(table.xml, table.source));
        }
      }
      if (paired) { if (kind === 'docx') pairWord(twins, locale); else pairText(twins); }
      pages?.();
      if (both && (kind === 'xlsx' || kind === 'ods')) for (const [name, part] of open) if (/worksheets|content/.test(name)) { part.xml ??= parse(part.source, name); widen(part.xml); }
      for (const [name, part] of open) {
        if (!part.xml) continue;
        // Il correttore ortografico segue la lingua nuova, senza sottolineare tutto in rosso.
        if (kind === 'docx' && !both) for (const mark of [...part.xml.getElementsByTagName('w:lang')]) mark.setAttribute(/^(?:zh|ja|ko)/.test(locale) ? 'w:eastAsia' : 'w:val', locale);
        if (kind === 'pptx') for (const tag of ['a:rPr', 'a:endParaRPr']) for (const mark of [...part.xml.getElementsByTagName(tag)]) if (mark.hasAttribute('lang')) mark.setAttribute('lang', locale);
        const text = serialize(part.xml, part.source);
        changed.set(name, text);
        if (both && kind === 'pptx' && parse(part.source, name).documentElement.textContent !== part.xml.documentElement.textContent) touched.add(name);
      }
      if (both && kind === 'pptx') { const deck = await twinSlides(archive, changed, touched); return writeZip(deck.archive, deck.changed, MIME[kind]); }
      if (kind === 'docx' && !both && archive.some((entry) => entry.name === 'word/styles.xml')) {
        changed.set('word/styles.xml', (await readPart(archive, 'word/styles.xml')).replace(/(<w:lang\b[^>]*?w:val=")[^"]*/g, `$1${locale}`));
      }
      return writeZip(archive, changed, MIME[kind]);
    }
  };
}

// #endregion
// #region Testo, Markdown, sottotitoli, pagine

const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'button', 'caption', 'dd', 'div', 'dt', 'figcaption', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'label', 'legend', 'li', 'main', 'nav', 'option', 'p', 'section', 'summary', 'td', 'th', 'title', 'ul', 'ol', 'table', 'tr', 'tbody', 'thead', 'form', 'figure', 'details']);
const HTML: Rules = { paragraph: (element) => BLOCK.has(element.localName), breaks: new Set(['br', 'img', 'input', 'svg']), skip: new Set(['script', 'style', 'code', 'pre', 'textarea', 'noscript', 'template']), format: (holder) => holder };

function openPage(source: string, both: boolean): OpenDocument {
  const page = new DOMParser().parseFromString(source, 'text/html');
  const twins: Array<Twin & { style: 'side' | 'below' }> = [];
  const segments = [...page.querySelectorAll('*')].filter(HTML.paragraph).flatMap((element) => {
    const style = pageStyle(element, ![...element.querySelectorAll('*')].some(HTML.paragraph));
    const copy = both && style !== 'inline' ? element.cloneNode(true) as Element : null;
    const found = segmentsOf(element, HTML);
    if (copy && style !== 'inline' && found.length) twins.push({ element, copy, before: element.textContent!, style });
    else if (both) for (const segment of found) { const { put, text } = segment; segment.put = (value) => put(joinText(text, value)); }
    return found;
  });
  return {
    segments,
    save: async (language) => { if (both) pairPage(twins, language); else page.documentElement.lang = language; return new Blob([`${/^\s*<!doctype/i.test(source) ? '<!DOCTYPE html>\n' : ''}${page.documentElement.outerHTML}`], { type: 'text/html' }); }
  };
}

/** Inizio di riga che appartiene alla struttura, non al testo: titoli, elenchi, citazioni. */
const PREFIX = /^(\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)*(?:\[[ xX]\]\s+)?)(.*)$/;

/** Riga di una tabella Markdown: ogni cella con la sua traduzione. */
function joinRow(text: string, value: string): string {
  const [cells, words] = [text, value].map((row) => row.split('|'));
  return cells.length === words.length ? cells.map((cell, index) => (cell.trim() ? ` ${joinText(cell.trim(), words[index])} ` : cell)).join('|').trim() : value;
}

export function openText(source: string, kind: string, both = false): OpenDocument {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  const segments: Segment[] = [];
  const subtitles = kind === 'srt' || kind === 'vtt';
  let block: number[] = [];
  /** Righe consecutive di uno stesso capoverso: si traducono insieme e tornano nella prima. */
  const flush = () => {
    const [first, ...rest] = block;
    block = [];
    if (first === undefined) return;
    const original = [first, ...rest].map((index) => lines[index]).join('\n');
    const text = original.trim();
    // Sottotitoli: due righe nella stessa battuta. Testo: la traduzione è il capoverso dopo.
    const beside = (value: string) => (both && value.trim() !== text ? `${text}${subtitles ? '\n' : '\n\n'}${value.trim()}` : value);
    segments.push({ text, put: (value) => { lines[first] = within(original, beside(printable(value))).replace(/\n/g, eol); for (const index of rest) lines[index] = '\0'; } });
  };
  let fenced = false;
  let skipping = kind === 'vtt';
  lines.forEach((line, index) => {
    if (!line.trim()) { flush(); skipping = false; return; }
    if (subtitles) {
      if (/^(?:NOTE|STYLE|REGION)\b/.test(line)) skipping = true;
      // Numero e tempi della battuta non si toccano; il numero è quello seguito dai tempi.
      if (skipping || line.includes('-->') || lines[index + 1]?.includes('-->')) { flush(); return; }
      block.push(index);
      return;
    }
    if (kind === 'md') {
      if (/^\s*(?:```|~~~)/.test(line)) { flush(); fenced = !fenced; return; }
      if (fenced || /^(?: {4}|\t)/.test(line) && !block.length || /^\s*(?:[-*_]\s*){3,}$/.test(line) || /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line)) { flush(); return; }
      const [, prefix, text] = PREFIX.exec(line)!;
      if (prefix.trim() || line.trimStart().startsWith('|')) { flush(); if (text.trim()) segments.push({ text: text.trim(), put: (value) => { const words = printable(value).replace(/\s*\n\s*/g, ' '); lines[index] = prefix + within(text, !both ? words : line.trimStart().startsWith('|') ? joinRow(text.trim(), words) : joinText(text.trim(), words)); } }); return; }
    }
    block.push(index);
  });
  flush();
  return { segments, save: async () => new Blob([lines.filter((line) => line !== '\0').join(eol)], { type: 'text/plain;charset=utf-8' }) };
}

// #endregion

/** `both`: il documento salvato contiene l'originale e la traduzione. */
export async function openDocument(file: File, both = false): Promise<OpenDocument> {
  const kind = (/\.([a-z]+)$/i.exec(file.name)?.[1] ?? '').toLowerCase();
  if (!TRANSLATABLE.test(file.name)) throw new Error(kind === 'pdf' ? 'Un PDF non si può riscrivere: usa il file da cui è nato.' : 'Formato non supportato.');
  if (file.size > MAX_DOCUMENT) throw new Error('Il documento supera 60 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (OFFICE.test(file.name)) return openOffice(bytes, kind, both);
  let source: string;
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { source = new TextDecoder('windows-1252').decode(bytes); }
  return kind.startsWith('htm') ? openPage(source, both) : openText(source, kind, both);
}

// #region Solo il testo

/** Le celle di ogni foglio, una riga per riga: così l'AI legge anche i numeri accanto alle parole. */
async function sheetText(archive: ReturnType<typeof readZip>): Promise<string> {
  const texts = archive.some((entry) => entry.name === 'xl/sharedStrings.xml')
    ? [...parse(await readPart(archive, 'xl/sharedStrings.xml'), 'testi').getElementsByTagNameNS('*', 'si')].map((item) => item.textContent ?? '') : [];
  const sheets = archive.map((entry) => entry.name).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a, b) => a.length - b.length || a.localeCompare(b));
  const pages: string[] = [];
  for (const [index, name] of sheets.entries()) {
    const rows = [...parse(await readPart(archive, name), name).getElementsByTagNameNS('*', 'row')].map((row) => [...row.children].map((cell) => {
      const value = [...cell.children].find((child) => child.localName === 'v' || child.localName === 'is')?.textContent ?? '';
      return (cell.getAttribute('t') === 's' ? texts[Number(value)] ?? '' : value).replace(/\s+/g, ' ');
    }).join('\t').trimEnd()).filter(Boolean);
    if (rows.length) pages.push(`Foglio ${index + 1}\n${rows.join('\n')}`);
  }
  return pages.join('\n\n');
}

/** Il testo di un documento d'ufficio, per allegarlo a una domanda. */
export async function documentText(file: File): Promise<string> {
  if (file.size > MAX_DOCUMENT) throw new Error('supera 60 MB.');
  if (/\.xlsx$/i.test(file.name)) return sheetText(readZip(new Uint8Array(await file.arrayBuffer())));
  return (await openDocument(file)).segments.map((segment) => untag(segment.text)).join('\n');
}

// #endregion
