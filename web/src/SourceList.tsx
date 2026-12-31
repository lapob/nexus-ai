/**
 * @module web/SourceList
 * @description Le fonti sotto la risposta, ognuna col logo del suo sito.
 */
import { SiteIcon } from './site-icon';
import { siteHost } from './steps';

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
