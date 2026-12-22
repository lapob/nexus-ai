import type { Metadata } from "../lib/site-metadata";
import { Activity, CheckCircle2, Cloud, History, Radio, Server } from "lucide-react";
import { SiteFooter } from "../components/SiteChrome";
import { NEXUSNXS_AI_ORIGIN } from "../lib/service-endpoints";
import type { StatusSnapshot } from "../lib/site-metadata";
import { ClientPerformancePanel } from "../components/ClientPerformancePanel";
import { UptimeHistory } from "../components/UptimeHistory";

export const metadata: Metadata = { title: "NexusNXS Status — Stato dei servizi", description: "Disponibilità in tempo reale dell’infrastruttura pubblica NexusNXS.", alternates:{canonical:"/status"}, openGraph: { title: "NexusNXS Status", description: "Stato dei servizi NexusNXS.", images: [] }, twitter: { title: "NexusNXS Status", description: "Stato dei servizi NexusNXS.", images: [] } };

export default function Status({ status }: { status: StatusSnapshot }) { const checkedAt = status.checkedAtLabel;
  const services = [
    { Icon: Server, name: "NexusNXS AI", detail: new URL(NEXUSNXS_AI_ORIGIN).hostname, state: status.online ? "ok" : status.paused ? "pause" : "warn", note: status.paused ? "Motore spento" : status.latencyMs !== null ? `${status.latencyMs} ms` : "Nessuna risposta" },
    { Icon: Cloud, name: "Sito pubblico", detail: "nexusnxs.com", state: "ok", note: "Questa pagina è raggiungibile" },
    { Icon: Radio, name: "Canale cifrato", detail: "Tunnel pubblico", state: status.online || status.paused ? "ok" : "warn", note: status.online || status.paused ? "Raggiungibile" : "In verifica" },
  ];
  return <main className="inner-page" id="main-content">
    <section className="status-hero"><p className="eyebrow"><Activity size={14} /> Stato di NexusNXS</p><h1>{status.online ? "Servizi pubblici" : status.paused ? "L’AI è in pausa." : "Verifica della rete"}<br /><em>{status.online ? "raggiungibili." : status.paused ? "Il resto funziona." : "in corso."}</em></h1><div className={`status-banner ${status.online ? "" : status.paused ? "paused" : "degraded"}`}><i /><span>{status.online ? "Servizi pubblici operativi" : status.paused ? "Motore AI spento di proposito, nessun guasto" : "Verifica dell’API in corso"}</span><time dateTime={status.checkedAt}>{checkedAt}</time></div></section>
    <section className="service-list" aria-label="Componenti monitorati">{services.map(({ Icon, name, detail, state, note }) => <div key={name}><Icon /><strong>{name}</strong><span>{detail}</span><small>{note}</small><b className={state}><i />{state === "ok" ? "Operativo" : state === "pause" ? "In pausa" : "In verifica"}</b></div>)}</section>
    <section className="uptime-panel"><div><History /><p className="section-label">Storico disponibilità</p><h2>Misurare prima<br /><em>di dichiarare.</em></h2></div><UptimeHistory timeline={status.uptime} /></section>
    <ClientPerformancePanel />
    <section className="status-note"><CheckCircle2 /><div><h2>Origine protetta</h2><p>Il server non espone direttamente le funzioni amministrative. Il dominio pubblico raggiunge soltanto il servizio guest previsto dall’architettura.</p></div></section>
    <SiteFooter />
  </main>;
}
