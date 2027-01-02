/**
 * @module web/DiffReview
 * @description Scheda di revisione delle azioni dell'agente nella chat, come una revisione del codice: per ogni file
 * le righe aggiunte e rimosse con numeri di riga e contesto; per i comandi la riga esatta e la cartella. Autorizza una
 * volta o rifiuta; senza risposta la richiesta scade e viene rifiutata dal processo principale. Per le scritture di file
 * ogni blocco si può escludere (come in una revisione del codice): il processo principale ricostruisce il file con i soli
 * blocchi accettati. Caricata su richiesta.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ActionReview, ApprovalOutcome, HunkSelection, ReviewFile, WriteCheck } from './api';
import { Icon } from './Icon';
import { say } from './locale';
import { highlightLine, langOf, type LineState, type Segment } from './highlight';

const RISK_LABEL: Record<ActionReview['risk'], string> = { low: 'Rischio basso', medium: 'Rischio medio', high: 'Rischio alto', critical: 'Rischio critico' };
const STATUS_LABEL: Record<Exclude<ActionReview['status'], 'pending'>, string> = { approved: 'Autorizzata', denied: 'Rifiutata', expired: 'Scaduta' };

function plural(count: number, one: string, many: string) { return `${count} ${count === 1 ? one : many}`; }

function headline(review: ActionReview) {
  if (review.command) return review.tool === 'run_shell' ? 'Comando di sistema' : 'Esegui comando';
  if (review.files.length) {
    const created = review.files.every((file) => file.status === 'created');
    return `${created ? 'Crea' : 'Modifica'} ${plural(review.files.length, 'file', 'file')}`;
  }
  return say(review.label);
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

/** Esito della verifica automatica dopo la scrittura: sintassi controllata senza eseguire il codice. */
function CheckResult({ check }: { check: WriteCheck }) {
  const failed = check.status === 'failed';
  return (
    <div className="review-check" data-status={check.status} role="status">
      <Icon name={failed ? 'alert' : 'check'} size={14} />
      <span>{failed ? `Errore di sintassi segnalato all’agente` : `Sintassi verificata · ${plural(check.checked, 'file', 'file')}`}</span>
      {failed && (
        <ul>
          {check.errors.map((error, index) => (
            <li key={index}><code>{error.file}{error.line ? `:${error.line}` : ''}</code>{error.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Decide = (ticketId: string, approved: boolean, selection?: HunkSelection) => Promise<ApprovalOutcome>;

function FileDiff({ file, open, onToggle, excluded, onExclude, settled = false }: { file: ReviewFile; open: boolean; onToggle: () => void; excluded?: Set<number>; onExclude?: (hunk: number) => void; settled?: boolean }) {
  const name = file.path.split('/').pop() || file.path;
  const folder = file.path.slice(0, file.path.length - name.length);
  // Colori per linguaggio, calcolati una volta per file e solo quando il riquadro è aperto.
  const colored = useMemo<Segment[][][] | null>(() => {
    if (!open) return null;
    const lang = langOf(file.path);
    return file.hunks.map((hunk) => {
      let state: LineState = { block: false };
      return hunk.lines.map((line) => { const result = highlightLine(line.text, lang, state); state = result.state; return result.segments; });
    });
  }, [open, file]);
  const summary = (
    <>
      <Icon name="file" size={15} />
      <span className="review-path" title={file.path}>{folder && <small>{folder}</small>}{name}</span>
      <span className="review-chip" data-kind={file.status}>{file.status === 'created' ? 'Nuovo' : 'Modificato'}</span>
      <span className="review-counts"><b>+{file.added}</b><i>−{file.removed}</i></span>
    </>
  );
  // Dopo la decisione la cronologia conserva solo i conteggi: la riga del file resta un riepilogo, non si apre.
  if (settled && !file.hunks.length && !file.note) return <section className="review-file" data-open={false}><div className="review-file-head" data-static="true">{summary}</div></section>;
  return (
    <section className="review-file" data-open={open}>
      <button type="button" className="review-file-head" aria-expanded={open} onClick={onToggle}>
        <Icon name="chevron" size={14} />
        {summary}
      </button>
      {/* Riquadro scorrevole (righe lunghe, telefono): raggiungibile da tastiera per scorrere con le frecce. */}
      {open && (
        <div className="review-code" role={file.hunks.length ? 'table' : undefined} tabIndex={0} aria-label={`Modifiche a ${file.path}`}>
          {file.note && <p className="review-note">{file.note}</p>}
          {!file.hunks.length && !file.note && <p className="review-note">Nessuna differenza nel contenuto.</p>}
          {file.hunks.map((hunk, index) => (
            <div key={index} role="rowgroup" data-excluded={excluded?.has(index) || undefined}>
              <div className="review-hunk" role="row">
                <span role="cell">{file.status === 'created' ? 'Nuovo file' : `Dalla riga ${hunk.newStart || hunk.oldStart}`}</span>
                {onExclude && (
                  <span role="cell" className="review-hunk-toggle">
                    <button type="button" aria-pressed={!excluded?.has(index)} onClick={() => onExclude(index)}
                      aria-label={`${excluded?.has(index) ? 'Escluso' : 'Incluso'}: blocco ${index + 1} di ${file.path}`}>
                      <Icon name={excluded?.has(index) ? 'plus' : 'check'} size={13} />{excluded?.has(index) ? 'Escluso' : 'Incluso'}
                    </button>
                  </span>
                )}
              </div>
              {hunk.lines.map((line, at) => (
                <div key={at} className="review-line" data-kind={line.kind === '+' ? 'add' : line.kind === '-' ? 'del' : 'ctx'} role="row">
                  <span className="review-num" role="cell" aria-hidden="true">{line.old ?? ''}</span>
                  <span className="review-num" role="cell" aria-hidden="true">{line.new ?? ''}</span>
                  <span className="review-sign" role="cell" aria-label={line.kind === '+' ? 'aggiunta' : line.kind === '-' ? 'rimossa' : undefined}>{line.kind === ' ' ? '' : line.kind === '-' ? '−' : '+'}</span>
                  <code role="cell">{line.text ? (colored?.[index]?.[at] ?? [[null, line.text]]).map(([token, value], part) => token ? <span key={part} className={`tk-${token}`}>{value}</span> : value) : ' '}</code>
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

function ReviewCard({ review, onDecide }: { review: ActionReview; onDecide: Decide }) {
  const pending = review.status === 'pending';
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [error, setError] = useState('');
  // Blocchi esclusi per file. Si può scegliere solo su scritture di file mostrate per intero.
  const [excluded, setExcluded] = useState<Record<string, number[]>>({});
  const choosable = (file: ReviewFile) => selectable && !file.truncated && !file.note && file.hunks.length > 0;
  const total = review.files.reduce((sum, file) => sum + file.hunks.length, 0);
  const skipped = Object.values(excluded).reduce((sum, list) => sum + list.length, 0);
  const toggleHunk = (path: string, hunk: number) => setExcluded((current) => {
    const list = current[path] ?? [];
    return { ...current, [path]: list.includes(hunk) ? list.filter((item) => item !== hunk) : [...list, hunk].sort((a, b) => a - b) };
  });
  const [open, setOpen] = useState<Set<string>>(() => new Set(review.files.length <= 3 ? review.files.map((file) => file.path) : review.files.slice(0, 1).map((file) => file.path)));
  const remaining = useRemaining(review.expiresAt, pending && !lost);
  const expired = pending && (lost || remaining === 0);
  const status = expired ? 'expired' : review.status;
  // Blocchi sceglibili solo finché la richiesta è davvero aperta (non scaduta né persa).
  const selectable = status === 'pending' && (review.tool === 'write_file' || review.tool === 'write_files');
  const added = review.files.reduce((total, file) => total + file.added, 0);
  const removed = review.files.reduce((total, file) => total + file.removed, 0);
  const decide = async (approved: boolean) => {
    setBusy(true); setError('');
    const files = Object.entries(excluded).filter(([, list]) => list.length).map(([path, rejected]) => ({ path, rejected }));
    const outcome = await onDecide(review.ticketId, approved, approved && files.length ? { files } : undefined);
    setBusy(false);
    // Un errore dell'applicazione parziale (es. file cambiato nel frattempo) lascia la richiesta aperta.
    if (outcome.error) setError(outcome.error);
    else if (!outcome.accepted) setLost(true);
  };
  return (
    <article className="review-card" data-status={status} data-risk={review.risk} data-nexo-avoid="" aria-label={`Revisione: ${headline(review)}`}>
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
            <FileDiff key={file.path} file={file} open={open.has(file.path)} settled={status !== 'pending'} excluded={new Set(excluded[file.path] ?? [])}
              onExclude={choosable(file) && total > 1 ? (hunk) => toggleHunk(file.path, hunk) : undefined}
              onToggle={() => setOpen((current) => { const next = new Set(current); if (next.has(file.path)) next.delete(file.path); else next.add(file.path); return next; })} />
          ))}
        </div>
      )}
      {!review.command && !review.files.length && review.text && <pre className="review-text">{review.text}</pre>}
      {status === 'pending' ? (
        <footer className="review-actions">
          {error ? <span className="review-error" role="alert">{error}</span>
            : <span className="review-timer" aria-live="off">{skipped ? `${plural(total - skipped, 'blocco', 'blocchi')} su ${total}` : `Scade tra ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`}</span>}
          <button type="button" className="review-deny" disabled={busy} onClick={() => void decide(false)}><Icon name="close" size={15} />Rifiuta</button>
          {skipped ? (
            <button type="button" className="review-allow" disabled={busy || skipped >= total} onClick={() => void decide(true)}
              aria-label={`Applica ${plural(total - skipped, 'blocco', 'blocchi')} su ${total}`}><Icon name="check" size={15} /><span>Applica {total - skipped}<span className="review-once"> su {total}</span></span></button>
          ) : (
            <button type="button" className="review-allow" aria-label="Autorizza una volta" disabled={busy} onClick={() => void decide(true)}><Icon name="check" size={15} /><span>Autorizza<span className="review-once"> una volta</span></span></button>
          )}
        </footer>
      ) : (
        <div className="review-result" role="status"><Icon name={status === 'approved' ? 'check' : 'close'} size={15} />{status === 'approved'
          ? (review.applied !== undefined && review.total !== undefined && review.applied < review.total ? `Applicata in parte: ${plural(review.applied, 'blocco', 'blocchi')} su ${review.total}` : 'Autorizzata una volta ed eseguita')
          : status === 'expired' ? 'Scaduta senza risposta: non eseguita' : review.decidedBy === 'phone' ? 'Rifiutata dal telefono: non eseguita' : 'Rifiutata: non eseguita'}</div>
      )}
      {status === 'approved' && review.check && <CheckResult check={review.check} />}
    </article>
  );
}

export default function DiffReview({ reviews, onDecide }: { reviews: ActionReview[]; onDecide: Decide }) {
  return <div className="review-stack">{reviews.map((review) => <ReviewCard key={review.ticketId} review={review} onDecide={onDecide} />)}</div>;
}
