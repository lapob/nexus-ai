/**
 * @module web/AgentExtras
 * @description Schede che compaiono solo in certe risposte (piano di lavoro dell'agente, avviso di memoria):
 * caricate a parte, precaricate a browser libero, così non pesano sull'avvio.
 */
import { useState, type CSSProperties } from 'react';
import type { PlanStep } from './api';
import { Icon } from './Icon';
import type { Message } from './store';
/**
 * Piano di lavoro dell'agente, aggiornato dal vivo: barra di avanzamento, passo corrente in luce scorrevole,
 * spunte che entrano con una molla. A lavoro finito si compatta nell'intestazione e resta apribile.
 */
export function PlanCard({ plan, live }: { plan: PlanStep[]; live: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const done = plan.filter((step) => step.status === 'done' || step.status === 'skipped').length;
  const complete = done === plan.length;
  const expanded = open ?? (live || !complete);
  const label = complete ? `Piano completato · ${plan.length} passi` : `Piano · ${done}/${plan.length}`;
  return (
    // Gruppo, non landmark: ogni risposta può avere il suo piano e più regioni omonime confondono la navigazione (axe landmark-unique).
    <div role="group" className="plan-card" data-live={live} data-complete={complete} aria-label="Piano di lavoro">
      <button type="button" className="plan-head" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
        <Icon name={complete ? 'check' : 'sparkles'} size={15} />
        <span>{label}</span>
        <span className="plan-progress" role="progressbar" aria-valuemin={0} aria-valuemax={plan.length} aria-valuenow={done} aria-label="Avanzamento del piano">
          <i style={{ '--plan-progress': `${(done / plan.length) * 100}%` } as CSSProperties} />
        </span>
        <span className="trail-chevron"><Icon name="chevron" size={14} /></span>
      </button>
      <div className="trail-body" data-open={expanded}>
        <ol className="plan-steps">
          {plan.map((step, index) => (
            <li key={`${index}-${step.title}`} data-status={step.status} style={{ '--i': index } as CSSProperties}>
              <span className="plan-mark" aria-hidden="true">{step.status === 'done' ? <Icon name="check" size={12} /> : null}</span>
              <span className={step.status === 'in_progress' && live ? 'shimmer' : undefined}>{step.title}</span>
              <span className="sr-only">{({ pending: 'da fare', in_progress: 'in corso', done: 'fatto', skipped: 'saltato' } as const)[step.status]}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/** Avviso in linea "Memoria aggiornata": cosa è stato ricordato, con Vedi (Impostazioni → Memoria) e Annulla. */
export function MemoryChip({ notice, onView, onUndo }: { notice: NonNullable<Message['memory']>; onView?: () => void; onUndo?: () => void | Promise<void> }) {
  const label = notice.undone ? 'Ricordo annullato'
    : notice.action === 'forget' ? (notice.count === 1 ? 'Ho dimenticato 1 ricordo' : `Ho dimenticato ${notice.count} ricordi`)
    : notice.action === 'update' ? 'Memoria aggiornata' : 'Memoria aggiornata';
  return (
    <div className="memory-chip" role="status" data-undone={Boolean(notice.undone)}>
      <Icon name={notice.undone ? 'undo' : 'memory'} size={15} />
      <span className="memory-text"><strong>{label}</strong>{notice.content && !notice.undone && notice.action !== 'forget' ? <span title={notice.content}>{notice.content}</span> : null}</span>
      {onView && <button type="button" className="memory-action" onClick={onView} title="Apri la memoria"><Icon name="eye" size={15} /><span>Vedi</span></button>}
      {onUndo && <button type="button" className="memory-action" onClick={() => void onUndo()} title="Annulla questo ricordo"><Icon name="undo" size={15} /><span>Annulla</span></button>}
    </div>
  );
}
