/**
 * @module web/BranchCompare
 * @description Due rami fianco a fianco: la parte in comune in una riga, poi ogni turno accanto al suo corrispondente. Sul
 * telefono le due colonne si scorrono col dito.
 */
import { useMemo } from 'react';
import { branchRows, compareBranches, wordChanges, type Piece } from './branches';
import { Markdown } from './Markdown';
import type { Conversation, Message } from './store';

/** Dello stesso turno: domanda con le parole diverse in luce, risposta impaginata. */
function Turn({ message, pieces }: { message: Message | null; pieces: Piece[] | null }) {
  if (!message) return <div className="compare-turn" data-empty="true" />;
  return (
    <div className="compare-turn" data-role={message.role}>
      {message.role === 'user'
        ? <p>{pieces ? pieces.map((piece, index) => (piece.changed ? <mark key={index}>{piece.text}</mark> : piece.text)) : message.content}</p>
        : <Markdown text={message.content} sources={message.sources} />}
    </div>
  );
}

export function BranchCompare({ active, other, onPick }: { active: Conversation; other: Conversation; onPick: (id: string) => void }) {
  const { shared, rows } = useMemo(() => compareBranches(active.messages, other.messages), [active, other]);
  const names = useMemo(() => { const list = branchRows([active, other]); return [active, other].map((item) => list.find((row) => row.id === item.id)?.label ?? item.title); }, [active, other]);
  return (
    <div className="compare" tabIndex={0} role="region" aria-label="Due rami a confronto">
      <div className="compare-grid">
        {[active, other].map((item, side) => (
          <div key={item.id} className="compare-head" data-current={side === 0}>
            <strong title={names[side]}>{names[side]}</strong>
            {side === 0 ? <small>Aperto</small> : <button type="button" className="ghost" onClick={() => onPick(item.id)}>Apri</button>}
          </div>
        ))}
        {shared > 0 && <p className="compare-shared">{shared === 1 ? '1 messaggio' : `${shared} messaggi`} in comune</p>}
        {rows.map(([left, right], index) => {
          const pieces = left?.role === 'user' && right?.role === 'user' ? wordChanges(left.content, right.content) : null;
          return [<Turn key={`a${index}`} message={left} pieces={pieces?.[0] ?? null} />, <Turn key={`b${index}`} message={right} pieces={pieces?.[1] ?? null} />];
        })}
      </div>
    </div>
  );
}
