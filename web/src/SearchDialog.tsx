/**
 * @module web/SearchDialog
 * @description Cerca come in Claude: un popup al centro che trova chat e sessioni di codice (titolo e contenuto,
 * tolleranza a errori e varianti; anche per significato con il modello di embedding locale, sul PC o sul server). Senza testo mostra
 * le recenti; frecce e Invio da tastiera; un filtro Tutte/Chat/Codice. Arriva su richiesta: non pesa all'avvio.
 */
import { m } from 'framer-motion';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Icon } from './Icon';
import { embedForSearch } from './api';
import { desktopBridge } from './platform';
import { highlight, lexicalSearch, semanticSearch, type SearchDoc, type SearchHit } from './search';
import { onePerFamily } from './branches';
import { useStore, type Workspace } from './store';
import { SPRING, VEIL } from './motion';

type Filter = 'all' | Workspace;
const FILTERS: Array<[Filter, string]> = [['all', 'Tutte'], ['chat', 'Chat'], ['code', 'Codice']];

function when(time: number) {
  const days = Math.floor((Date.now() - time) / 86_400_000);
  if (days <= 0) return 'Oggi';
  if (days === 1) return 'Ieri';
  if (days < 7) return `${days} giorni fa`;
  return new Date(time).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

function Marked({ text, query }: { text: string; query: string }) {
  return <>{highlight(text, query).map((part, index) => (part.match ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>))}</>;
}

export function SearchDialog({ onPick, onClose, initialFilter = 'all' }: { onPick: (id: string) => void; onClose: () => void; initialFilter?: Filter }) {
  const conversations = useStore((state) => state.conversations);
  const workspaceOf = useStore((state) => state.workspaceOf);
  const familyOf = useStore((state) => state.familyOf);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // Il campo prende il focus dopo il montaggio (anche se un'altra superficie lo teneva) e lo restituisce alla chiusura.
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; const frame = requestAnimationFrame(() => field.current?.focus({ preventScroll: true })); return () => { cancelAnimationFrame(frame); if (previous?.isConnected) previous.focus({ preventScroll: true }); }; }, []);
  const needle = query.trim();
  const kindOf = (id: string): Workspace => (workspaceOf[id] === 'code' ? 'code' : 'chat');
  const pool = useMemo(() => conversations.filter((item) => item.messages.length > 0 && (filter === 'all' || kindOf(item.id) === filter)), [conversations, filter, workspaceOf]); // eslint-disable-line react-hooks/exhaustive-deps
  const docs = useMemo<SearchDoc[]>(() => pool.map((item) => ({ id: item.id, title: item.title, text: item.messages.map((message) => message.content).join('\n').slice(0, 40_000), updatedAt: item.updatedAt })), [pool]);
  const lexical = useMemo(() => (needle ? lexicalSearch(needle, docs) : []), [needle, docs]);
  const [hits, setHits] = useState<SearchHit[]>([]);
  useEffect(() => {
    setHits(lexical);
    if (needle.length < 3) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      // Desktop: modello sul PC via bridge. Web e telefono: stesso modello sul server, testi non conservati.
      const embed = desktopBridge?.embedTexts
        ? async (texts: string[]) => { const result = await desktopBridge!.embedTexts(texts); return { vectors: Array.isArray(result?.vectors) ? result.vectors as number[][] : [], near: result?.near }; }
        : (texts: string[]) => embedForSearch(texts, abort.signal);
      semanticSearch(needle, docs, lexical, embed, abort.signal).then((ranked) => { if (!abort.signal.aborted) setHits(ranked); }).catch(() => {});
    }, 260);
    return () => { abort.abort(); window.clearTimeout(timer); };
  }, [needle, docs, lexical]);
  const rows = useMemo(() => {
    if (!needle) return onePerFamily([...pool].sort((a, b) => b.updatedAt - a.updatedAt), (item) => item.id, familyOf).slice(0, 10).map((item) => ({ item, hit: null as SearchHit | null }));
    const byId = new Map(pool.map((item) => [item.id, item]));
    return onePerFamily(hits, (hit) => hit.id, familyOf).map((hit) => ({ item: byId.get(hit.id), hit })).filter((row): row is { item: NonNullable<typeof row.item>; hit: SearchHit } => Boolean(row.item)).slice(0, 30);
  }, [familyOf, needle, pool, hits]);
  useEffect(() => { setIndex(0); }, [needle, filter]);
  useEffect(() => { list.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [index]);
  const pick = (id?: string) => { if (!id) return; onClose(); onPick(id); };
  return (
    <m.div className="overlay search-overlay" role="presentation" onMouseDown={onClose} {...VEIL}>
      <m.div className="search-dialog" role="dialog" aria-modal="true" aria-label="Cerca nelle conversazioni" onMouseDown={(event) => event.stopPropagation()}
        initial={{ opacity: 0, scale: 0.97, y: -12 }} animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.985, y: -6, transition: { duration: 0.14 } }} transition={{ ...SPRING, stiffness: 500 }}>
        <label className="search-field">
          <Icon name="search" size={19} />
          <input ref={field} type="search" autoFocus value={query} placeholder="Cerca nelle chat e nelle sessioni di codice" aria-label="Cerca nelle conversazioni"
            role="combobox" aria-expanded="true" aria-controls="search-results" aria-activedescendant={rows[index] ? `search-${rows[index].item.id}` : undefined}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setIndex((value) => Math.min(rows.length - 1, value + 1)); }
              else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex((value) => Math.max(0, value - 1)); }
              else if (event.key === 'Enter') { event.preventDefault(); pick(rows[index]?.item.id); }
              else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
            }} />
          <kbd>Esc</kbd>
        </label>
        <div className="search-filters" role="radiogroup" aria-label="Dove cercare">
          {FILTERS.map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={filter === value} data-active={filter === value} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
        <p className="search-caption">{needle ? (rows.length ? `${rows.length} ${rows.length === 1 ? 'risultato' : 'risultati'}` : 'Nessun risultato') : 'Recenti'}</p>
        <ul id="search-results" ref={list} role="listbox" className="search-results">
          {rows.map(({ item, hit }, position) => (
            <li key={item.id} id={`search-${item.id}`} role="option" aria-selected={position === index} data-selected={position === index}
              style={{ '--i': Math.min(position, 8) } as CSSProperties}
              onMouseEnter={() => setIndex(position)} onClick={() => pick(item.id)}>
              <span className="search-kind" data-kind={kindOf(item.id)}><Icon name={kindOf(item.id) === 'code' ? 'code' : 'chat'} size={16} /></span>
              <span className="search-text">
                <span className="search-title">{item.title}{hit?.semantic && <em className="hit-kind">simile</em>}</span>
                {hit && <small className="snippet"><Marked text={hit.snippet} query={needle} /></small>}
              </span>
              <time dateTime={new Date(item.updatedAt).toISOString()}>{when(item.updatedAt)}</time>
            </li>
          ))}
          {!rows.length && <li className="search-empty" role="presentation">{needle ? 'Prova con altre parole: la ricerca tollera errori e varianti.' : 'Le conversazioni appariranno qui.'}</li>}
        </ul>
      </m.div>
    </m.div>
  );
}
