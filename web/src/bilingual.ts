/**
 * @module web/bilingual
 * @description Originale e traduzione nello stesso documento. Dove c'è spazio stanno fianco a fianco, un capoverso per
 * riga; nelle celle e negli elenchi la traduzione segue l'originale; nelle presentazioni ogni diapositiva ha la sua gemella.
 */
import { readPart, type Archive } from './zip.ts';

// #region Capoversi

/** Un capoverso tradotto sul posto, con la copia di com'era. */
export interface Twin { element: Element; copy: Element; before: string }

const untagged = (text: string) => text.replace(/<\/?\d+>/g, '');
/** Celle e titoli brevi: «Voce / Item», senza perdere la formattazione. */
export function joinText(text: string, value: string): string {
  const plain = untagged(value).trim();
  if (!plain || plain === untagged(text).trim()) return text;
  return /<\/\d+>$/.test(text) ? text.replace(/(<\/\d+>)$/, ` / ${plain}$1`) : `${text} / ${plain}`;
}

const each = (root: Element, names: string[]) => [...root.getElementsByTagName('*')].filter((element) => names.includes(element.localName));
const child = (element: Element, name: string) => [...element.children].find((item) => item.localName === name);
const make = (near: Element, name: string, attributes: Record<string, string> = {}) => {
  const element = near.ownerDocument.createElementNS(near.namespaceURI, `${near.prefix}:${name}`);
  for (const [key, value] of Object.entries(attributes)) element.setAttributeNS(near.namespaceURI, `${near.prefix}:${key}`, value);
  return element;
};

/** Righe a due colonne; capoversi vicini stanno nella stessa tabella. */
function rowMaker(open: (near: Element) => { table: Element; row(left: Element, right: Element): void }, isTable: (element: Element | null) => boolean) {
  let last: { table: Element; row(left: Element, right: Element): void } | null = null;
  return (left: Element, right: Element) => {
    if (!last || last.table.nextElementSibling !== right) {
      last = open(right);
      right.parentNode!.insertBefore(last.table, right);
    }
    last.row(left, right);
    return isTable(last.table);
  };
}

// #endregion
// #region Word

const DROPPED = ['bookmarkStart', 'bookmarkEnd', 'commentRangeStart', 'commentRangeEnd', 'sectPr', 'del', 'proofErr', 'moveFrom'];
const DROPPED_RUNS = ['commentReference', 'footnoteReference', 'endnoteReference', 'drawing', 'pict', 'object', 'fldChar', 'instrText', 'lastRenderedPageBreak'];

/** Coppie di Word. `locale` segna la lingua dei soli tratti tradotti: il correttore non sottolinea né gli uni né gli altri. */
export function pairWord(twins: Twin[], locale: string) {
  const depth = new Map<Element, boolean>();
  let open = 0;
  for (const { element } of twins) {
    const root = element.ownerDocument.documentElement;
    if (depth.has(root)) continue;
    depth.set(root, true);
    open = 0;
    // Un indice o un altro campo può durare più capoversi: spezzarlo fra celle lo romperebbe.
    for (const paragraph of root.getElementsByTagName(`${element.prefix}:p`)) {
      const before = open;
      for (const mark of each(paragraph, ['fldChar'])) { const kind = mark.getAttribute(`${element.prefix}:fldCharType`); if (kind === 'begin') open += 1; else if (kind === 'end') open = Math.max(0, open - 1); }
      depth.set(paragraph, before > 0 || open > 0);
    }
  }
  const side = rowMaker((near) => {
    const table = make(near, 'tbl');
    const properties = make(near, 'tblPr');
    const margins = make(near, 'tblCellMar');
    margins.append(make(near, 'left', { w: '0', type: 'dxa' }), make(near, 'right', { w: '240', type: 'dxa' }));
    properties.append(make(near, 'tblW', { w: '5000', type: 'pct' }), make(near, 'tblLayout', { type: 'fixed' }), margins);
    const grid = make(near, 'tblGrid');
    grid.append(make(near, 'gridCol', { w: '4800' }), make(near, 'gridCol', { w: '4800' }));
    table.append(properties, grid);
    return { table, row: (left, right) => {
      const row = make(near, 'tr');
      for (const paragraph of [left, right]) {
        const cell = make(near, 'tc');
        const width = make(near, 'tcPr');
        width.append(make(near, 'tcW', { w: '2500', type: 'pct' }));
        cell.append(width, paragraph);
        row.append(cell);
      }
      table.append(row);
      // Fra due tabelle, e in fondo alla pagina, Word vuole un capoverso: qui è alto un punto.
      const next = table.nextElementSibling;
      if (!next || next.localName === 'tbl' || next.localName === 'sectPr') {
        const gap = make(near, 'p');
        const style = make(near, 'pPr');
        style.append(make(near, 'spacing', { before: '0', after: '0', line: '20', lineRule: 'exact' }));
        gap.append(style);
        table.after(gap);
      }
    } };
  }, () => true);
  for (const { element, copy, before } of twins) {
    if (element.textContent === before) continue;
    // Un campo da compilare accetta un testo solo.
    let form = element.parentElement;
    while (form && form.localName !== 'sdt') form = form.parentElement;
    if (form && child(form, 'sdtPr') && each(form, ['text', 'date', 'dropDownList', 'comboBox', 'dataBinding']).some((item) => item.parentElement === child(form!, 'sdtPr'))) continue;
    const whole = each(element, ['sectPr', 'drawing', 'pict', 'object', 'framePr']).length > 0 || each(element, ['br']).some((item) => item.hasAttribute(`${element.prefix}:type`));
    for (const mark of [...copy.attributes]) if (mark.localName === 'paraId' || mark.localName === 'textId') copy.removeAttributeNode(mark);
    for (const item of each(copy, DROPPED)) item.remove();
    for (const item of each(copy, DROPPED_RUNS)) { let run: Element = item; while (run.parentElement && run !== copy && run.localName !== 'r') run = run.parentElement; if (run !== copy) run.remove(); }
    if (!copy.textContent!.trim()) continue;
    // Il numero di un elenco o di un titolo si conta una volta sola, sull'originale.
    let style = child(element, 'pPr');
    if (!style) { style = make(element, 'pPr'); element.prepend(style); }
    child(style, 'numPr')?.remove();
    const plain = make(element, 'numPr');
    plain.append(make(element, 'ilvl', { val: '0' }), make(element, 'numId', { val: '0' }));
    const above = [...style.children].filter((item) => ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl'].includes(item.localName)).at(-1);
    if (above) above.after(plain); else style.prepend(plain);
    for (const run of each(element, ['r']).filter((item) => item.prefix === element.prefix && child(item, 't'))) {
      let look = child(run, 'rPr');
      if (!look) { look = make(element, 'rPr'); run.prepend(look); }
      child(look, 'lang')?.remove();
      const lang = make(element, 'lang', { [/^(?:zh|ja|ko)/.test(locale) ? 'eastAsia' : 'val']: locale });
      const below = [...look.children].find((item) => ['eastAsianLayout', 'specVanish', 'oMath', 'rPrChange'].includes(item.localName));
      if (below) below.before(lang); else look.append(lang);
    }
    if (element.parentElement?.localName === 'body' && !whole && !depth.get(element)) {
      const breakBefore = child(style, 'pageBreakBefore');
      if (breakBefore) breakBefore.remove();
      side(copy, element);
    } else element.parentNode!.insertBefore(copy, element);
  }
}

// #endregion
// #region OpenDocument

const TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
const strip = (root: Element) => { for (const element of [root, ...root.getElementsByTagName('*')]) for (const mark of [...element.attributes]) if (mark.localName === 'id') element.removeAttributeNode(mark); };

export function pairText(twins: Twin[]) {
  const cell = (near: Element, name: string) => near.ownerDocument.createElementNS(TABLE, `table:${name}`);
  const side = rowMaker((near) => {
    const table = cell(near, 'table');
    const column = cell(near, 'table-column');
    column.setAttributeNS(TABLE, 'table:number-columns-repeated', '2');
    table.append(column);
    return { table, row: (left, right) => {
      const row = cell(near, 'table-row');
      for (const paragraph of [left, right]) { const box = cell(near, 'table-cell'); box.append(paragraph); row.append(box); }
      table.append(row);
    } };
  }, () => true);
  for (const { element, copy, before } of twins) {
    if (element.textContent === before) continue;
    const whole = each(element, ['frame', 'note', 'soft-page-break']).length > 0;
    for (const item of each(copy, ['frame', 'note', 'annotation', 'annotation-end', 'bookmark', 'bookmark-start', 'bookmark-end', 'soft-page-break'])) item.remove();
    strip(copy);
    if (!copy.textContent!.trim()) continue;
    if (element.parentElement?.prefix === 'office' && element.parentElement.localName === 'text' && !whole) side(copy, element);
    else element.parentNode!.insertBefore(copy, element);
  }
}

/** Presentazione OpenDocument: prima la diapositiva com'era, poi quella tradotta. */
export function pagesOf(xml: Document): () => void {
  const pages = [...xml.getElementsByTagName('draw:page')].map((page) => ({ page, copy: page.cloneNode(true) as Element, before: page.textContent }));
  return () => {
    for (const { page, copy, before } of pages) {
      if (page.textContent === before) continue;
      page.parentNode!.insertBefore(copy, page);
      strip(page);
      for (const item of [...page.children]) if (item.prefix === 'anim') item.remove();
      const name = page.getAttribute('draw:name');
      if (name) page.setAttribute('draw:name', `${name} (2)`);
    }
  };
}

// #endregion
// #region Fogli di calcolo

const WIDER = 2.4;
/** Le colonne con del testo si allargano, così la seconda lingua si legge senza toccare nulla. */
export function widen(xml: Document) {
  for (const style of xml.getElementsByTagName('style:table-column-properties')) {
    const [, size, unit] = /^([\d.]+)(\D+)$/.exec(style.getAttribute('style:column-width') ?? '') ?? [];
    if (size) { style.setAttribute('style:column-width', `${Number(size) * WIDER}${unit}`); style.removeAttribute('style:use-optimal-column-width'); }
  }
  const sheet = xml.getElementsByTagNameNS('*', 'sheetData')[0];
  if (!sheet) return;
  const wordy = new Set<number>();
  for (const cell of sheet.getElementsByTagNameNS('*', 'c')) if (['s', 'inlineStr'].includes(cell.getAttribute('t') ?? '')) {
    const letters = /^[A-Z]+/.exec(cell.getAttribute('r') ?? '')?.[0];
    if (letters) wordy.add([...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0));
  }
  if (!wordy.size) return;
  const create = (name: string) => xml.createElementNS(sheet.namespaceURI, sheet.prefix ? `${sheet.prefix}:${name}` : name);
  let columns = xml.getElementsByTagNameNS('*', 'cols')[0];
  if (!columns) { columns = create('cols'); sheet.before(columns); }
  for (const column of [...columns.children]) {
    const [min, max] = [Number(column.getAttribute('min')), Number(column.getAttribute('max'))];
    const inside = [...wordy].filter((index) => index >= min && index <= max);
    if (inside.length) { column.setAttribute('width', String(Math.min(120, Number(column.getAttribute('width') || 9) * WIDER))); column.setAttribute('customWidth', '1'); }
    for (const index of inside) wordy.delete(index);
  }
  for (const index of wordy) { const column = create('col'); for (const [key, value] of [['min', index], ['max', index], ['width', 9 * WIDER], ['customWidth', 1]]) column.setAttribute(String(key), String(value)); columns.append(column); }
  columns.append(...[...columns.children].sort((a, b) => Number(a.getAttribute('min')) - Number(b.getAttribute('min'))));
}

// #endregion
// #region PowerPoint

const RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** Parti che due diapositive possono avere in comune; i commenti restano solo sull'originale. */
const SHARED = /\/(?:slideLayout|slideMaster|notesMaster|theme|image|media|audio|video|hyperlink|font|customXml|package|oleObject)$/;
const folder = (name: string) => name.slice(0, name.lastIndexOf('/') + 1);
const relationsOf = (name: string) => `${folder(name)}_rels/${name.slice(folder(name).length)}.rels`;
const resolve = (from: string, target: string) => decodeURIComponent(new URL(target, `http://x/${folder(from)}`).pathname.slice(1));
const xmlOf = (source: string) => new DOMParser().parseFromString(source, 'application/xml');
const textOf = (xml: Document) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${new XMLSerializer().serializeToString(xml).replace(/^<\?xml[^>]*\?>\s*/, '')}`;

/** Dopo ogni diapositiva tradotta c'è la sua gemella, con note, grafici e diagrammi propri. `translated`: parti già tradotte. */
export async function twinSlides(archive: Archive, translated: Map<string, string>, touched: Set<string>): Promise<{ archive: Archive; changed: Map<string, string> }> {
  const added: Archive = [];
  const changed = new Map<string, string>();
  const names = new Set(archive.map((entry) => entry.name));
  const copies = new Map<string, string>();
  const types = xmlOf(await readPart(archive, '[Content_Types].xml'));
  const deck = xmlOf(await readPart(archive, 'ppt/presentation.xml'));
  const links = xmlOf(await readPart(archive, 'ppt/_rels/presentation.xml.rels'));
  const targets = new Map([...links.getElementsByTagNameNS('*', 'Relationship')].map((item) => [item.getAttribute('Id')!, resolve('ppt/presentation.xml', item.getAttribute('Target')!)]));
  const slides = [...deck.getElementsByTagName('p:sldId')].map((element) => ({ element, name: targets.get(element.getAttributeNS(RELATIONS, 'id')!)! })).filter(({ name }) => touched.has(name));
  const wanted = new Set(slides.map(({ name }) => name));
  const copyOf = async (name: string): Promise<string> => {
    const known = copies.get(name);
    if (known) return known;
    const [, stem, , extension] = /^(.*?)(\d*)(\.[^.]+)$/.exec(name)!;
    let number = 1;
    while (names.has(`${stem}${number}${extension}`)) number += 1;
    const fresh = `${stem}${number}${extension}`;
    names.add(fresh);
    copies.set(name, fresh);
    added.push({ ...archive.find((entry) => entry.name === name)!, name: fresh });
    if (translated.has(name)) changed.set(fresh, translated.get(name)!);
    const type = [...types.getElementsByTagNameNS('*', 'Override')].find((item) => item.getAttribute('PartName') === `/${name}`);
    if (type) { const twin = type.cloneNode() as Element; twin.setAttribute('PartName', `/${fresh}`); type.after(twin); }
    const relations = relationsOf(name);
    if (names.has(relations)) {
      const xml = xmlOf(await readPart(archive, relations));
      for (const item of [...xml.getElementsByTagNameNS('*', 'Relationship')]) {
        if (item.getAttribute('TargetMode') === 'External') continue;
        const kind = item.getAttribute('Type') ?? '';
        if (/comments?$/i.test(kind)) { item.remove(); continue; }
        const target = resolve(name, item.getAttribute('Target')!);
        const share = SHARED.test(kind) || (kind.endsWith('/slide') && !wanted.has(target)) || !archive.some((entry) => entry.name === target);
        item.setAttribute('Target', `/${encodeURI(share ? target : await copyOf(target))}`);
      }
      const place = relationsOf(fresh);
      names.add(place);
      added.push({ ...archive.find((entry) => entry.name === relations)!, name: place });
      changed.set(place, textOf(xml));
    }
    return fresh;
  };
  let last = Math.max(255, ...[...deck.getElementsByTagName('p:sldId')].map((item) => Number(item.getAttribute('id'))));
  for (const [index, { element, name }] of slides.entries()) {
    const fresh = await copyOf(name);
    const link = links.createElementNS(links.documentElement.namespaceURI, 'Relationship');
    const id = `rIdGemella${index + 1}`;
    for (const [key, value] of [['Id', id], ['Type', `${RELATIONS}/slide`], ['Target', `/${fresh}`]]) link.setAttribute(key, value);
    links.documentElement.append(link);
    last += 1;
    const old = element.getAttribute('id');
    const twin = element.cloneNode() as Element;
    twin.setAttribute('id', String(last));
    twin.setAttributeNS(RELATIONS, 'r:id', id);
    element.after(twin);
    // Le sezioni elencano le diapositive per numero: la gemella sta nella stessa.
    for (const item of [...deck.getElementsByTagNameNS('http://schemas.microsoft.com/office/powerpoint/2010/main', 'sldId')]) if (item.getAttribute('id') === old) { const listed = item.cloneNode() as Element; listed.setAttribute('id', String(last)); item.after(listed); }
  }
  changed.set('[Content_Types].xml', textOf(types));
  changed.set('ppt/presentation.xml', textOf(deck));
  changed.set('ppt/_rels/presentation.xml.rels', textOf(links));
  return { archive: [...archive, ...added], changed };
}

// #endregion
// #region Pagine web

const LINES = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const CELLS = new Set(['li', 'td', 'th', 'dd', 'dt', 'blockquote', 'figcaption', 'div']);
/** Come si affiancano i testi di un elemento: a colonne, uno sotto l'altro o sulla stessa riga. */
export const pageStyle = (element: Element, leaf: boolean): 'side' | 'below' | 'inline' => (!leaf ? 'inline' : LINES.has(element.localName) ? 'side' : CELLS.has(element.localName) ? 'below' : 'inline');

export function pairPage(twins: Array<Twin & { style: 'side' | 'below' }>, language: string) {
  for (const { element, copy, before, style } of twins) {
    if (element.textContent === before) continue;
    strip(copy);
    if (style === 'side') {
      const pair = element.ownerDocument.createElement('div');
      pair.setAttribute('style', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18em),1fr));gap:0 2em');
      element.replaceWith(pair);
      element.setAttribute('lang', language);
      pair.append(copy, element);
    } else {
      const below = element.ownerDocument.createElement('div');
      below.setAttribute('lang', language);
      below.append(...element.childNodes);
      element.append(...copy.childNodes, below);
    }
  }
}

// #endregion
