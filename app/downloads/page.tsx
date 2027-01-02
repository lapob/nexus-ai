import type { Metadata } from "../lib/site-metadata";
import release from "../data/public-release.json";
import { Copy, Download, FileCheck2, HardDrive, Laptop } from "lucide-react";
import Image from "../components/SiteImage";
import { SiteFooter } from "../components/SiteChrome";
import { day, language } from "../../i18n/locale";

export const metadata: Metadata = {
  title: "Download — NexusNXS",
  description: "Scarica NexusNXS per Windows.",
  alternates: { canonical: "/downloads" },
  openGraph: { title: "Download NexusNXS", description: "Scarica NexusNXS per Windows.", images: [] },
  twitter: { title: "Download NexusNXS", description: "Scarica NexusNXS per Windows.", images: [] },
};

const sizeLabel = (bytes: number) => `${(bytes / 1048576).toLocaleString(language(), { maximumFractionDigits: 0 })} MB`;
const releasedOn = release.date;
const releases = [
  {
    Icon: Laptop,
    name: "NexusNXS per PC",
    version: release.windows.version,
    platform: "Windows 11 · x64",
    bytes: release.windows.bytes,
    text: "L’assistente sul tuo PC, con la voce e i tuoi file.",
    requirements: "Windows 11 a 64 bit, connessione Internet, 4 GB di spazio libero consigliati.",
    warning: "Windows può mostrare un avviso: l’app non ha ancora una firma commerciale.",
    action: "Scarica per Windows",
    sha256: release.windows.sha256,
    url: release.windows.url,
  },
];

export default function Downloads() {
  return <main className="inner-page" id="main-content">
    <section className="download-hero">
      <div className="download-brand"><Image src="/nexus-mark.webp?v=5" alt="Logo NexusNXS" width={92} height={92} priority unoptimized /><span>NexusNXS</span></div>
      <p className="eyebrow"><Download size={14} /> Centro download</p>
      <h1>NexusNXS<br /><em>sul tuo PC.</em></h1>
      <p>Una versione di anteprima, gratuita. Si aggiorna da sola.</p>
    </section>
    <section className="release-list" aria-label="Release NexusNXS">
      {releases.map(({ Icon, ...release }) => <article key={release.name}>
        <div className="release-icon"><Icon aria-hidden="true" /></div>
        <div className="release-title"><span>{release.platform}</span><h2>{release.name}</h2><p>{release.text}</p></div>
        <dl>
          <div><dt>Versione</dt><dd>{release.version}</dd></div>
          <div><dt>Dimensione</dt><dd>{sizeLabel(release.bytes)}</dd></div>
          <div><dt>Uscita</dt><dd>{day(releasedOn, { day: "numeric", month: "long", year: "numeric" })}</dd></div>
        </dl>
        <p className="release-requirements"><HardDrive size={16} /> {release.requirements}</p>
        <p className="release-hash"><span>SHA-256</span><code>{release.sha256}</code></p>
        <div className="release-actions">
          <a className="release-download" href={release.url} rel="noreferrer" aria-describedby={`${release.version}-reason`}>{release.action} <Download size={16} /></a>
          <small id={`${release.version}-reason`}>{release.warning}</small>
        </div>
      </article>)}
    </section>
    <section className="verify-guide">
      <div><FileCheck2 /><h2>È quella vera?</h2></div>
      <p>Scarica sempre da qui. Per controllare il file, in PowerShell:</p>
      <div className="hash-preview"><Copy size={16} /><code>{`Get-FileHash .\\NexusNXS-${release.windows.version}-Setup.exe -Algorithm SHA256`}</code></div>
      <p>Il risultato deve essere uguale all’impronta SHA-256 qui sopra.</p>
    </section>
    <SiteFooter ctaHref="/#apps" ctaLabel="Scopri l’app per PC" />
  </main>;
}
