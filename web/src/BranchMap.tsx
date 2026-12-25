/**
 * @module web/BranchMap
 * @description Rami di una conversazione: le frecce sotto il messaggio che ha altre versioni e la mappa con tutti i
 * percorsi. Caricato a parte: chi non divide mai una chat non lo scarica.
 */
import { m } from 'framer-motion';
import { useMemo, useState, type CSSProperties } from 'react';
import './branch-map.css';
import { branchPoints, branchRows, family, type BranchPoint } from './branches';
import { Icon } from './Icon';
import { SHEET, VEIL } from './motion';
import { getState, useStore, type Conversation, type State } from './store';

// #region Frecce

/** Un solo calcolo per stato, condiviso da tutti i messaggi a schermo. */
let measured: { conversations: Conversation[]; id: string; points: Map<number, BranchPoint> } | null = null;
function pointsOf(state: State): Map<number, BranchPoint> {
  if (measured && measured.conversations === state.conversations && measured.id === state.activeId) return measured.points;
  const members = family(state.activeId, state);
  const active = members.find((item) => item.id === state.activeId);
  const points = active && members.length > 1 ? branchPoints(active, members) : new Map<number, BranchPoint>();
  measured = { conversations: state.conversations, id: state.activeId ?? '', points };
  return points;
}

/** «2 / 3» sotto il messaggio con altre versioni; il numero apre la mappa. */
export function BranchSwitch({ index, disabled, onSwitch, onMap }: { index: number; disabled: boolean; onSwitch: (id: string, index: number) => void; onMap: () => void }) {
  // La stringa cambia solo quando cambiano le versioni: durante la scrittura di una risposta non si ridisegna nulla.
  const key = useStore((state) => { const point = pointsOf(state).get(index); return point ? `${point.current}|${point.ids.join('|')}` : ''; });
  if (!key) return null;
  const [current, ...ids] = key.split('|');
  const at = Number(current);
  return (
    <span className="branch-switch" role="group" aria-label="Versioni di questo messaggio">
      <button type="button" className="icon-button small" aria-label="Versione precedente" disabled={disabled || at === 0} onClick={() => onSwitch(ids[at - 1], index)}><Icon name="prev" size={16} /></button>
      <button type="button" className="branch-count" title="Mappa dei rami" disabled={disabled} onClick={onMap}>{at + 1} / {ids.length}</button>
      <button type="button" className="icon-button small" aria-label="Versione successiva" disabled={disabled || at === ids.length - 1} onClick={() => onSwitch(ids[at + 1], index)}><Icon name="next" size={16} /></button>
    </span>
  );
}

// #endregion
// #region Mappa

const ROW = 52;
const LANE = 24;
const x = (depth: number) => 18 + Math.min(depth, 6) * LANE;
const y = (row: number) => row * ROW + ROW / 2;
const when = (at: number) => new Date(at).toLocaleString('it-IT', new Date(at).toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });

export function BranchMap({ onPick, onRemove, onClose }: { onPick: (id: string) => void; onRemove: (id: string) => void; onClose: () => void }) {
  const conversations = useStore((state) => state.conversations);
  const activeId = useStore((state) => state.activeId);
  const rows = useMemo(() => branchRows(family(activeId, getState())), [conversations, activeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [doomed, setDoomed] = useState<string | null>(null);
  const several = rows.filter((row) => row.id).length > 1;
  // Percorso acceso: dal ramo aperto fino all'inizio.
  const lit = new Set<number>();
  for (let at = rows.findIndex((row) => row.id === activeId); at >= 0; at = rows[at].parent) lit.add(at);
  return (
    <m.div className="overlay" role="presentation" onMouseDown={onClose} {...VEIL}>
      <m.section className="sheet glass branch-map" role="dialog" aria-modal="true" aria-labelledby="branch-title" onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.stopPropagation(); onClose(); return; }
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.branch-row > button:first-of-type')];
          const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[(at + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
        }} {...SHEET}>
        <header>
          <h2 id="branch-title">Rami</h2>
          <button type="button" className="icon-button" aria-label="Chiudi" onClick={onClose}><Icon name="close" /></button>
        </header>
        <div className="branch-tree">
          <svg width={x(6) + 12} height={rows.length * ROW} aria-hidden="true">
            {rows.map((row, index) => {
              if (row.parent < 0) return null;
              const from = x(rows[row.parent].depth);
              const to = x(row.depth);
              const bend = Math.min(16, ROW / 2);
              return <path key={index} data-lit={lit.has(index)} pathLength={1} style={{ '--i': index } as CSSProperties}
                d={`M${from} ${y(row.parent)}V${y(index) - bend}Q${from} ${y(index)} ${from + bend} ${y(index)}H${to}`} />;
            })}
          </svg>
          <ol>
            {rows.map((row, index) => (
              <li key={row.id ?? `tratto-${index}`} className="branch-row" data-lit={lit.has(index)} data-current={row.id === activeId} style={{ '--x': `${x(row.depth)}px`, '--i': index } as CSSProperties}>
                <i aria-hidden="true" />
                {row.id ? (
                  <button type="button" autoFocus={row.id === activeId} aria-current={row.id === activeId ? 'true' : undefined} onClick={() => { onPick(row.id!); onClose(); }}>
                    <span>{row.label}</span><time dateTime={new Date(row.updatedAt).toISOString()}>{when(row.updatedAt)}</time>
                  </button>
                ) : <p>{row.label}</p>}
                {row.id && several && (
                  <button type="button" className="icon-button small" data-confirm={doomed === row.id} aria-label={doomed === row.id ? 'Conferma eliminazione del ramo' : 'Elimina ramo'}
                    onBlur={() => setDoomed(null)} onClick={() => { if (doomed !== row.id) { setDoomed(row.id); return; } setDoomed(null); onRemove(row.id!); }}><Icon name={doomed === row.id ? 'check' : 'trash'} size={16} /></button>
                )}
              </li>
            ))}
          </ol>
        </div>
      </m.section>
    </m.div>
  );
}

// #endregion
