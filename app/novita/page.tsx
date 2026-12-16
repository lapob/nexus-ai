import type { Metadata } from "../lib/site-metadata";
import { ArrowUpRight, Rss, Sparkles } from "lucide-react";
import { UPDATES_FEED_PATH } from "../lib/updates-feed";
import { SiteFooter } from "../components/SiteChrome";
import { HardNavigationLink } from "../components/HardNavigationLink";
import { CopyLinkButton } from "../components/CopyLinkButton";
import { SITE_UPDATES, updateAnchor } from "../lib/site-updates";

export const metadata: Metadata = { title: "Novità — NexusNXS", description: "Le ultime funzioni di NexusNXS AI per web e PC, in ordine di uscita.", alternates: { canonical: "/novita" }, openGraph: { title: "Novità di NexusNXS", description: "Cosa è cambiato di recente.", images: [] }, twitter: { title: "Novità di NexusNXS", description: "Cosa è cambiato di recente.", images: [] } };

export default function Updates() {
  const months = [...new Set(SITE_UPDATES.map((item) => item.label.replace(/^\d+\s/, "")))];
  return <main className="inner-page updates-page" id="main-content">
    <section className="updates-hero" data-cosmic-scene="right" data-cosmic-form="stream">
      <p className="eyebrow"><Sparkles size={14} /> NOVITÀ</p>
      <h1>Ogni settimana<br /><em>un passo avanti.</em></h1>
      <p>Le funzioni nuove di NexusNXS AI, man mano che arrivano. Solo ciò che è già disponibile e verificato.</p>
      <div className="updates-actions">
        <HardNavigationLink className="primary-button" href="https://ai.nexusnxs.com"><span>Provale ora</span><ArrowUpRight size={15} /></HardNavigationLink>
        <a className="text-link" href={UPDATES_FEED_PATH} type="application/atom+xml"><Rss size={15} aria-hidden="true" /> Segui con un lettore di feed</a>
      </div>
    </section>
    {months.map((month) => <section className="updates-month" key={month} aria-labelledby={`month-${month.replace(/\s/g, "-")}`}>
      <h2 id={`month-${month.replace(/\s/g, "-")}`}>{month}</h2>
      <ol className="updates-list">
        {SITE_UPDATES.filter((item) => item.label.endsWith(month)).map((item) => {
          const anchor = updateAnchor(item);
          return <li key={anchor} id={anchor} className="reveal">
            <time dateTime={item.date}>{item.label.replace(` ${month}`, "")}</time>
            <div><span className="updates-tag" data-tag={item.tag}>{item.tag}</span><h3><a href={`#${anchor}`}>{item.title}</a><CopyLinkButton anchor={anchor} title={item.title} /></h3><p>{item.text}</p></div>
          </li>;
        })}
      </ol>
    </section>)}
    <SiteFooter />
  </main>;
}
