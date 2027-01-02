/**
 * @module web/made-files
 * @description File veri dalle risposte: le tabelle diventano un foglio Excel con numeri, date e formule, il testo un documento
 * Word. Li compone il browser dalle stesse parti già scritte in chat, senza librerie e senza chiedere altro al server.
 */
import { lang } from './locale.ts';
import type { Block } from './Markdown';
import { plain, readableRows, readCell, solveTable, type Cell } from './table-math.ts';
import { writeZip, type Archive } from './zip.ts';

type Table = { title: string; header: string[]; rows: string[][] };

const TYPES = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const OFFICE = 'http://schemas.openxmlformats.org';
const xml = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function pack(parts: Record<string, string>, type: string): Promise<Blob> {
  const now = new Date();
  const time = (((now.getFullYear() - 1980) << 25) | ((now.getMonth() + 1) << 21) | (now.getDate() << 16) | (now.getHours() << 11) | (now.getMinutes() << 5)) >>> 0;
  const archive: Archive = Object.keys(parts).map((name) => ({ name, method: 0, flags: 0x800, crc: 0, size: 0, raw: new Uint8Array(0), time }));
  return writeZip(archive, new Map(Object.entries(parts).map(([name, body]) => [name, HEAD + body])), type);
}
const relations = (links: Array<[id: string, kind: string, target: string, external?: boolean]>) => `<Relationships xmlns="${OFFICE}/package/2006/relationships">${links.map(([id, kind, target, external]) =>
  `<Relationship Id="${id}" Type="${OFFICE}/officeDocument/2006/relationships/${kind}" Target="${xml(target)}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const contents = (parts: Array<[string, string]>) => `<Types xmlns="${OFFICE}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${
  parts.map(([name, type]) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`;

// #region 01 — Excel

const KINDS = ['text', 'number', 'money', 'percent', 'date', 'formula'] as const;
const FORMATS = [0, 0, 164, 10, 165, 0];
const letter = (index: number): string => (index > 25 ? letter(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + index % 26);

function sheet({ header, rows }: Table): string {
  const cells = rows.map((row) => header.map((_, index) => readCell(row[index] ?? '')));
  const solved = solveTable(rows);
  // Una formula prende l'aspetto della colonna che somma.
  const usual = header.map((_, index) => cells.find((row) => ['money', 'percent', 'number'].includes(row[index].kind))?.[index].kind ?? 'formula');
  const widths = header.map((name, index) => Math.min(52, Math.max(9, ...[plain(name), ...rows.map((row) => plain(row[index] ?? ''))].map((text) => Math.max(...text.split('\n').map((line) => line.length)) + 3))));
  const put = (cell: Cell, column: number, row: number, bold: boolean) => {
    const answer = cell.kind === 'formula' ? solved[row - 2]?.[column] ?? null : null, place = `r="${letter(column)}${row}"`, look = KINDS.indexOf(cell.kind === 'formula' ? usual[column] : cell.kind) + (bold ? KINDS.length : 0);
    if (!cell.value) return `<c ${place} s="${look}"/>`;
    if (cell.kind === 'text') return `<c ${place} s="${look}" t="inlineStr"><is><t xml:space="preserve">${xml(cell.value)}</t></is></c>`;
    return cell.kind === 'formula' ? `<c ${place} s="${look}"><f>${xml(cell.value)}</f>${answer === null ? '' : `<v>${answer}</v>`}</c>` : `<c ${place} s="${look}"><v>${cell.value}</v></c>`;
  };
  const end = `${letter(header.length - 1)}${rows.length + 1}`;
  return `<worksheet xmlns="${OFFICE}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${
    widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${
    header.map((name, index) => `<c r="${letter(index)}1" s="${KINDS.length * 2}" t="inlineStr"><is><t xml:space="preserve">${xml(plain(name))}</t></is></c>`).join('')}</row>${
    cells.map((row, index) => { const total = /^(?:totale|total|saldo|media)\b/i.test(row[0]?.value ?? ''); return `<row r="${index + 2}">${row.map((cell, column) => put(cell, column, index + 2, total)).join('')}</row>`; }).join('')}</sheetData>${
    rows.length > 3 ? `<autoFilter ref="A1:${end}"/>` : ''}</worksheet>`;
}

async function excelFile(tables: Table[]): Promise<Blob> {
  const used = new Set<string>();
  const names = tables.map(({ title }, index) => {
    const base = plain(title).replace(/[\\/?*[\]:']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28) || `Foglio ${index + 1}`;
    let name = base; for (let copy = 2; used.has(name.toLowerCase()); copy += 1) name = `${base.slice(0, 26)} ${copy}`;
    used.add(name.toLowerCase());
    return name;
  });
  const looks = [0, 1].flatMap((bold) => FORMATS.map((format, index) => `<xf numFmtId="${format}" fontId="${bold}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment vertical="top"${index ? '' : ' wrapText="1"'}/></xf>`)).join('');
  return pack({
    '[Content_Types].xml': contents([['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/styles.xml', 'spreadsheetml.styles'], ...tables.map((_, index): [string, string] => [`xl/worksheets/sheet${index + 1}.xml`, 'spreadsheetml.worksheet'])]),
    '_rels/.rels': relations([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${OFFICE}/spreadsheetml/2006/main" xmlns:r="${OFFICE}/officeDocument/2006/relationships"><sheets>${names.map((name, index) => `<sheet name="${xml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': relations([...tables.map((_, index): [string, string, string] => [`rId${index + 1}`, 'worksheet', `worksheets/sheet${index + 1}.xml`]), [`rId${tables.length + 1}`, 'styles', 'styles.xml']]),
    'xl/styles.xml': `<styleSheet xmlns="${OFFICE}/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0F3D3E"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${KINDS.length * 2 + 1}">${looks}<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs></styleSheet>`,
    ...Object.fromEntries(tables.map((table, index) => [`xl/worksheets/sheet${index + 1}.xml`, sheet(table)]))
  }, TYPES.xlsx);
}

/** Le tabelle di una risposta, ognuna col titolo che la precede. */
function tablesOf(blocks: Block[]): Table[] {
  let title = '';
  return blocks.flatMap((block) => {
    if (block.kind === 'heading') title = block.text;
    if (block.kind !== 'table') return [];
    const table = { title, header: block.header, rows: block.rows };
    title = '';
    return [table];
  });
}

/** Un CSV non sa fare conti: al posto delle formule porta i risultati. */
const csvFile = ({ header, rows }: Table) => new Blob(['\ufeff' + [header, ...readableRows(rows)].map((row) => row.map((cell) => { const text = plain(cell); return /[;"\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; }).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });

// #endregion

// #region 02 — Word

async function wordFile(blocks: Block[]): Promise<Blob> {
  const links: string[] = [];
  const run = (text: string, look = '') => text.split('\n').map((line, index) => `<w:r>${look ? `<w:rPr>${look}</w:rPr>` : ''}${index ? '<w:br/>' : ''}<w:t xml:space="preserve">${xml(line)}</w:t></w:r>`).join('');
  const inline = (text: string, look = ''): string => {
    let out = '', last = 0;
    for (const match of text.matchAll(/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https:\/\/[^)\s]+)\)/g)) {
      out += run(text.slice(last, match.index), look);
      if (match[1]) out += run(match[1], `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>${look}`);
      else if (match[2]) out += inline(match[2], `<w:b/>${look}`);
      else if (match[3]) out += inline(match[3], `<w:i/>${look}`);
      else { links.push(match[5]); out += `<w:hyperlink r:id="link${links.length}">${run(match[4], `${look}<w:color w:val="0563C1"/><w:u w:val="single"/>`)}</w:hyperlink>`; }
      last = match.index + match[0].length;
    }
    return last < text.length || !out ? out + run(text.slice(last), look) : out;
  };
  const line = (style: string, body: string, more = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${more}</w:pPr>${body}</w:p>`;
  // «Ecco il documento:» parla a chi legge la chat, non fa parte del documento.
  const body = blocks[0]?.kind === 'paragraph' && /:\s*$/.test(blocks[0].text) && blocks[1]?.kind === 'heading' ? blocks.slice(1) : blocks;
  let lists = 0;
  const parts = body.map((block, index) => {
    if (block.kind === 'heading') return line(index === 0 ? 'Title' : `Heading${block.level - 1}`, inline(block.text));
    if (block.kind === 'list') { if (block.ordered) lists += 1; const id = block.ordered ? lists + 1 : 1; return block.items.map((item) => line('ListParagraph', inline(item.checked === null ? item.text : `${item.checked ? '☑' : '☐'} ${item.text}`), `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`)).join(''); }
    if (block.kind === 'table') {
      const cell = (text: string, head: boolean) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E3EFEF"/>' : ''}</w:tcPr><w:p>${inline(text.replace(/<br\s*\/?>/gi, '\n'), head ? '<w:b/>' : '')}</w:p></w:tc>`;
      return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="B8C4C4"/>`).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${block.header.map(() => '<w:gridCol/>').join('')}</w:tblGrid><w:tr><w:trPr><w:tblHeader/></w:trPr>${block.header.map((text) => cell(text, true)).join('')}</w:tr>${block.rows.map((row) => `<w:tr>${block.header.map((_, column) => cell(row[column] ?? '', false)).join('')}</w:tr>`).join('')}</w:tbl><w:p/>`;
    }
    if (block.kind === 'code') return line('Code', run(block.text));
    if (block.kind === 'quote') return line('Quote', inline(block.text));
    if (block.kind === 'callout') return line('Quote', inline(block.lines.join('\n')));
    if (block.kind === 'rule') return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="B8C4C4"/></w:pBdr></w:pPr></w:p>';
    return line('Normal', inline(block.text));
  }).join('');
  const style = (id: string, name: string, paragraph: string, text: string) => `<w:style w:type="paragraph"${id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${id}"><w:name w:val="${name}"/>${id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/>'}<w:pPr>${paragraph}</w:pPr><w:rPr>${text}</w:rPr></w:style>`;
  const level = (format: string, sign: string) => `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${sign}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="567" w:hanging="283"/></w:pPr></w:lvl>`;
  return pack({
    '[Content_Types].xml': contents([['word/document.xml', 'wordprocessingml.document.main'], ['word/styles.xml', 'wordprocessingml.styles'], ['word/numbering.xml', 'wordprocessingml.numbering']]),
    '_rels/.rels': relations([['rId1', 'officeDocument', 'word/document.xml']]),
    'word/_rels/document.xml.rels': relations([['rId1', 'styles', 'styles.xml'], ['rId2', 'numbering', 'numbering.xml'], ...links.map((url, index): [string, string, string, boolean] => [`link${index + 1}`, 'hyperlink', url, true])]),
    'word/document.xml': `<w:document xmlns:w="${OFFICE}/wordprocessingml/2006/main" xmlns:r="${OFFICE}/officeDocument/2006/relationships"><w:body>${parts}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1304" w:right="1247" w:bottom="1304" w:left="1247" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    'word/styles.xml': `<w:styles xmlns:w="${OFFICE}/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="${lang}"/></w:rPr></w:rPrDefault></w:docDefaults>${
      style('Normal', 'Normal', '<w:spacing w:after="140" w:line="276" w:lineRule="auto"/>', '')}${style('Title', 'Title', '<w:spacing w:after="240"/>', '<w:b/><w:sz w:val="40"/>')}${
      [32, 26, 24].map((size, index) => style(`Heading${index + 1}`, `heading ${index + 1}`, `<w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="${index}"/>`, `<w:b/><w:sz w:val="${size}"/>`)).join('')}${
      style('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/><w:contextualSpacing/>', '')}${style('Quote', 'Quote', '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="2BA6A6"/></w:pBdr><w:ind w:left="284"/>', '<w:color w:val="4A5A5A"/>')}${
      style('Code', 'Code', '<w:shd w:val="clear" w:color="auto" w:fill="F1F4F4"/><w:spacing w:after="140"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/>')}</w:styles>`,
    'word/numbering.xml': `<w:numbering xmlns:w="${OFFICE}/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0">${level('bullet', '•')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${level('decimal', '%1.')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${
      Array.from({ length: lists }, (_, index) => `<w:num w:numId="${index + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`
  }, TYPES.docx);
}

// #endregion

/** Il file chiesto, pronto da scaricare; null se nella risposta non c'è di che riempirlo. */
export async function makeFile(name: string, blocks: Block[]): Promise<Blob | null> {
  if (/\.docx$/i.test(name)) return blocks.length ? wordFile(blocks) : null;
  const tables = tablesOf(blocks);
  if (!tables.length) return null;
  return /\.csv$/i.test(name) ? csvFile(tables[0]) : excelFile(tables);
}