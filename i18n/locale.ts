/** Lingua del sito: i testi nascono in italiano, il dizionario della lingua scelta li sostituisce mentre si disegnano. */
let words: Readonly<Record<string, string>> | null = null;
let current = "it";

export const language = () => current;
export const translating = () => words !== null;
export function setLanguage(code: string, dictionary: Readonly<Record<string, string>> | null) { current = code; words = dictionary; }

/** Un testo nella lingua di chi guarda; `{0}`, `{1}`… sono i valori. Senza traduzione resta com'è. */
export function t(text: string, ...values: readonly string[]): string {
  const trimmed = text.trim();
  const found = words && trimmed && Object.hasOwn(words, trimmed) ? words[trimmed] : null;
  const shown = found === null ? text : found === trimmed ? text : text.replace(trimmed, () => found);
  return values.length ? shown.replace(/\{(\d)\}/g, (_, index) => values[Number(index)] ?? "") : shown;
}

/** Una data scritta come si usa in quella lingua. */
export const day = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString(current, { ...options, timeZone: "UTC" });
