/**
 * Documenti d'ufficio minimi ma veri, costruiti sul momento per provare la traduzione: formattazioni miste, tabella,
 * collegamento, immagine, formule. Nessun contenuto reale.
 */
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'src');
export const { readPart, readZip, writeZip } = await import(pathToFileURL(path.join(web, 'zip.ts')).href);

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const rels = (...items) => `${XML}<Relationships xmlns="${PKG}/relationships">${items.map(([type, target], index) => `<Relationship Id="rId${index + 1}" Type="${REL}/${type}" Target="${target}"${target.startsWith('http') ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const types = (...items) => `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${items.map(([part, type]) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`;
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function pack(parts, type) {
  const picture = Uint8Array.from(Buffer.from(PIXEL, 'base64'));
  const entries = [...parts.keys()].map((name) => ({ name, method: 0, flags: 0x800, crc: 0, size: 0, raw: new Uint8Array(0), time: 0x5b990000 }));
  // L'immagine passa così com'è: serve a provare che non si tocca.
  entries.push({ name: 'media/figura.png', method: 0, flags: 0x800, crc: 0x03010473, size: picture.length, raw: picture, time: 0x5b990000 });
  return Buffer.from(await (await writeZip(entries, parts, type)).arrayBuffer());
}

const run = (text, style = '') => `<w:r>${style ? `<w:rPr>${style}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const cell = (text) => `<w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/></w:tcPr><w:p>${run(text)}</w:p></w:tc>`;

export const docx = () => pack(new Map([
  ['[Content_Types].xml', types(['word/document.xml', 'wordprocessingml.document.main'], ['word/styles.xml', 'wordprocessingml.styles'], ['word/header1.xml', 'wordprocessingml.header'], ['word/numbering.xml', 'wordprocessingml.numbering'])],
  ['_rels/.rels', rels(['officeDocument', 'word/document.xml'])],
  ['word/_rels/document.xml.rels', rels(['styles', 'styles.xml'], ['header', 'header1.xml'], ['hyperlink', 'https://nexusnxs.com/'], ['numbering', 'numbering.xml'])],
  ['word/numbering.xml', `${XML}<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`],
  ['word/styles.xml', `${XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:lang w:val="it-IT"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style></w:styles>`],
  ['word/header1.xml', `${XML}<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p>${run('Relazione annuale')}</w:p></w:hdr>`],
  ['word/document.xml', `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run('Il viaggio')}</w:p><w:p>${run('La ')}${run('casa ', '<w:color w:val="FF0000"/>')}${run('ross', '<w:b/>')}${run('a', '<w:b/><w:lang w:val="it-IT"/>')}</w:p><w:p>${run('Costo:')}<w:r><w:tab/></w:r>${run('1.250,00')}</w:p><w:p>${run('Scrivi a ')}<w:hyperlink r:id="rId3">${run('nostro sito', '<w:u w:val="single"/>')}</w:hyperlink>${run(' oggi')}</w:p><w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4500"/><w:gridCol w:w="4500"/></w:tblGrid><w:tr>${cell('Nome')}${cell('Città')}</w:tr></w:tbl><w:p/><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:bookmarkStart w:id="1" w:name="primo"/>${run('Primo punto')}<w:bookmarkEnd w:id="1"/></w:p><w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('Indice uno')}</w:p><w:p>${run('Indice due')}<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p><w:p>${run('Ultima riga')}</w:p><w:sectPr><w:headerReference w:type="default" r:id="rId2"/></w:sectPr></w:body></w:document>`]
]), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

export const xlsx = () => pack(new Map([
  ['[Content_Types].xml', types(['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['xl/sharedStrings.xml', 'spreadsheetml.sharedStrings'], ['xl/tables/table1.xml', 'spreadsheetml.table'])],
  ['_rels/.rels', rels(['officeDocument', 'xl/workbook.xml'])],
  ['xl/_rels/workbook.xml.rels', rels(['worksheet', 'worksheets/sheet1.xml'], ['sharedStrings', 'sharedStrings.xml'])],
  ['xl/workbook.xml', `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets><sheet name="Spese" sheetId="1" r:id="rId1"/></sheets></workbook>`],
  ['xl/worksheets/_rels/sheet1.xml.rels', rels(['table', '../tables/table1.xml'])],
  ['xl/worksheets/sheet1.xml', `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>12.5</v></c></row><row r="4"><c r="B4"><f>SUM(B2:B2)*2</f><v>25</v></c></row></sheetData><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>`],
  ['xl/sharedStrings.xml', `${XML}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3"><si><t>Voce</t></si><si><t>Importo</t></si><si><t>Affitto &amp; luce</t></si></sst>`],
  ['xl/tables/table1.xml', `${XML}<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Spese" displayName="Spese" ref="A1:B2"><autoFilter ref="A1:B2"/><tableColumns count="2"><tableColumn id="1" name="Voce"/><tableColumn id="2" name="Importo"/></tableColumns></table>`]
]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const pptx = () => pack(new Map([
  ['ppt/slides/slide1.xml', `${XML}<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="${A}"><p:cSld><p:spTree><p:sp><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="it-IT" b="1"/><a:t>Prima</a:t></a:r><a:br/><a:r><a:rPr lang="it-IT"/><a:t>seconda riga</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`]
]), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const shape = (id, text) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Testo ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="it-IT"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
const canvas = (root, text, extra = '') => `${XML}<p:${root} xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${REL}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${text ? shape(2, text) : ''}</p:spTree></p:cSld>${extra}</p:${root}>`;
const MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const color = (name, value) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
const theme = `${XML}<a:theme xmlns:a="${A}" name="Prova"><a:themeElements><a:clrScheme name="Prova">${['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map((name, index) => color(name, index % 2 ? 'FFFFFF' : '203040')).join('')}</a:clrScheme><a:fontScheme name="Prova"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Prova"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="9525">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

/** Presentazione intera: due diapositive, la prima con note del relatore, dentro una sezione. */
export const deck = () => pack(new Map([
  ['[Content_Types].xml', types(['ppt/presentation.xml', 'presentationml.presentation.main'], ['ppt/slides/slide1.xml', 'presentationml.slide'], ['ppt/slides/slide2.xml', 'presentationml.slide'], ['ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout'],
    ['ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'], ['ppt/notesMasters/notesMaster1.xml', 'presentationml.notesMaster'], ['ppt/notesSlides/notesSlide1.xml', 'presentationml.notesSlide'], ['ppt/theme/theme1.xml', 'theme'], ['ppt/theme/theme2.xml', 'theme'])],
  ['_rels/.rels', rels(['officeDocument', 'ppt/presentation.xml'])],
  ['ppt/_rels/presentation.xml.rels', rels(['slideMaster', 'slideMasters/slideMaster1.xml'], ['slide', 'slides/slide1.xml'], ['slide', 'slides/slide2.xml'], ['notesMaster', 'notesMasters/notesMaster1.xml'])],
  ['ppt/presentation.xml', `${XML}<p:presentation xmlns:p="${P}" xmlns:a="${A}" xmlns:r="${REL}"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId4"/></p:notesMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="Inizio" id="{6F1B3C52-3D0A-4F52-9D0E-0A3B0E5B1C11}"><p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="257"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>`],
  ['ppt/slides/slide1.xml', canvas('sld', 'Benvenuti')], ['ppt/slides/_rels/slide1.xml.rels', rels(['slideLayout', '../slideLayouts/slideLayout1.xml'], ['notesSlide', '../notesSlides/notesSlide1.xml'])],
  ['ppt/slides/slide2.xml', canvas('sld', '2026')], ['ppt/slides/_rels/slide2.xml.rels', rels(['slideLayout', '../slideLayouts/slideLayout1.xml'])],
  ['ppt/notesSlides/notesSlide1.xml', canvas('notes', 'Parlare piano')], ['ppt/notesSlides/_rels/notesSlide1.xml.rels', rels(['notesMaster', '../notesMasters/notesMaster1.xml'], ['slide', '../slides/slide1.xml'])],
  ['ppt/slideLayouts/slideLayout1.xml', canvas('sldLayout', '')], ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels(['slideMaster', '../slideMasters/slideMaster1.xml'])],
  ['ppt/slideMasters/slideMaster1.xml', canvas('sldMaster', '', `${MAP}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>`)], ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels(['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml'])],
  ['ppt/notesMasters/notesMaster1.xml', canvas('notesMaster', '', MAP)], ['ppt/notesMasters/_rels/notesMaster1.xml.rels', rels(['theme', '../theme/theme2.xml'])],
  ['ppt/theme/theme1.xml', theme], ['ppt/theme/theme2.xml', theme]
]), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');

export const odt = () => pack(new Map([
  ['mimetype', 'application/vnd.oasis.opendocument.text'],
  ['content.xml', `${XML}<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:h text:outline-level="1">Titolo</text:h><text:p>Una <text:span text:style-name="T1">parola</text:span> forte</text:p></office:text></office:body></office:document-content>`]
]), 'application/vnd.oasis.opendocument.text');
