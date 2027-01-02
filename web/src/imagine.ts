/**
 * @module web/imagine
 * @description Generazione immagini nella chat: riconosce la richiesta (comando o linguaggio naturale), sceglie il
 * formato e conserva le immagini create solo su questo dispositivo (IndexedDB, mai nel localStorage della cronologia).
 */

export type ImageSize = '1024x1024' | '1024x1536' | '1536x1024' | '768x768';
export interface ImageRequest { prompt: string; size: ImageSize }

const COMMAND = /^\/(?:immagine|img|image|imagine|disegna)\b\s*/i;
// Verbo + (articolo) + oggetto visivo all'inizio della frase, in italiano o inglese.
const VERB = String.raw`(?:genera(?:mi|re)?|crea(?:mi|re)?|disegna(?:mi|re)?|fammi|fai(?:mi)?|fare|realizza(?:mi|re)?|produci(?:mi)?|illustra(?:mi)?|dipingi(?:mi)?|mostrami|voglio|vorrei|generate|create|draw|paint|make(?:\s+me)?|render|design)`;
const OBJECT = String.raw`(?:immagin[ei]|foto(?:grafi[ae])?|illustrazion[ei]|disegn[oi]|dipint[oi]|ritratt[oi]|poster|locandin[ae]|copertin[ae]|sfondo|wallpaper|logo|icona|render|artwork|image|picture|photo|illustration|drawing|painting|portrait)`;
const INTENT = new RegExp(String.raw`^(?:per\s+favore\s+|please\s+|puoi\s+|potresti\s+|can\s+you\s+|could\s+you\s+)?${VERB}\s+(?:(?:un['’]|l['’]|una|uno|un|la|il|lo|delle|degli|dei|an?|the|some|me\s+an?)\s*)?(?:\w+\s+){0,2}?${OBJECT}\b[\s,:.-]*(?:(?:di|del|della|dello|dei|delle|degli|con|che\s+raffigura|che\s+mostra|raffigurante|of|with|showing)\s+)?`, 'i');
// Verbi che chiedono già un'immagine anche senza nominarla ("disegnami un gatto").
const DRAW = /^(?:per\s+favore\s+|please\s+)?(?:disegna(?:mi)?|dipingi(?:mi)?|draw|paint|sketch)\s+\S/i;
// Domande e analisi di immagini esistenti: non sono richieste di generazione.
const NOT_GENERATION = /^(?:come|perch[eé]|cosa|quale|quali|chi|dove|quando|spiega|analizza|descrivi|leggi|how|why|what|which|who|where|when|explain|analy[sz]e|describe)\b/i;
// Diagrammi, grafici e formati di codice li prepara meglio la chat (Mermaid, SVG, HTML).
const BETTER_AS_TEXT = /\b(?:schem[ai]|diagramm[ai]|grafic[oi]|tabell[ae]|flowchart|diagram|chart|graph|table|mermaid|svg|html|css|codice|code|ascii)\b/i;

// Le altre lingue: «dibuja un gato», «erstelle ein Bild von…», «猫の絵を描いて». Comando all'inizio e oggetto visivo poco dopo, o solo il verbo del disegnare.
const WORLD_DRAW = /^[\s¿¡]*(?:por favor,?\s+|bitte\s+|s['’]il te plaît,?\s+|пожалуйста,?\s+|будь ласка,?\s+)?(?:dib[uú]ja(?:me)?|dessine(?:-moi)?|zeichne|male?|desenh[ae]|teken|schilder|narysuj|namaluj|нарисуй|намалюй|rita|tegn|piirrä|nakresli|rajzolj|desenează|nacrtaj|нацртај|нарисувай|ζωγράφισε|gambar(?:kan)?|vẽ|ارسم|צייר|نقاشی کن)(?![\p{L}\p{M}])\s+\S/iu;
const WORLD_IMAGE = new RegExp(String.raw`^[\s¿¡]*(?:por favor,?\s+|bitte\s+|пожалуйста,?\s+)?(?:${'crea(?:me)?|genera(?:me)?|haz(?:me)?|créer?|crée|génère|fais(?:-moi)?|erstelle?|erzeuge|generiere|mach(?:e)?|cri[ae]|ger[ae]|faça|maak|genereer|stwórz|wygeneruj|zrób|создай|сгенерируй|сделай|створи|згенеруй|зроби|skapa|lag|luo|vytvoř|vytvor|készíts|creează|napravi|създай|δημιούργησε|buat(?:kan)?|tạo|أنشئ|اصنع|צור|بساز'})(?![\p{L}\p{M}])[^.?!]{0,24}?(?<![\p{L}])(?:${'imagen|foto\\p{L}*|ilustraci[oó]n|dibujo|image|photo|illustration|dessin|bild|grafik|imagem|ilustração|desenho|afbeelding|plaatje|tekening|obraz(?:ek)?|zdjęcie|картинк\\p{L}*|изображени\\p{L}*|рисунок|зображення|малюнок|poster|logo|bilde|kuva|obrázok|kép|imagine|sliku|картина|εικόνα|gambar|hình ảnh|bức ảnh|صورة|תמונה|تصویر'})(?![\p{L}\p{M}])[\s\S]*\S`, 'iu');
// Dove il verbo sta in fondo: giapponese, cinese, coreano, hindi, turco.
const WORLD_IMAGE_LAST = /(?:描いて|(?:絵|画像|イラスト|写真)を?(?:作|生成|作成)|画(?:一|个|個|张|張|幅|只|隻)|(?:生成|制作|製作|创建|創建).{0,24}(?:图片|圖片|图像|圖像|插画|插畫|海报|海報)|그려\s?(?:줘|주세요)|(?:이미지|그림|사진).{0,6}(?:만들|생성)|(?:चित्र|तस्वीर|इमेज).{0,6}बना|(?:resmi?|görsel\p{L}*)\s+(?:çiz|oluştur|yap)|çiz\s*$)/iu;
const worldImage = (text: string) => text.length <= 400 && !/[?？؟]\s*$/u.test(text) && (WORLD_DRAW.test(text) || WORLD_IMAGE.test(text) || WORLD_IMAGE_LAST.test(text));

/** Formato dalle parole della richiesta: verticale, orizzontale o quadrato (predefinito). */
export function sizeFor(text: string): ImageSize {
  if (/\b(?:verticale|ritratto|portrait|vertical|story|storie|9:16|2:3|telefono|smartphone|poster|locandina)\b/i.test(text)) return '1024x1536';
  if (/\b(?:orizzontale|panoram\w*|landscape|horizontal|widescreen|16:9|3:2|sfondo\s+desktop|desktop|banner|copertina|cover|header)\b/i.test(text)) return '1536x1024';
  return '1024x1024';
}

/**
 * Riconosce una richiesta di immagine. `/immagine …` è sempre una richiesta; in linguaggio naturale serve
 * verbo + oggetto visivo all'inizio ("genera un'immagine di…", "disegnami un gatto…", "create a logo…").
 */
export function parseImageRequest(raw: string): ImageRequest | null {
  const text = raw.trim();
  if (!text || text.length > 2_000) return null;
  const command = text.match(COMMAND);
  if (command) {
    const prompt = text.slice(command[0].length).trim();
    return prompt ? { prompt, size: sizeFor(prompt) } : null;
  }
  if (NOT_GENERATION.test(text) || BETTER_AS_TEXT.test(text) || text.includes('```')) return null;
  if (DRAW.test(text)) return { prompt: text, size: sizeFor(text) };
  const intent = text.match(INTENT);
  if (!intent) return worldImage(text) ? { prompt: text, size: sizeFor(text) } : null;
  const rest = text.slice(intent[0].length).trim();
  // Senza soggetto ("crea un'immagine") si passa alla chat, che chiede cosa disegnare.
  if (rest.split(/\s+/).filter(Boolean).length < 1) return null;
  return { prompt: text, size: sizeFor(text) };
}

export interface ImageEdit { kind: 'edit' | 'upscale'; instruction: string }

const EDIT_COMMAND = /^\/(?:modifica|edit)\b\s*/i;
const UPSCALE_COMMAND = /^\/(?:[24]k|upscale|ingrandisci)\b\s*/i;
// Ingrandimento: "ingrandiscila in 4K", "portala in alta risoluzione", "upscale it", "in 4K".
const UPSCALE = /^(?:(?:ora|adesso|e|poi|puoi|potresti|per\s+favore)\s+)*(?:ingrandisci(?:la|lo|mela|melo)?|porta(?:la|lo)|aumenta(?:ne)?\s+la\s+risoluzione|rendila\s+(?:pi[uù]\s+)?(?:nitida|definita|grande)|upscale|enlarge|make\s+it\s+(?:bigger|sharper))\b|^(?:in\s+)?(?:2k|4k|alta\s+risoluzione|hd)[\s.!]*$/i;
// Modifica della precedente: imperativo con pronome o verbo di ritocco all'inizio della frase.
const EDIT = /^(?:(?:ora|adesso|e|poi|puoi|potresti|per\s+favore)\s+)*(?:rendi(?:la|lo|mela|melo)|fa(?:lla|llo|mmela|mmelo)|trasforma(?:la|lo)|modifica(?:la|lo)|ritocca(?:la|lo)|colora(?:la|lo)|cambia(?:le|gli)?|togli(?:le|gli)?|rimuovi|aggiungi(?:le|gli)?|metti(?:le|gli)?|sostituisci|make\s+it|turn\s+it|change|add|remove|replace|put)\b/i;

/**
 * Riconosce una modifica dell'immagine appena creata ("rendila notturna", "ingrandiscila in 4K", "/modifica …").
 * Va usata solo quando l'ultimo messaggio dell'assistente è un'immagine completata.
 */
export function parseImageEdit(raw: string): ImageEdit | null {
  const text = raw.trim();
  if (!text || text.length > 600 || text.includes('```')) return null;
  if (UPSCALE_COMMAND.test(text)) return { kind: 'upscale', instruction: text.replace(UPSCALE_COMMAND, '').trim() };
  const command = text.match(EDIT_COMMAND);
  if (command) { const instruction = text.slice(command[0].length).trim(); return instruction ? { kind: 'edit', instruction } : null; }
  if (NOT_GENERATION.test(text) || (/\?\s*$/.test(text) && !/^(?:puoi|potresti)\b/i.test(text))) return null;
  if (UPSCALE.test(text) && !/\b(?:e|and)\s+(?:rendi|fa|metti|aggiungi|cambia|togli)/i.test(text)) return { kind: 'upscale', instruction: text };
  if (EDIT.test(text)) return { kind: 'edit', instruction: text };
  return null;
}

// #region Archivio locale

const DB_NAME = 'nxs-images';
const STORE = 'images';
let opening: Promise<IDBDatabase> | null = null;

function database(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => { opening = null; throw error; });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise<T>((resolve, reject) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const urls = new Map<string, string>();

/** Salva l'immagine; se l'archivio non è disponibile resta solo in memoria per questa sessione. */
export async function saveImage(id: string, blob: Blob): Promise<string> {
  const url = URL.createObjectURL(blob);
  urls.set(id, url);
  try { await run('readwrite', (store) => store.put(blob, id)); } catch { /* sessione privata o spazio esaurito */ }
  return url;
}

/** URL locale dell'immagine (null se è stata cancellata o creata su un altro dispositivo). */
export async function imageUrl(id: string): Promise<string | null> {
  const cached = urls.get(id);
  if (cached) return cached;
  try {
    const blob = await run<Blob | undefined>('readonly', (store) => store.get(id) as IDBRequest<Blob | undefined>);
    if (!(blob instanceof Blob)) return null;
    const url = URL.createObjectURL(blob);
    urls.set(id, url);
    return url;
  } catch { return null; }
}

/** File originale dell'immagine, per modificarla o ingrandirla. */
export async function imageBlob(id: string): Promise<Blob | null> {
  try {
    const blob = await run<Blob | undefined>('readonly', (store) => store.get(id) as IDBRequest<Blob | undefined>);
    if (blob instanceof Blob) return blob;
  } catch { /* archivio non disponibile: si prova con la copia in memoria */ }
  const url = urls.get(id);
  if (!url) return null;
  try { return await (await fetch(url)).blob(); } catch { return null; }
}

export async function deleteImages(ids: string[]): Promise<void> {
  for (const id of ids) { const url = urls.get(id); if (url) URL.revokeObjectURL(url); urls.delete(id); }
  try { await Promise.all(ids.map((id) => run('readwrite', (store) => store.delete(id)))); } catch { /* niente da cancellare */ }
}

export async function clearImages(): Promise<void> {
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  try { await run('readwrite', (store) => store.clear()); } catch { /* archivio assente */ }
}

// #endregion
