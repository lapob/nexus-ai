"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, ArrowDownToLine, BrainCircuit, CornerDownLeft, FileText, House, MessageCircle, Monitor, Rss, Search, ShieldCheck, Sparkles } from "lucide-react";
import { SITE_UPDATES, updateAnchor } from "../lib/site-updates";

const DESTINATIONS = [
  { href: "https://ai.nexusnxs.com", label: "Apri NexusNXS AI", hint: "Chat nel browser", Icon: BrainCircuit, keys: "ai chat prova assistente" },
  { href: "/novita", label: "Novità", hint: "Cosa è cambiato di recente", Icon: Sparkles, keys: "news aggiornamenti changelog nuovo" },
  { href: "/novita/feed.xml", label: "Feed delle novità", hint: "Per il tuo lettore RSS/Atom", Icon: Rss, keys: "rss atom feed segui iscriviti" },
  { href: "/", label: "Home", hint: "Panoramica di NexusNXS", Icon: House, keys: "inizio home" },
  { href: "/desktop", label: "NexusNXS per PC", hint: "L’app per Windows", Icon: Monitor, keys: "windows desktop computer app" },
  { href: "/downloads", label: "Download", hint: "Versioni e impronte verificate", Icon: ArrowDownToLine, keys: "scarica installa release" },
  { href: "/status", label: "Stato dei servizi", hint: "Disponibilità e storico a 90 giorni", Icon: Activity, keys: "online uptime funziona stato" },
  { href: "/misure", label: "Misure", hint: "Velocità, prove superate e disponibilità", Icon: Activity, keys: "numeri velocita benchmark esame prove" },
  { href: "/security", label: "Trust Center", hint: "Come proteggiamo il servizio", Icon: ShieldCheck, keys: "sicurezza vulnerabilità protezione" },
  { href: "/privacy", label: "Privacy", hint: "Quali dati e perché", Icon: FileText, keys: "dati gdpr informativa" },
  { href: "/terms", label: "Termini d’uso", hint: "Condizioni del servizio", Icon: FileText, keys: "condizioni termini" },
] as const;
type Destination = { href: string; label: string; hint: string; Icon: typeof House; keys: string };

const fold = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** «Vai a…» per tutto il sito: Ctrl/⌘+K o “/” da tastiera, oppure il pulsante Cerca nell’intestazione. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const show = () => { returnFocus.current = document.activeElement as HTMLElement | null; setQuery(""); setActive(0); setOpen(true); };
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
    const frame = requestAnimationFrame(() => field.current?.focus());
    return () => { cancelAnimationFrame(frame); returnFocus.current?.focus?.(); };
  }, [open]);

  const results = useMemo(() => {
    const typed = query.trim();
    const needle = fold(typed);
    if (!needle) return [...DESTINATIONS];
    const pages: Destination[] = DESTINATIONS.filter((item) => fold(`${item.label} ${item.hint} ${item.keys}`).includes(needle));
    const updates: Destination[] = SITE_UPDATES.filter((item) => fold(`${item.title} ${item.text}`).includes(needle)).slice(0, 4)
      .map((item) => ({ href: `/novita#${updateAnchor(item)}`, label: item.title, hint: `Novità del ${item.label}`, Icon: Sparkles, keys: "" }));
    // Sempre in fondo: porta la domanda nella chat (frammento #ask=, mai inviato al server).
    return [...pages, ...updates, { href: `https://ai.nexusnxs.com/#ask=${encodeURIComponent(typed.slice(0, 500))}`, label: `Chiedi a NexusNXS: «${typed.slice(0, 60)}»`, hint: "Apre la chat con la domanda pronta", Icon: MessageCircle, keys: "" }];
  }, [query]);

  if (!open) return null;
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const count = Math.max(1, results.length);
    if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
    else if (event.key === "ArrowDown") { event.preventDefault(); setActive((index) => (index + 1) % count); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((index) => (index - 1 + count) % count); }
    else if (event.key === "Enter" && results[active]) { event.preventDefault(); setOpen(false); window.location.assign(results[active].href); }
    else if (event.key === "Tab") event.preventDefault();
  };

  return <div className="nxs-palette" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
    <div role="dialog" aria-modal="true" aria-label="Vai a una pagina">
      <label>
        <Search size={18} aria-hidden="true" />
        <input ref={field} value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKeyDown} placeholder="Dove vuoi andare?" aria-label="Cerca una pagina"
          role="combobox" aria-expanded="true" aria-controls="nxs-palette-list" aria-activedescendant={results[active] ? `nxs-palette-${active}` : undefined} autoComplete="off" spellCheck={false} />
        <kbd>Esc</kbd>
      </label>
      <ul id="nxs-palette-list" role="listbox" aria-label="Pagine">
        {results.map(({ href, label, hint, Icon }, index) => <li key={href} role="presentation">
          <a id={`nxs-palette-${index}`} role="option" aria-selected={index === active} href={href} tabIndex={-1} onClick={() => setOpen(false)} onMouseMove={() => setActive(index)}>
            <i aria-hidden="true"><Icon size={18} /></i>
            <span><strong>{label}</strong>{hint}</span>
            {index === active && <CornerDownLeft size={16} aria-hidden="true" />}
          </a>
        </li>)}
      </ul>
      <footer aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> scegli</span><span><kbd>↵</kbd> apri</span><span><kbd>Esc</kbd> chiudi</span></footer>
    </div>
  </div>;
}
