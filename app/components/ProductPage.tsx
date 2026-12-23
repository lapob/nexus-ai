import { ArrowRight, AudioLines, Cpu, Fingerprint, Layers3, LockKeyhole, Radio, ShieldCheck, Sparkles, Workflow } from "lucide-react";
import { ProductMockup, SiteFooter } from "./SiteChrome";
import { ProductPhoto } from "./ProductPhoto";
import { StructuredData } from "./StructuredData";
import { HardNavigationLink } from "./HardNavigationLink";

const featureIcons = [Sparkles, AudioLines, Layers3, Workflow];
const gallery = [
  { view: "conversation", title: "Risposte ordinate", text: "Tabelle, elenchi e consigli, pronti da copiare o ascoltare." },
  { view: "code", title: "Codice da usare subito", text: "Ogni blocco si copia con un tocco e ha la sua spiegazione." },
  { view: "search", title: "Tutto si ritrova", text: "Una sola ricerca tra chat e sessioni di codice." },
] as const;

export function ProductPage({ label, title, italic, description, platform, features }: { label: string; title: string; italic: string; description: string; platform: string; features: { title: string; text: string }[] }) {
  const appName = "NexusNXS per PC";
  const operatingSystem = "Windows 11";
  return <main className="inner-page product-narrative" id="main-content"><StructuredData data={{"@context":"https://schema.org","@type":"SoftwareApplication",name:appName,applicationCategory:"UtilitiesApplication",operatingSystem,description,url:`https://nexusnxs.com/desktop`,offers:{"@type":"Offer",price:"0",priceCurrency:"EUR",availability:"https://schema.org/PreOrder"}}} />
    <section className="product-hero"><div className="product-copy"><p className="eyebrow"><Sparkles size={14} /> {label}</p><h1>{title}<br /><em>{italic}</em></h1><p>{description}</p><div className="hero-actions"><HardNavigationLink className="primary-button" href="/downloads">Scarica l’app <ArrowRight size={16} /></HardNavigationLink><span className="platform-chip">{platform}</span></div></div><ProductMockup /></section>
    <section className="product-facts"><div><ShieldCheck aria-hidden="true" /><strong>Permessi espliciti</strong><p>I tuoi dati restano sotto il tuo controllo.</p></div><div><Cpu aria-hidden="true" /><strong>Servizio condiviso</strong><p>Lo stesso motore su PC e Web.</p></div><div><LockKeyhole aria-hidden="true" /><strong>Connessione protetta</strong><p>Canali cifrati e accessi revocabili.</p></div></section>
    <section className="feature-section"><div className="section-heading"><div><p className="section-label">Capacità</p><h2>Potente.<br /><em>Senza rumore.</em></h2></div><p>Ogni funzione è progettata per ridurre attrito e distrazioni, con controlli comprensibili e risultati concreti.</p></div><div className="feature-grid">{features.map((f,i)=>{const Icon=featureIcons[i%featureIcons.length];return <article key={f.title}><Icon aria-hidden="true"/><h3>{f.title}</h3><p>{f.text}</p></article>})}</div></section>
    <section className="photo-gallery" aria-label="L’app in uso">{gallery.map(({view,title,text})=><figure key={view}><ProductPhoto view={view} /><figcaption><strong>{title}</strong>{text}</figcaption></figure>)}</section>
    <section className="architecture-band"><div><p className="section-label">NexusNXS Core</p><h2>La stessa intelligenza.<br />Un’esperienza familiare.</h2></div><div className="architecture-list"><p><Cpu/> Modelli protetti sul Core</p><p><LockKeyhole/> Accesso autenticato</p><p><Radio/> Trasporto cifrato</p><p><Fingerprint/> Identità revocabile</p></div></section>
    <SiteFooter />
  </main>;
}
