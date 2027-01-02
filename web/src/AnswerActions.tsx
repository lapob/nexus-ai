/**
 * @module web/AnswerActions
 * @description Azioni sotto una risposta (voto, lettura, copia, rigenera, approfondisci, pannello, dirama). Caricato a parte dal modulo d'ingresso.
 */
import { lang } from './locale.ts';
import { useState } from 'react';
import { mindName } from './minds';
import { Icon } from './Icon';

const timeLabel = (at: number) => new Date(at).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function AnswerActions({ text, at, busy, onBranch, onOpen, onRetry, onSpeak, speaking, canSpeak, canDeepen, rating, onRate }: { text: string; at: number; busy?: boolean; onBranch?: () => void; onOpen?: () => void; onRetry: (deep: boolean) => void; onSpeak: () => void; speaking: boolean; canSpeak: boolean; canDeepen?: boolean; rating?: 'up' | 'down'; onRate?: (rating: 'up' | 'down') => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="answer-actions" inert={busy && !speaking} data-speaking={speaking}>
      <time className="stamp" dateTime={new Date(at).toISOString()}>{timeLabel(at)}</time>
      {onRate && <>
        <button type="button" className="icon-button small" aria-label="Risposta utile" aria-pressed={rating === 'up'} data-active={rating === 'up'} onClick={() => onRate('up')}><Icon name="thumbUp" /></button>
        <button type="button" className="icon-button small" aria-label="Risposta non utile" aria-pressed={rating === 'down'} data-active={rating === 'down'} onClick={() => onRate('down')}><Icon name="thumbDown" /></button>
      </>}
      {canSpeak && <button type="button" className="icon-button small" aria-label={speaking ? 'Interrompi lettura' : 'Leggi ad alta voce'} aria-pressed={speaking} onClick={onSpeak}><Icon name={speaking ? 'stop' : 'speaker'} /></button>}
      <button type="button" className="icon-button small" aria-label={copied ? 'Copiato' : 'Copia risposta'} onClick={async () => {
        try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 1400); } catch { /* clipboard negata */ }
      }}><Icon name={copied ? 'check' : 'copy'} /></button>
      <button type="button" className="icon-button small" aria-label="Rigenera risposta" title="Rigenera" onClick={() => onRetry(false)}><Icon name="retry" /></button>
      {canDeepen && <button type="button" className="icon-button small deepen" aria-label={`Rifai con ${mindName('deep')}`} title={`Rifai con ${mindName('deep')}, il modello più capace`} onClick={() => onRetry(true)}><Icon name="sparkles" /></button>}
      {onOpen && <button type="button" className="icon-button small" aria-label="Apri come documento nel pannello" title="Apri come documento" onClick={onOpen}><Icon name="panel" /></button>}
      {onBranch && <button type="button" className="icon-button small" aria-label="Dirama da qui" title="Dirama da qui: nuova conversazione fino a questa risposta" onClick={onBranch}><Icon name="branch" /></button>}
    </div>
  );
}
