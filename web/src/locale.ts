/**
 * @module web/locale
 * @description La lingua dell'interfaccia. Nei sorgenti i testi restano in italiano: la compilazione li avvolge in `t(…)`
 * (web/i18n/plugin.mjs) e qui prendono la lingua del dispositivo.
 */
import type { ReactNode } from 'react';

export type Dictionary = { ui: string[]; server: Record<string, string> };

/** Codice BCP 47 della lingua in uso: vale anche per date, numeri e unità. */
export let lang = 'it';
let words: Dictionary | null = null;

export function setLanguage(code: string, dictionary: Dictionary | null) { lang = dictionary ? code : 'it'; words = dictionary; }

const shown = (value: unknown) => (value === null || value === undefined || typeof value === 'boolean' ? '' : String(value));
const fill = (text: string, args: unknown[]) => text.replace(/\{(\d+)\}/g, (_, index) => shown(args[Number(index)]));

/** Testo dell'interfaccia: `index` è il suo posto nel dizionario, `text` l'originale italiano. */
export function t(index: number, text: string, args?: unknown[]): string {
  const found = words?.ui[index] ?? text;
  return args ? fill(found, args) : found;
}

/** Come `t`, dentro JSX: tra le parole può esserci anche un elemento. */
export function tx(index: number, text: string, args: unknown[]): ReactNode {
  if (!args.some((value) => value !== null && typeof value === 'object')) return t(index, text, args);
  return t(index, text).split(/\{(\d+)\}/g).map((part, at) => (at % 2 ? args[Number(part)] as ReactNode : part));
}

/** Messaggi che arrivano dal servizio, scritti in italiano: si riconoscono dal testo, numeri a parte. */
export function say(text: string): string {
  if (!words) return text;
  const numbers: string[] = [];
  const key = text.replace(/\d+/g, (value) => `{${numbers.push(value) - 1}}`);
  return words.server[text] ?? (words.server[key] ? fill(words.server[key], numbers) : text);
}