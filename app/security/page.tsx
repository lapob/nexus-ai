import type { Metadata } from "../lib/site-metadata";
import { Bug, EyeOff, Fingerprint, MessageCircle, PackageCheck } from "lucide-react";
import { SiteFooter } from "../components/SiteChrome";

const description = "I tuoi dati restano tuoi e ogni azione aspetta il tuo sì.";
export const metadata: Metadata = { title: "Sicurezza — NexusNXS", description, alternates: { canonical: "/security" }, openGraph: { title: "La sicurezza di NexusNXS", description, images: [] }, twitter: { title: "La sicurezza di NexusNXS", description, images: [] } };
const controls = [
  { Icon: MessageCircle, title: "Le tue chat sono tue", text: "Sono salvate sul tuo dispositivo e le cancelli quando vuoi. Nessuno le usa per addestrare modelli." },
  { Icon: Fingerprint, title: "Prima chiede", text: "Per aprire un’app o cambiare un file aspetta il tuo sì. Il permesso lo togli in qualsiasi momento." },
  { Icon: EyeOff, title: "Niente pubblicità", text: "Nessun annuncio e nessuno strumento che ti segue da un sito all’altro." },
  { Icon: PackageCheck, title: "Scarica dal posto giusto", text: "L’app per PC si prende solo dalla pagina Download. Poi si aggiorna da sola." },
];

export default function Security() { return <main className="inner-page" id="main-content">
  <section className="status-hero"><h1>I dati sono tuoi.<br /><em>Le decisioni pure.</em></h1></section>
  <section className="control-grid">{controls.map(({ Icon, title, text }) => <article key={title}><Icon aria-hidden="true" /><h2>{title}</h2><p>{text}</p></article>)}</section>
  <section className="report-band"><Bug /><div><h2>Hai notato qualcosa che non va?</h2><p>Scrivici in privato, senza includere password o dati di altre persone.</p></div><a className="primary-button" href="mailto:security@nexusnxs.com?subject=Segnalazione%20sicurezza%20NexusNXS">security@nexusnxs.com</a></section>
  <SiteFooter />
</main>; }
