import type { Metadata } from "../lib/site-metadata";
import { Activity, Cloud } from "lucide-react";
import { SiteFooter } from "../components/SiteChrome";
import type { StatusSnapshot } from "../lib/site-metadata";

export const metadata: Metadata = { title: "NexusNXS Status — Stato dei servizi", description: "Disponibilità in tempo reale di NexusNXS.", alternates:{canonical:"/status"}, openGraph: { title: "NexusNXS Status", description: "Stato dei servizi NexusNXS.", images: [] }, twitter: { title: "NexusNXS Status", description: "Stato dei servizi NexusNXS.", images: [] } };

export default function Status({ status }: { status: StatusSnapshot }) { const checkedAt = status.checkedAtLabel;
  const services = [
    { Icon: Activity, name: "NexusNXS AI", detail: "Web e app per PC", ok: status.online },
    { Icon: Cloud, name: "Sito", detail: "nexusnxs.com", ok: true },
  ];
  return <main className="inner-page" id="main-content">
    <section className="status-hero"><h1>{status.online ? <>È tutto<br /><em>a disposizione.</em></> : "Non disponibile"}</h1><div className={`status-banner ${status.online ? "" : "paused"}`}><i /><span>{status.online ? "Puoi usare NexusNXS adesso" : "NexusNXS AI tornerà più tardi"}</span><time dateTime={status.checkedAt}>{checkedAt}</time></div></section>
    <section className="service-list" aria-label="Servizi">{services.map(({ Icon, name, detail, ok }) => <div key={name}><Icon /><strong>{name}</strong><span>{detail}</span><b className={ok ? "ok" : "pause"}><i />{ok ? "Disponibile" : "Non disponibile"}</b></div>)}</section>
    <SiteFooter />
  </main>;
}
