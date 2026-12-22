import type { Metadata, StatusSnapshot } from "../lib/site-metadata";
import figures from "../data/measurements.json";
import { SiteFooter } from "../components/SiteChrome";
import { HardNavigationLink } from "../components/HardNavigationLink";
import { UptimeHistory } from "../components/UptimeHistory";

const description = "Velocità, prove superate e disponibilità di NexusNXS AI, misurate sul PC che la fa funzionare.";
export const metadata: Metadata = { title: "Misure — NexusNXS", description, alternates: { canonical: "/misure" }, openGraph: { title: "Le misure di NexusNXS", description, images: [] }, twitter: { title: "Le misure di NexusNXS", description, images: [] } };

const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
// Formato fisso (niente Intl): identico nel Worker e nel browser.
const day = (iso: string) => { const [year, month, date] = iso.split("-").map(Number); return `${date} ${MONTHS[month - 1]} ${year}`; };
const seconds = (ms: number) => `${(Math.round(ms / 10) / 100).toString().replace(".", ",")} s`;

export default function Measurements({ status }: { status: StatusSnapshot }) {
  const { speed, exam } = figures;
  const skills = [...exam.skills].sort((a, b) => b.passed / b.total - a.passed / a.total);
  return <main className="inner-page measures-page" id="main-content">
    <section className="updates-hero" data-cosmic-scene="right" data-cosmic-form="stream">
      <h1>Numeri veri,<br /><em>anche quelli scomodi.</em></h1>
      <p>Misurati il {day(figures.measuredAt)} sul PC che fa funzionare NexusNXS AI: {figures.processor}, {figures.graphics}. Nessun dato di chi la usa.</p>
    </section>

    <section className="measures-block" aria-labelledby="measure-speed">
      <h2 id="measure-speed">Quanto è veloce</h2>
      <dl className="measures-speed">
        <div><dt>Prima parola</dt><dd>{seconds(speed.firstWordMs)}</dd></div>
        <div><dt>Scrittura</dt><dd>{speed.wordsPerSecond} parole al secondo</dd></div>
        <div><dt>Attesa più lunga</dt><dd>{seconds(speed.slowestFirstWordMs)}</dd></div>
      </dl>
      <p>Valore centrale di {speed.runs} domande diverse, misurate sul solo modello, già caricato e senza altre richieste in coda. Nell’app si aggiungono i controlli e il tempo della rete.</p>
    </section>

    <section className="measures-block" aria-labelledby="measure-exam">
      <h2 id="measure-exam">Quante prove supera</h2>
      <p><strong>{exam.passed} su {exam.total}.</strong> Le corregge un programma con regole fisse, non un’altra AI. Sono prove nostre: servono a vedere se un aggiornamento migliora o peggiora, non a confrontarsi con altri servizi.</p>
      <ul className="measures-skills">
        {skills.map((skill) => <li key={skill.label}><span>{skill.label}</span><meter min={0} max={skill.total} value={skill.passed} aria-label={`${skill.label}: ${skill.passed} prove superate su ${skill.total}`} /><b>{skill.passed}/{skill.total}</b></li>)}
      </ul>
      <p>Modello di chat: {figures.model}. Esame del {day(exam.date)}.</p>
    </section>

    <section className="measures-block" aria-labelledby="measure-uptime">
      <h2 id="measure-uptime">Quanto è raggiungibile</h2>
      <UptimeHistory timeline={status.uptime} />
      <p>L’AI gira su un PC di casa e a volte viene spenta di proposito: anche quelle ore contano come interruzione. <HardNavigationLink href="/status">Guarda lo stato adesso</HardNavigationLink></p>
    </section>
    <SiteFooter />
  </main>;
}
