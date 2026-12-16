import { SITE_UPDATES } from "./site-updates";

export const UPDATES_FEED_PATH = "/novita/feed.xml";
const ORIGIN = "https://nexusnxs.com";
const escape = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const slug = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Feed Atom delle novità: stessa fonte della pagina /novita, nessun dato personale. */
export function updatesFeed(): string {
  const stamp = (date: string) => `${date}T09:00:00Z`;
  const entries = SITE_UPDATES.map((item) => `<entry><id>${ORIGIN}/novita#${item.date}-${slug(item.title)}</id><title>${escape(item.title)}</title><updated>${stamp(item.date)}</updated><link href="${ORIGIN}/novita"/><category term="${escape(item.tag)}"/><summary>${escape(item.text)}</summary></entry>`).join("");
  return `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom" xml:lang="it"><id>${ORIGIN}/novita</id><title>Novità di NexusNXS</title><subtitle>Le funzioni nuove di NexusNXS AI.</subtitle><link rel="self" href="${ORIGIN}${UPDATES_FEED_PATH}"/><link href="${ORIGIN}/novita"/><updated>${stamp(SITE_UPDATES[0].date)}</updated><author><name>NexusNXS</name></author>${entries}</feed>`;
}
