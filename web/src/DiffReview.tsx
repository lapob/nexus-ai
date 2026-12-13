/**
 * @module web/DiffReview
 * @description Scheda di revisione delle azioni dell'agente nella chat, come una revisione del codice: per ogni file
 * le righe aggiunte e rimosse con numeri di riga e contesto; per i comandi la riga esatta e la cartella. Autorizza una
 * volta o rifiuta; senza risposta la richiesta scade e viene rifiutata dal processo principale. Caricata su richiesta.
 */
import { useEffect, useState } from 'react';
import type { ActionReview, ReviewFile } from './api';
import { Icon } from './Icon';

const RISK_LABEL: Record<ActionReview['risk'], string> = { low: 'Rischio basso', medium: 'Rischio medio', high: 'Rischio alto', critical: 'Rischio critico' };
const STATUS_LABEL: Record<Exclude<ActionReview['status'], 'pending'>, string> = { approved: 'Autorizzata', denied: 'Rifiutata', expired: 'Scaduta' };

function plural(count: number, one: string, many: string) { return `${count} ${count === 1 ? one : many}`; }

function headline(review: ActionReview) {
  if (review.command) return review.tool === 'run_shell' ? 'Comando di sistema' : 'Esegui comando';
  if (review.files.length) {
    const created = review.files.every((file) => file.status === 'created');
    return `${created ? 'Crea' : 'Modifica'} ${plural(review.files.length, 'file', 'file')}`;
  }
  return review.label;
}

/** Secondi rimasti prima che la richiesta scada (aggiornati ogni secondo solo mentre è aperta). */
function useRemaining(expiresAt: number, active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [active]);
  return Math.max(0, Math.round((expiresAt - now) / 1000));
}

function FileDiff({ file, open, onToggle }: { file: ReviewFile; open: boolean; onToggle: () => void }) {
  const name = file.path.split('/').pop() || file.path;
  const folder = file.path.slice(0, file.path.length - name.length);
  return (
    <section className="review-file" data-open={open}>
      <button type="button" className="review-file-head" aria-expanded={open} onClick={onToggle}>
        <Icon name="chevron" size={14} />
        <Icon name="file" size={15} />
        <span className="review-path" title={file.path}>{folder && <small>{folder}</small>}{name}</span>
        <span className="review-chip" data-kind={file.status}>{file.status === 'created' ? 'Nuovo' : 'Modificato'}</span>
        <span className="review-counts"><b>+{file.added}</b><i>−{file.removed}</i></span>
      </button>
      {/* Riquadro scorrevole (righe lunghe, telefono): raggiungibile da tastiera per scorrere con le frecce. */}
      {open && (
        <div className="review-code" role="table" tabIndex={0} aria-label={`Modifiche a ${file.path}`}>
          {file.note && <p className="review-note">{file.note}</p>}
          {!file.hunks.length && !file.note && <p className="review-note">Nessuna differenza nel contenuto.</p>}
          {file.hunks.map((hunk, index) => (
            <div key={index} role="rowgroup">
              <div className="review-hunk" role="row"><span role="cell">{file.status === 'created' ? 'Nuovo file' : `Dalla riga ${hunk.newStart || hunk.oldStart}`}</span></div>
              {hunk.lines.map((line, at) => (
                <div key={at} className="review-line" data-kind={line.kind === '+' ? 'add' : line.kind === '-' ? 'del' : 'ctx'} role="row">
                  <span className="review-num" role="cell" aria-hidden="true">{line.old ?? ''}</span>
                  <span className="review-num" role="cell" aria-hidden="true">{line.new ?? ''}</span>
                  <span className="review-sign" role="cell" aria-label={line.kind === '+' ? 'aggiunta' : line.kind === '-' ? 'rimossa' : undefined}>{line.kind === ' ' ? '' : line.kind === '-' ? '−' : '+'}</span>
                  <code role="cell">{line.text || ' '}</code>
                </div>
              ))}
            </div>
          ))}
          {file.truncated && <p className="review-note">Anteprima ridotta: le statistiche contano tutte le righe.</p>}
        </div>
      )}
    </section>
  );
}

function ReviewCard({ review, onDecide }: { review: ActionReview; onDecide: (ticketId: string, approved: boolean) => Promise<boolean> }) {
  const pending = review.status === 'pending';
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set(review.files.length <= 3 ? review.files.map((file) => file.path) : review.files.slice(0, 1).map((file) => file.path)));
  const remaining = useRemaining(review.expiresAt, pending && !lost);
  const expired = pending && (lost || remaining === 0);
  const status = expired ? 'expired' : review.status;
  const added = review.files.reduce((total, file) => total + file.added, 0);
  const removed = review.files.reduce((total, file) => total + file.removed, 0);
  const decide = async (approved: boolean) => {
    setBusy(true);
    const accepted = await onDecide(review.ticketId, approved);
    setBusy(false);
    if (!accepted) setLost(true);
  };
  return (
    <article className="review-card" data-status={status} data-risk={review.risk} data-nexo-avoid={status === 'pending' ? '' : undefined} aria-label={`Revisione: ${headline(review)}`}>
      <header className="review-head">
        <span className="review-icon" aria-hidden="true"><Icon name={review.command ? 'command' : 'code'} size={16} /></span>
        <span className="review-title">
          <strong>{headline(review)}</strong>
          <small>{status === 'pending' ? `${RISK_LABEL[review.risk]} · ${review.rollback === 'automatic' ? 'ripristinabile' : 'ripristino non automatico'}` : STATUS_LABEL[status]}</small>
        </span>
        {review.files.length > 0 && <span className="review-counts"><b>+{added}</b><i>−{removed}</i></span>}
      </header>
      {review.command && (
        <div className="review-command">
          <code>{review.command}</code>
          {review.cwd && <small>Cartella: {review.cwd === '.' ? 'cartella di lavoro' : review.cwd}</small>}
        </div>
      )}
      {review.files.length > 0 && (
        <div className="review-files">
          {review.files.map((file) => (
            <FileDiff key={file.path} file={file} open={open.has(file.path)}
              onToggle={() => setOpen((current) => { const next = new Set(current); if (next.has(file.path)) next.delete(file.path); else next.add(file.path); return next; })} />
          ))}
        </div>
      )}
      {!review.command && !review.files.length && review.text && <pre className="review-text">{review.text}</pre>}
      {status === 'pending' ? (
        <footer className="review-actions">
          <span className="review-timer" aria-live="off">Scade tra {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</span>
          <button type="button" className="review-deny" disabled={busy} onClick={() => void decide(false)}><Icon name="close" size={15} />Rifiuta</button>
          <button type="button" className="review-allow" aria-label="Autorizza una volta" disabled={busy} onClick={() => void decide(true)}><Icon name="check" size={15} />Autorizza<span className="review-once"> una volta</span></button>
        </footer>
      ) : (
        <div className="review-result" role="status"><Icon name={status === 'approved' ? 'check' : 'close'} size={15} />{status === 'approved' ? 'Autorizzata una volta ed eseguita' : status === 'expired' ? 'Scaduta senza risposta: non eseguita' : 'Rifiutata: non eseguita'}</div>
      )}
    </article>
  );
}

export default function DiffReview({ reviews, onDecide }: { reviews: ActionReview[]; onDecide: (ticketId: string, approved: boolean) => Promise<boolean> }) {
  return <div className="review-stack">{reviews.map((review) => <ReviewCard key={review.ticketId} review={review} onDecide={onDecide} />)}</div>;
}
