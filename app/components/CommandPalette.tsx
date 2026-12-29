"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowDownToLine, Code2, CornerDownLeft, FileText, Gauge, House, Monitor, Rss, Search, ShieldCheck, Sparkles, X } from "lucide-react";
import { LATEST_UPDATES, updateAnchor, type SiteUpdate } from "../lib/update-anchor";

type Entry = { href: string; label: string; hint: string; Icon: typeof House; keys?: string };
type Group = { title: string; entries: readonly Entry[] };

/** Le prime sei compaiono subito, su due colonne; le altre si trovano scrivendo. */
const PAGES: readonly Entry[] = [
  { href: "https://github.com/lapob/nexus-ai", label: "Codice sorgente", hint: "Per creare la tua AI", Icon: Code2, keys: "github open source ai chat prova assistente installa" },
  { href: "/desktop", label: "App per PC", hint: "NexusNXS per Windows", Icon: Monitor, keys: "windows desktop computer foto" },
  { href: "/downloads", label: "Download", hint: "Versioni e impronte", Icon: ArrowDownToLine, keys: "scarica installa release verificate" },
  { href: "/novita", label: "Novità", hint: "Cosa è cambiato", Icon: Sparkles, keys: "news aggiornamenti changelog nuovo" },
  { href: "/misure", label: "Misure", hint: "Velocità e prove", Icon: Gauge, keys: "numeri benchmark esame disponibilità" },
  { href: "/status", label: "Stato dei servizi", hint: "Storico a 90 giorni", Icon: Activity, keys: "online uptime funziona disponibilità" },
  { href: "/security", label: "Trust Center", hint: "Come proteggiamo il servizio", Icon: ShieldCheck, keys: "sicurezza vulnerabilità protezione" },
  { href: "/privacy", label: "Privacy", hint: "Quali dati e perché", Icon: FileText, keys: "gdpr informativa" },
  { href: "/terms", label: "Termini d’uso", hint: "Condizioni del servizio", Icon: FileText, keys: "condizioni" },
  { href: "/", label: "Home", hint: "Panoramica", Icon: House, keys: "inizio" },
  { href: "/novita/feed.xml", label: "Feed delle novità", hint: "Per il tuo lettore RSS", Icon: Rss, keys: "atom segui iscriviti" },
];
const QUICK = 6;

const fold = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const asEntry = (item: SiteUpdate): Entry => ({ href: `/novita#${updateAnchor(item)}`, label: item.title, hint: item.label.replace(/ \d{4}$/, ""), Icon: Sparkles });
const START: readonly Group[] = [
  { title: "Pagine", entries: PAGES.slice(0, QUICK) },
  { title: "Ultime novità", entries: LATEST_UPDATES.map(asEntry) },
];

/** Trova chi contiene tutte le parole scritte; prima i titoli che iniziano così. */
function search(typed: string, all: readonly SiteUpdate[]): readonly Group[] {
  const words = fold(typed).split(/\s+/).filter(Boolean);
  if (!words.length) return START;
  const has = (text: string) => { const folded = fold(text); return words.every((word) => folded.includes(word)); };
  const rank = (label: string) => fold(label).startsWith(words[0]) ? 0 : has(label) ? 1 : 2;
  const pages = PAGES.filter((item) => has(`${item.label} ${item.hint} ${item.keys}`)).sort((a, b) => rank(a.label) - rank(b.label)).slice(0, 4);
  const updates = all.filter((item) => has(`${item.title} ${item.text}`)).sort((a, b) => rank(a.title) - rank(b.title)).slice(0, 3).map(asEntry);
  return [{ title: "Pagine", entries: pages }, { title: "Novità", entries: updates }].filter((group) => group.entries.length);
}

/** Ricerca del sito: Ctrl/⌘+K o “/” da tastiera, Cerca nell’intestazione e nel menu del telefono. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [all, setAll] = useState(LATEST_UPDATES);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  // Prima del disegno: il pulsante risponde già, e un tocco in quell'attimo non deve andare perso.
  useLayoutEffect(() => {
    const show = () => {
      if (!field.current) returnFocus.current = document.activeElement as HTMLElement | null;
      setQuery(""); setActive(0); setOpen(true);
    };
    const onKey = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement | null)?.closest("input, textarea, [contenteditable='true']");
      if ((event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) || (event.key === "/" && !typing)) { event.preventDefault(); show(); }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("nexus:palette", show);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("nexus:palette", show); };
  }, []);

  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    // L'elenco completo arriva mentre si scrive la prima lettera.
    import("../lib/site-updates").then((module) => setAll(module.SITE_UPDATES), () => {});
    // Android: il gesto Indietro chiude la ricerca invece di lasciare la pagina.
    const Watcher = (window as unknown as { CloseWatcher?: new () => EventTarget & { destroy(): void } }).CloseWatcher;
    const watcher = Watcher && window.matchMedia("(any-pointer: coarse)").matches ? new Watcher() : null;
    watcher?.addEventListener("close", () => setOpen(false));
    return () => { watcher?.destroy(); returnFocus.current?.focus?.({ preventScroll: true }); };
  }, [open]);

  const typed = query.trim();
  const groups = useMemo(() => search(typed, all), [typed, all]);
  const results = useMemo(() => groups.flatMap((group) => group.entries), [groups]);
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [active, groups]);

  if (!open) return null;
  const last = results.length - 1;
  /** All'inizio le pagine sono su due colonne: su e giù saltano di riga, destra e sinistra cambiano colonna. */
  const step = (key: string) => {
    const tiles = !typed && active < QUICK;
    if (last < 0) return null;
    if (key === "ArrowDown") return tiles ? Math.min(active + 2, QUICK) : active === last ? 0 : active + 1;
    if (key === "ArrowUp") return !typed && active === QUICK ? QUICK - 2 : tiles && active > 1 ? active - 2 : tiles || active === 0 ? last : active - 1;
    if (!tiles) return null;
    return key === "ArrowRight" ? Math.min(active + 1, QUICK - 1) : key === "ArrowLeft" ? Math.max(active - 1, 0) : null;
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const next = step(event.key);
    if (next !== null) { event.preventDefault(); setActive(next); }
    else if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
    else if (event.key === "Enter" && results[active]) { event.preventDefault(); setOpen(false); window.location.assign(results[active].href); }
    else if (event.key === "Tab") event.preventDefault();
  };

  return <div className="nxs-palette" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
    <div role="dialog" aria-modal="true" aria-label="Cerca nel sito">
      <div className="nxs-palette__field">
        <Search size={18} aria-hidden="true" />
        <input ref={field} value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKeyDown} placeholder="Cerca nel sito" aria-label="Cerca nel sito" enterKeyHint="go"
          role="combobox" aria-expanded="true" aria-controls="nxs-palette-list" aria-activedescendant={`nxs-palette-${active}`} autoComplete="off" spellCheck={false} />
        <button type="button" onClick={() => setOpen(false)} aria-label="Chiudi la ricerca"><X size={16} aria-hidden="true" /></button>
      </div>
      <div ref={list} id="nxs-palette-list" className="nxs-palette__list" role="listbox" aria-label="Risultati" data-start={!typed || undefined}>
        {!results.length && <p role="status">Nessun risultato</p>}
        {groups.map(({ title, entries }) => <div key={title} role="group" aria-label={title}>
          <p aria-hidden="true">{title}</p>
          {entries.map((entry) => {
            const { href, label, hint, Icon } = entry, index = results.indexOf(entry);
            return <a key={href} id={`nxs-palette-${index}`} role="option" aria-selected={index === active} href={href} tabIndex={-1} onClick={() => setOpen(false)} onMouseMove={() => setActive(index)}>
              <Icon size={17} aria-hidden="true" /><strong>{label}</strong><span>{hint}</span><CornerDownLeft size={14} aria-hidden="true" />
            </a>;
          })}
        </div>)}
      </div>
    </div>
  </div>;
}
