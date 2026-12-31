/**
 * @module web/Trail
 * @description Che cosa fa mentre lavora, dal vivo: le parole che cerca, i siti che arrivano uno a uno, il pensiero che si scrive.
 * Quando comincia la risposta si richiude in una riga e resta apribile. Una domanda semplice non mostra passaggi inventati.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { Icon } from './Icon';
import { SiteIcon } from './site-icon';
import { siteHost, thoughtLines, trailSummary, type TrailItem } from './steps';

function Elapsed({ from }: { from: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const seconds = Math.floor((now - from) / 1000);
  return seconds < 2 ? null : <span className="trail-time">{seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</span>;
}

/** La riga del momento: ciò che sta succedendo adesso, non una fase di circostanza. */
function doing(item: TrailItem | undefined): string {
  if (item?.kind === 'thought') return 'Sto ragionando';
  if (item?.kind !== 'search') return item?.label.replace(/…$/u, '') ?? '';
  const read = item.sites.findLast((site) => site.read);
  return read ? `Leggo ${siteHost(read.url)}` : item.sites.length ? 'Guardo che cosa ho trovato' : 'Cerco sul web';
}

function Entry({ item, live }: { item: TrailItem; live: boolean }) {
  if (item.kind === 'step') return <li className="trail-step">{item.label.replace(/…$/u, '')}</li>;
  if (item.kind === 'thought') return <li className="trail-thought" data-live={live || undefined}><div>{thoughtLines(item.text).map((line, index) => <p key={index}>{line}</p>)}</div></li>;
  return (
    <li className="trail-search">
      {item.queries.map((query) => <span key={query} className="trail-query"><Icon name="search" size={13} />{query}</span>)}
      {item.sites.length > 0 && <ul>{item.sites.map((site, index) => (
        <li key={site.url} data-read={site.read || undefined} style={{ '--i': index } as CSSProperties}>
          <a href={site.url} target="_blank" rel="noopener noreferrer"><SiteIcon host={siteHost(site.url)} /><span>{site.title || siteHost(site.url)}</span><small>{siteHost(site.url)}</small></a>
        </li>
      ))}</ul>}
    </li>
  );
}

export function Trail({ items = [], live, writing, note = '' }: { items?: TrailItem[]; live: boolean; writing: boolean; note?: string }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const working = live && !writing;
  if (!items.length) return null;
  const last = items.at(-1);
  const expanded = open ?? working;
  const hosts = [...new Set(items.flatMap((item) => item.kind === 'search' ? item.sites : []).sort((one, two) => Number(two.read ?? 0) - Number(one.read ?? 0)).map((site) => siteHost(site.url)))].slice(0, 3);
  const loaded = working && /sotto carico/u.test(note);
  return (
    <div className="agent-trail" data-live={working} data-load={loaded || undefined}>
      <button type="button" className="trail-toggle" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
        {working ? <span className="trail-light" aria-hidden="true" /> : hosts.length > 0 && <span className="trail-sites">{hosts.map((host) => <SiteIcon key={host} host={host} />)}</span>}
        <span className={working ? 'shimmer' : undefined} role={working ? 'status' : undefined}>{working ? (note || doing(last)).replace(/…$/u, '') : trailSummary(items)}</span>
        {working && last?.kind === 'thought' && <Elapsed from={last.from} />}
        <span className="trail-chevron"><Icon name="chevron" size={14} /></span>
      </button>
      <div className="trail-body" data-open={expanded} inert={!expanded}>
        <ol>{items.map((item, index) => <Entry key={index} item={item} live={working && item === last && open === null} />)}</ol>
      </div>
    </div>
  );
}

/** Attesa senza passaggi: solo la luce, e le parole quando c'è qualcosa da dire (coda, carico, connessione). */
export function Thinking({ label }: { label: string }) {
  return <p className="thinking" role="status" aria-label={label || 'Sto pensando'}><span className="dots" aria-hidden="true"><i /><i /><i /></span>{label.replace(/…$/u, '')}</p>;
}

export function SourceList({ sources = [] }: { sources?: Array<{ title?: string; url: string }> }) {
  if (!sources.length) return null;
  return (
    <ul className="sources" aria-label="Fonti">
      {sources.map((source, index) => (
        <li key={`${index}-${source.url || source.title}`}>
          {source.url
            ? <a href={source.url} target="_blank" rel="noopener noreferrer" title={source.title || source.url}><SiteIcon host={siteHost(source.url)} /><span className="source-title">{source.title || siteHost(source.url)}</span><small>{siteHost(source.url)}</small></a>
            : <span title="Nota locale"><span className="index">{index + 1}</span>{source.title}<small>nota locale</small></span>}
        </li>
      ))}
    </ul>
  );
}