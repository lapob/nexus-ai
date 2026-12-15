/**
 * @module web/prompts
 * @description Suggerimenti dinamici della home (saluto per fascia oraria, categorie, rotazione) e comandi rapidi «/» del composer. Tutto locale: niente rete, niente dati personali.
 */
import type { IconName } from './Icon';

export interface Category { id: string; label: string; icon: IconName; prompts: string[] }

export const CATEGORIES: Category[] = [
  { id: 'write', label: 'Scrivi', icon: 'pen', prompts: [
    'Scrivi un’email cortese per spostare una riunione a giovedì',
    'Rendi più chiaro e scorrevole questo testo ',
    'Scrivi un post LinkedIn per annunciare un nuovo progetto',
    'Crea tre titoli accattivanti per un articolo su ',
    'Scrivi un messaggio di auguri originale per un collega',
    'Riscrivi con un tono più professionale '
  ] },
  { id: 'learn', label: 'Impara', icon: 'book', prompts: [
    'Spiegami come funziona la fusione nucleare in modo semplice',
    'Che differenza c’è tra machine learning e deep learning?',
    'Spiegami la relatività ristretta con un esempio quotidiano',
    'Come funziona davvero l’inflazione? Fammi un esempio con i prezzi',
    'Insegnami le basi della teoria musicale in 5 punti',
    'Perché il cielo è blu? Spiegalo come a un bambino e poi come a un fisico'
  ] },
  { id: 'code', label: 'Codice', icon: 'code', prompts: [
    'Scrivi una funzione TypeScript che deduplica un array di oggetti',
    'Spiegami come risolvere questo errore ',
    'Crea uno script PowerShell che rinomina i file di una cartella con la data',
    'Scrivi una query SQL per i 10 clienti con più ordini nell’ultimo mese',
    'Suggerisci miglioramenti per questo codice ',
    'Spiegami la differenza tra async/await e Promise.then con esempi'
  ] },
  { id: 'plan', label: 'Pianifica', icon: 'calendar', prompts: [
    'Aiutami a pianificare una settimana di allenamento',
    'Organizza la mia settimana: lavoro, palestra tre volte e tempo libero',
    'Prepara un itinerario di 3 giorni a Roma con budget medio',
    'Crea un piano di studio di 4 settimane per imparare Python',
    'Pianifica una cena per 6 persone con menu e lista della spesa',
    'Dividi in attività con priorità e scadenze il progetto '
  ] },
  { id: 'analyze', label: 'Analizza', icon: 'chart', prompts: [
    'Quali sono le novità tecnologiche di questa settimana?',
    'Confronta pro e contro di lavorare da remoto',
    'Analizza punti di forza e debolezze dell’idea ',
    'Riassumi i punti chiave del testo ',
    'Quali domande dovrei fare prima di comprare un’auto usata?',
    'Confronta tre modi per risparmiare sulla bolletta della luce'
  ] }
];

/** Saluto per fascia oraria: la home cambia nel corso della giornata. */
export function greeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 5) return 'Ancora sveglio?';
  if (hour < 12) return 'Buongiorno.';
  if (hour < 18) return 'Buon pomeriggio.';
  return 'Buonasera.';
}

/** Estrazione casuale senza ripetizioni (Fisher–Yates parziale). */
export function sample<T>(items: readonly T[], count: number, random = Math.random): T[] {
  const pool = [...items];
  const picked: T[] = [];
  while (pool.length && picked.length < count) picked.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
  return picked;
}

/** Suggerimenti misti: uno per categoria diversa, in ordine casuale. */
export function mixedSuggestions(count = 4, random = Math.random): Array<{ text: string; icon: IconName }> {
  return sample(CATEGORIES, count, random).map((category) => ({ text: sample(category.prompts, 1, random)[0], icon: category.icon }));
}

/** Un prompt che finisce con uno spazio va completato (testo da incollare o tema): va nel composer invece di partire. */
export const needsInput = (prompt: string) => /\s$/.test(prompt);
