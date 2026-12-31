/**
 * @module web/drawing
 * @description A volte la risposta giusta è un'immagine o un file: il modello lo scrive in una riga riservata e qui si riconosce, così
 * lo si crea davvero. Quelle righe non si leggono mai nella chat.
 */
const DRAWING = /\[\[\s*immagine\s*:\s*([\s\S]{3,1500}?)\s*\]\]/i;
const FILES = /\s*\[\[\s*file\s*:\s*([^\]\n]{1,80}?\.(?:xlsx|docx|csv))\s*\]\]/gi;

/** Descrizione dell'immagine chiesta dal modello, o vuoto. */
export const drawingIn = (text: string) => DRAWING.exec(text)?.[1].replace(/\s+/g, ' ') ?? '';

/** I nomi dei file da consegnare, senza caratteri che un disco rifiuterebbe. */
export const filesIn = (text: string) => [...new Set([...text.matchAll(FILES)].map((match) => match[1].replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^[.\s-]+/, '')))].slice(0, 4);

const WANTED: Array<[ending: string, asked: RegExp]> = [
  ['docx', /(?:\b(?:in|un|come|formato|file|documento|foglio|a) (?:documento |file |formato )?(?:di )?word\b|\.?\bdocx\b)/i],
  ['xlsx', /(?:\b(?:in|un|come|formato|file|foglio|tabella|a) (?:foglio |file |formato )?(?:di )?excel\b|\bxlsx\b)/i],
  ['csv', /(?:\b(?:in|un|come|formato|file|a) (?:file |formato )?csv\b)/i]
];
const MAKE = /(?<!\p{L})(?:fa(?:mmi|i|rmi|re)|crea(?:mi|re)?|cre[ai]|prepara(?:mi|re)?|prepari|scriv(?:i|imi|imela|imelo|ere)|genera(?:mi|re)?|serve|servirebbe|vorrei|voglio|mett(?:i|ila|ilo|imela|imelo)|da(?:mmi|mmela|mmelo)|esporta(?:mi)?|trasforma(?:lo|la)?|make|create|write|prepare|export|need|want)(?!\p{L})/iu;

/** Il file chiesto, quando il modello ha scritto il contenuto ma ha dimenticato di consegnarlo. */
export function missingFile(request: string, text: string): string[] {
  const ending = request.length < 600 && !/^\s*(?:come|how)(?!\p{L})/iu.test(request) && MAKE.test(request) ? WANTED.find(([, asked]) => asked.test(request))?.[0] : undefined;
  if (!ending || /^```/m.test(text) || !(ending === 'docx' ? text.length > 240 : /^\s*\|?.*\|.*\n\s*\|?\s*:?-{2,}/m.test(text))) return [];
  const title = /^#{1,3}\s+(.{3,60})$/m.exec(text)?.[1] ?? /\*\*Oggetto:?\**\s*:?\s*([^*\n]{3,60})/i.exec(text)?.[1] ?? '';
  return [`${title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').split('-').filter(Boolean).slice(0, 5).join('-') || (ending === 'docx' ? 'documento' : 'tabella')}.${ending}`];
}

/** Il testo senza quelle righe, anche mentre stanno ancora arrivando. */
export const withoutOrders = (text: string) => text.replace(FILES, '').replace(/\s*\[\[\s*immagine\s*:[\s\S]*$/i, '').replace(/\s*\[\[\s*file\s*:[^\]\n]*\]?$/i, '').replace(/\s*\[\[?\s*(?:[imagnefl]{0,8}\s*:?)$/i, '');