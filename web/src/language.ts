/**
 * @module web/language
 * @description Quale lingua mostrare: quella del dispositivo, quella scelta a mano, oppure l'inglese se la sua non c'è.
 */
import { dictionaries } from 'virtual:dictionaries';

const KEY = 'nxs.language';
/** Varianti che cambiano il dizionario; per le altre basta la prima parte del codice. */
const SAME: Record<string, string> = { no: 'nb', nn: 'nb', iw: 'he', in: 'id', tl: 'fil', bs: 'hr', sh: 'sr', 'zh-tw': 'zh-Hant', 'zh-hk': 'zh-Hant', 'zh-mo': 'zh-Hant', 'pt-br': 'pt-BR' };

export const INTERFACE_LANGUAGES = ['it', ...Object.keys(dictionaries)];

export function pickLanguage(wanted: readonly string[]): string {
  for (const raw of wanted) {
    const code = raw.toLowerCase(), first = code.split('-')[0];
    const found = /^zh-hant/.test(code) ? 'zh-Hant' : SAME[code] ?? SAME[first] ?? first;
    if (INTERFACE_LANGUAGES.includes(found)) return found;
  }
  return 'en';
}

export const chosenLanguage = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
/** Si applica ricaricando: ogni testo nasce già nella lingua giusta. */
export function chooseLanguage(code: string) {
  try { if (code) localStorage.setItem(KEY, code); else localStorage.removeItem(KEY); } catch { return; }
  location.reload();
}
