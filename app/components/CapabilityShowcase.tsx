"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, Globe, ImageIcon, MessageCircle, Search } from "lucide-react";
import { HardNavigationLink } from "./HardNavigationLink";

/** Quattro cose che NexusNXS AI fa oggi: schede accessibili con un’anteprima dimostrativa per ciascuna. */
const CAPABILITIES = [
  { id: "talk", Icon: MessageCircle, label: "Conversa", title: "Risposte che prendono forma mentre scrivi.", text: "Testo ordinato, codice evidenziato, fonti consultabili. Rapido per le domande brevi, approfondito quando serve.",
    demo: [{ who: "tu", line: "Spiegami la differenza tra RAM e VRAM" }, { who: "nexus", line: "La RAM serve al processore; la VRAM alla scheda video…" }, { who: "nexus", line: "In breve: i modelli AI locali vivono nella VRAM." }] },
  { id: "find", Icon: Search, label: "Ritrova", title: "Cerca nelle chat per significato.", text: "Non ricordi le parole esatte? Scrivi l’idea: “viaggio in Asia” trova la conversazione su Kyoto.",
    demo: [{ who: "tu", line: "viaggio in Asia" }, { who: "nexus", line: "Itinerario di 5 giorni a Kyoto · simile" }, { who: "nexus", line: "Cosa mettere in valigia a Tokyo · simile" }] },
  { id: "create", Icon: ImageIcon, label: "Crea", title: "Immagini direttamente nella chat.", text: "Descrivi cosa vuoi vedere: l’immagine nasce sul server NexusNXS e resta nel tuo browser.",
    demo: [{ who: "tu", line: "/immagine una nebulosa color acqua" }, { who: "nexus", line: "Sto creando l’immagine…" }, { who: "nexus", line: "Pronta: 1024 × 1024" }] },
  { id: "share", Icon: Globe, label: "Condividi", title: "Una chat diventa una pagina.", text: "Esporta la conversazione in un unico file HTML: leggibile ovunque, senza script né collegamenti esterni.",
    demo: [{ who: "tu", line: "Esporta come pagina da condividere" }, { who: "nexus", line: "conversazione.html · 1 file" }, { who: "nexus", line: "Si apre in qualsiasi browser" }] },
] as const;

export function CapabilityShowcase() {
  const [active, setActive] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const select = (index: number) => { const next = (index + CAPABILITIES.length) % CAPABILITIES.length; setActive(next); tabs.current[next]?.focus(); };
  const current = CAPABILITIES[active];
  // Frecce, Home e Fine spostano la scheda attiva (schema WAI-ARIA Tabs con attivazione automatica).
  const onTabKey = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const target = { ArrowRight: active + 1, ArrowDown: active + 1, ArrowLeft: active - 1, ArrowUp: active - 1, Home: 0, End: CAPABILITIES.length - 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault(); select(target);
  };
  return <section className="capabilities reveal" aria-labelledby="capabilities-title" data-cosmic-scene="left" data-cosmic-form="stream">
    <div className="capabilities__head">
      <p className="section-label">COSA PUOI FARE OGGI</p>
      <h2 id="capabilities-title">Quattro gesti.<br /><em>Un solo assistente.</em></h2>
    </div>
    <div className="capabilities__tabs" role="tablist" aria-label="Funzioni di NexusNXS AI">
      {CAPABILITIES.map(({ id, Icon, label }, index) => <button key={id} ref={(node) => { tabs.current[index] = node; }} type="button" role="tab" id={`cap-tab-${id}`}
        aria-selected={index === active} aria-controls={`cap-panel-${id}`} tabIndex={index === active ? 0 : -1} onClick={() => setActive(index)} onKeyDown={onTabKey}>
        <Icon size={16} strokeWidth={1.6} aria-hidden="true" />{label}
      </button>)}
    </div>
    <div className="capabilities__panel" role="tabpanel" id={`cap-panel-${current.id}`} aria-labelledby={`cap-tab-${current.id}`} key={current.id}>
      <div className="capabilities__copy">
        <h3>{current.title}</h3>
        <p>{current.text}</p>
        <HardNavigationLink className="text-link" href="https://ai.nexusnxs.com">Prova nel browser <ArrowUpRight size={16} /></HardNavigationLink>
      </div>
      <figure className="capabilities__demo" aria-label="Anteprima dimostrativa">
        {current.demo.map((row, index) => <p key={index} data-who={row.who}>{row.line}</p>)}
        <figcaption>ANTEPRIMA DIMOSTRATIVA</figcaption>
      </figure>
    </div>
  </section>;
}
