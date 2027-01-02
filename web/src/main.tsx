/**
 * @module web/main
 * @description Ingresso della web app: prima la lingua del dispositivo, poi tutto il resto. Si scarica solo il dizionario
 * che serve, insieme all'app; l'italiano è già nei testi.
 */
import { dictionaries } from 'virtual:dictionaries';
import { chosenLanguage, pickLanguage } from './language';
import { setLanguage } from './locale';

const code = pickLanguage([chosenLanguage(), ...(navigator.languages ?? [navigator.language])].filter(Boolean));
const page = (used: string) => { document.documentElement.lang = used; document.documentElement.dir = /^(?:ar|he|fa|ur)$/.test(used) ? 'rtl' : 'ltr'; };
page(code);
const words = code === 'it' ? null : dictionaries[code]().then((module) => module.default, () => null);
void Promise.resolve(words).then((found) => { setLanguage(code, found); if (!found) page('it'); return import('./start'); });
