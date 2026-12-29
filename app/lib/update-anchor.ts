export type SiteUpdate = { date: string; label: string; title: string; text: string; tag: "Nuovo" | "Migliorato" | "Sicurezza" };

const slug = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Ancora stabile di una novità: stessa nella pagina /novita, nel feed e nella ricerca rapida. */
export const updateAnchor = (item: SiteUpdate) => `${item.date}-${slug(item.title)}`;

/** Le due più recenti, scritte qui dalla build: chi non apre la pagina delle novità non ne scarica l'elenco intero. */
export const LATEST_UPDATES: readonly SiteUpdate[] = __NEXUS_LATEST_UPDATES__;
