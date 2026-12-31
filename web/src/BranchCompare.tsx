/**
 * @module web/BranchCompare
 * @description Due rami fianco a fianco: la parte in comune in una riga, poi ogni turno accanto al suo corrispondente. Le
 * parti delle risposte si scelgono con un tocco, nell'ordine in cui serviranno, e diventano una risposta sola.
 */
import { useMemo, useState, type MouseEvent } from 'react';
import { answerParts, mergePicks, type Pick, type Seam } from './branch-merge';
import { branchRows, compareBranches, wordChanges, type Piece } from './branch-tree';
import { Icon } from './Icon';
import { Markdown } from './Markdown';
import type { Conversation, Message } from './store';

interface Chosen extends Pick { key: string }

/** Una risposta divisa in parti: tutta l'area sceglie, tranne link, codice da copiare e testo che si sta selezionando. */
function Answer({ branch, message, chosen, onToggle }: { branch: Conversation; message: Message; chosen: Chosen[]; onToggle: (pick: Chosen) => void }) {
  const parts = useMemo(() => answerParts(message.content), [message.content]);
  const at = branch.messages.indexOf(message);
  return parts.map((text, index) => {
    const key = `${message.id}:${index}`;
    const place = chosen.findIndex((item) => item.key === key);
    const toggle = () => onToggle({ key, branch, at, text });
    return (
      <div key={key} className="compare-part" data-picked={place >= 0} onClick={(event: MouseEvent) => { if (!(event.target as Element).closest('a, button, input, summary') && !window.getSelection()?.toString()) toggle(); }}>
        <Markdown text={text} sources={message.sources} />
        <button type="button" className="compare-pick" aria-pressed={place >= 0} aria-label={place >= 0 ? `Parte scelta, numero ${place + 1}` : 'Scegli questa parte'} onClick={toggle}>
          {place >= 0 ? <b key={place}>{place + 1}</b> : <Icon name="plus" size={15} />}
        </button>
      </div>
    );
  });
}

/** Dello stesso turno: domanda con le parole diverse in luce, risposta impaginata. */
function Turn({ branch, message, pieces, chosen, onToggle }: { branch: Conversation; message: Message | null; pieces: Piece[] | null; chosen: Chosen[]; onToggle: (pick: Chosen) => void }) {
  if (!message) return <div className="compare-turn" data-empty="true" />;
  return (
    <div className="compare-turn" data-role={message.role}>
      {message.role === 'user'
        ? <p>{pieces ? pieces.map((piece, index) => (piece.changed ? <mark key={index}>{piece.text}</mark> : piece.text)) : message.content}</p>
        : message.error || message.image ? <Markdown text={message.content} sources={message.sources} /> : <Answer branch={branch} message={message} chosen={chosen} onToggle={onToggle} />}
    </div>
  );
}

export function BranchCompare({ active, other, onPick, onMerge }: { active: Conversation; other: Conversation; onPick: (id: string) => void; onMerge: (seam: Seam) => void }) {
  const { shared, rows } = useMemo(() => compareBranches(active.messages, other.messages), [active, other]);
  const names = useMemo(() => { const list = branchRows([active, other]); return [active, other].map((item) => list.find((row) => row.id === item.id)?.label ?? item.title); }, [active, other]);
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const toggle = (pick: Chosen) => setChosen((list) => (list.some((item) => item.key === pick.key) ? list.filter((item) => item.key !== pick.key) : [...list, pick]));
  return (
    <>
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
            return [<Turn key={`a${index}`} branch={active} message={left} pieces={pieces?.[0] ?? null} chosen={chosen} onToggle={toggle} />, <Turn key={`b${index}`} branch={other} message={right} pieces={pieces?.[1] ?? null} chosen={chosen} onToggle={toggle} />];
          })}
        </div>
      </div>
      {chosen.length > 0 && (
        <footer className="compare-merge">
          <button type="button" className="primary-small" disabled={chosen.length < 2} onClick={() => onMerge(mergePicks(chosen))}>{chosen.length < 2 ? 'Scegline un’altra' : `Unisci ${chosen.length} parti`}</button>
        </footer>
      )}
    </>
  );
}
