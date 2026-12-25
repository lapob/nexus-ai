/**
 * @module web/slash-commands
 * @description Comandi rapidi «/» del composer. Modulo a parte, precaricato a browser libero (o al primo «/»): fuori dal
 * modulo d'ingresso.
 */
import type { IconName } from './Icon';

/** `opens`: il comando apre un pannello invece di scrivere nel messaggio. */
export interface SlashCommand { command: string; label: string; icon: IconName; template: string; opens?: 'translate' }

export const SLASH_COMMANDS: SlashCommand[] = [
  { command: 'immagine', label: 'Crea un’immagine (descrivila anche in italiano)', icon: 'image', template: '/immagine ' },
  { command: 'riassumi', label: 'Riassumi in punti chiave', icon: 'list', template: 'Riassumi in punti chiave, con una sintesi finale, ' },
  { command: 'traduci', label: 'Traduci in inglese (o indica la lingua)', icon: 'translate', template: 'Traduci in inglese, mantenendo tono e formattazione, ' },
  { command: 'documento', label: 'Traduci un documento con la stessa impaginazione', icon: 'translate', template: '', opens: 'translate' },
  { command: 'spiega', label: 'Spiega in modo semplice', icon: 'bulb', template: 'Spiegami in modo semplice e con un esempio concreto ' },
  { command: 'migliora', label: 'Migliora un testo', icon: 'wand', template: 'Migliora, mostrando solo la versione finale, questo testo ' },
  { command: 'codice', label: 'Scrivi o correggi codice', icon: 'code', template: 'Scrivi codice pulito e commentato per ' },
  { command: 'email', label: 'Scrivi un’email', icon: 'mail', template: 'Scrivi un’email breve e cortese per ' },
  { command: 'piano', label: 'Crea un piano passo passo', icon: 'calendar', template: 'Crea un piano passo passo, con priorità e tempi stimati, per ' },
  { command: 'confronta', label: 'Confronta pro e contro', icon: 'scale', template: 'Confronta pro e contro, con una raccomandazione motivata, di ' },
  { command: 'quiz', label: 'Mettimi alla prova con un quiz', icon: 'quiz', template: 'Fammi un quiz di 5 domande a risposta multipla, una alla volta, su ' },
  { command: 'web', label: 'Cerca sul web con fonti', icon: 'globe', template: 'Cerca sul web informazioni aggiornate, con fonti, su ' },
  { command: 'fonti', label: 'Confronta cosa dicono fonti diverse', icon: 'scale', template: 'Cerca sul web e confronta cosa dicono fonti diverse, indicando dove concordano e dove no, su ' }
];

/** Comandi che corrispondono a «/parola» all'inizio della bozza (null se la bozza non è un comando). */
export function matchSlash(draft: string): SlashCommand[] | null {
  const match = /^\/([\p{L}-]*)$/u.exec(draft);
  if (!match) return null;
  const query = match[1].toLocaleLowerCase('it');
  // Prima il nome del comando; la descrizione solo se nessun nome corrisponde e la parola è lunga (es. «/inglese» → traduci).
  const byName = SLASH_COMMANDS.filter((item) => item.command.startsWith(query));
  return byName.length || query.length < 3 ? byName : SLASH_COMMANDS.filter((item) => item.label.toLocaleLowerCase('it').includes(query));
}
