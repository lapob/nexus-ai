import type { Metadata } from "../lib/site-metadata";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { UPDATES_FEED_PATH } from "../lib/updates-feed";
import { SiteFooter } from "../components/SiteChrome";
import { HardNavigationLink } from "../components/HardNavigationLink";
import { CopyLinkButton } from "../components/CopyLinkButton";
import { FeedButton } from "../components/FeedButton";
import { SITE_UPDATES } from "../lib/site-updates";
import { updateAnchor } from "../lib/update-anchor";
import { day } from "../../i18n/locale";

export const metadata: Metadata = { title: "Novità — NexusNXS", description: "Le ultime funzioni di NexusNXS AI per web e PC, in ordine di uscita.", alternates: { canonical: "/novita" }, openGraph: { title: "Novità di NexusNXS", description: "Cosa è cambiato di recente.", images: [] }, twitter: { title: "Novità di NexusNXS", description: "Cosa è cambiato di recente.", images: [] } };

export default function Updates() {
  const months = [...new Set(SITE_UPDATES.map((item) => item.date.slice(0, 7)))];
  return <main className="inner-page updates-page" id="main-content">
    <section className="updates-hero" data-cosmic-scene="right" data-cosmic-form="stream">
      <p className="eyebrow"><Sparkles size={14} /> Novità</p>
      <h1>Ogni settimana<br /><em>un passo avanti.</em></h1>
      <p>Le funzioni nuove di NexusNXS AI, man mano che arrivano. Solo ciò che è già disponibile e verificato.</p>
      <div className="updates-actions">
        <HardNavigationLink className="primary-button" href="https://github.com/lapob/nexus-ai"><span>Guarda il codice</span><ArrowUpRight size={16} /></HardNavigationLink>
        <FeedButton path={UPDATES_FEED_PATH} />
      </div>
    </section>
    {months.map((month) => <section className="updates-month" key={month} aria-labelledby={`month-${month}`}>
      <h2 id={`month-${month}`}>{day(`${month}-01`, { month: "long", year: "numeric" })}</h2>
      <ol className="updates-list">
        {SITE_UPDATES.filter((item) => item.date.startsWith(month)).map((item) => {
          const anchor = updateAnchor(item);
          return <li key={anchor} id={anchor} className="reveal">
            <time dateTime={item.date}>{day(item.date, { day: "numeric" })}</time>
            <div><span className="updates-tag" data-tag={item.tag}>{item.tag}</span><h3><a href={`#${anchor}`}>{item.title}</a><CopyLinkButton anchor={anchor} title={item.title} /></h3><p>{item.text}</p></div>
          </li>;
        })}
      </ol>
    </section>)}
    <SiteFooter />
  </main>;
}
