"use client";

import { useRef, useState } from "react";
import { ArrowUpRight, Camera, Globe, ImageIcon, MessageCircle, Search } from "lucide-react";
import { HardNavigationLink } from "./HardNavigationLink";

/** Cinque cose che NexusNXS AI fa oggi: schede accessibili con un’anteprima dimostrativa per ciascuna. */
const CAPABILITIES = [
  { id: "talk", Icon: MessageCircle, label: "Conversa", title: "Chiedi come a un amico.", text: "Un consiglio, una mail da scrivere, un dubbio di matematica. Sirio 3.0 per ogni giorno, Zenit 3.0 per i problemi difficili.",
    demo: [{ who: "tu", line: "Perché il pane diventa duro e i biscotti molli?" }, { who: "nexus", line: "L’acqua si sposta dove ce n’è meno: il pane la perde nell’aria, i biscotti la prendono." }] },
  { id: "read", Icon: Camera, label: "Leggi", title: "Dalla foto al testo.", text: "Fotografa una pagina di quaderno, una lavagna o uno scontrino: diventa testo ordinato, da copiare e correggere. Dove non si legge, te lo dice.",
    demo: [{ who: "tu", line: "Foto di un appunto" }, { who: "nexus", line: "Lista della spesa: latte, pane, 6 uova" }, { who: "nexus", line: "Ritirare il pacco entro venerdì" }] },
  { id: "find", Icon: Search, label: "Ritrova", title: "Cerca nelle chat per significato.", text: "Non ricordi le parole esatte? Scrivi l’idea: “viaggio in Asia” trova la conversazione su Kyoto.",
    demo: [{ who: "tu", line: "viaggio in Asia" }, { who: "nexus", line: "Itinerario di 5 giorni a Kyoto · simile" }, { who: "nexus", line: "Cosa mettere in valigia a Tokyo · simile" }] },
  { id: "create", Icon: ImageIcon, label: "Crea", title: "Immagini direttamente nella chat.", text: "Descrivi cosa vuoi vedere: l’immagine nasce nella chat e resta nel tuo browser.",
    demo: [{ who: "tu", line: "/immagine una nebulosa color acqua" }, { who: "nexus", line: "Sto creando l’immagine…" }, { who: "nexus", line: "Pronta: 1024 × 1024" }] },
  { id: "share", Icon: Globe, label: "Condividi", title: "Una chat diventa una pagina.", text: "Esporta la conversazione in un unico file HTML: si apre ovunque, anche senza internet.",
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
  return <section className="capabilities reveal" aria-labelledby="capabilities-title" data-cosmic-scene="left" data-cosmic-form="gestures">
    <div className="capabilities__head">
      <h2 id="capabilities-title">Cinque gesti.<br /><em>Un solo assistente.</em></h2>
    </div>
    <div className="capabilities__tabs" role="tablist" aria-label="Funzioni di NexusNXS AI">
      {CAPABILITIES.map(({ id, Icon, label }, index) => <button key={id} ref={(node) => { tabs.current[index] = node; }} type="button" role="tab" id={`cap-tab-${id}`}
        aria-selected={index === active} aria-controls={`cap-panel-${id}`} tabIndex={index === active ? 0 : -1} onClick={() => setActive(index)} onKeyDown={onTabKey}>
        <Icon size={16} aria-hidden="true" />{label}
      </button>)}
    </div>
    <div className="capabilities__panel" role="tabpanel" id={`cap-panel-${current.id}`} aria-labelledby={`cap-tab-${current.id}`} key={current.id}>
      <div className="capabilities__copy">
        <h3>{current.title}</h3>
        <p>{current.text}</p>
        <HardNavigationLink className="text-link" href="https://github.com/lapob/nexus-ai">Guarda il codice <ArrowUpRight size={16} /></HardNavigationLink>
      </div>
      <figure className="capabilities__demo" aria-label="Anteprima dimostrativa">
        {current.demo.map((row, index) => <p key={index} data-who={row.who}>{row.line}</p>)}
        <figcaption>Anteprima dimostrativa</figcaption>
      </figure>
    </div>
  </section>;
}
