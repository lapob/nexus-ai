/**
 * @module web/GeneratedImage
 * @description Scheda dell'immagine generata: anteprima cosmica con tempo trascorso durante la creazione, poi
 * l'immagine con zoom a schermo intero, download, variante e prompt effettivo.
 */
import { AnimatePresence, m } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { imageUrl } from './imagine';
import { shownImageId, type ImageNotice } from './store';

const SIZE_CLASS: Record<string, string> = { '1024x1536': 'tall', '1536x1024': 'wide' };
/** Intensità di una modifica: la media è quella consegnata per prima (forza predefinita del server). */
const INTENSITIES = [{ label: 'Leggera', strength: 0.55 }, { label: 'Media', strength: 0 }, { label: 'Forte', strength: 0.88 }] as const;

function IntensityPicker({ notice, onIntensity }: { notice: ImageNotice; onIntensity?: (strength: number) => void }) {
  const shown = shownImageId(notice);
  return (
    <div className="gen-intensity" role="radiogroup" aria-label="Intensità della modifica">
      {INTENSITIES.map(({ label, strength }) => {
        const item = strength ? notice.alternatives?.find((alternative) => alternative.strength === strength) : null;
        const active = strength ? item?.status === 'done' && item.id === shown : shown === notice.id;
        const busy = item?.status === 'generating';
        return (
          <button key={label} type="button" role="radio" aria-checked={active} className={`gen-intensity-option${active ? ' active' : ''}${busy ? ' busy' : ''}`}
            disabled={busy || (!active && !onIntensity)} onClick={() => { if (!active) onIntensity?.(strength); }}>
            {active && <m.span layoutId={`intensity-${notice.id}`} className="gen-intensity-thumb" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
            <span className="gen-intensity-label">{busy ? <span className="gen-intensity-spinner" aria-hidden="true" /> : null}{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function useElapsed(since: number, active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active]);
  return Math.max(0, (now - since) / 1000);
}

export function GeneratedImage({ notice, onVariant, onRetry, onEdit, onUpscale, onIntensity }: { notice: ImageNotice; onVariant?: () => void; onRetry?: () => void; onEdit?: () => void; onUpscale?: () => void; onIntensity?: (strength: number) => void }) {
  const shownId = shownImageId(notice);
  const [url, setUrl] = useState<string | null>(null);
  // Dimensioni reali del file (dopo un ingrandimento non coincidono con il formato richiesto).
  const [natural, setNatural] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const elapsed = useElapsed(notice.startedAt, notice.status === 'generating');

  useEffect(() => {
    if (notice.status !== 'done') return;
    let alive = true;
    void imageUrl(shownId).then((value) => { if (!alive) return; setUrl(value); setMissing(!value); });
    return () => { alive = false; };
  }, [shownId, notice.status]);

  useEffect(() => {
    if (!zoomed) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setZoomed(false); trigger.current?.focus(); } };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [zoomed]);

  const closeZoom = () => { setZoomed(false); trigger.current?.focus(); };
  const fileName = `nexusnxs-${new Date(notice.startedAt).toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`;
  const shape = SIZE_CLASS[notice.size] ?? 'square';

  if (notice.status === 'generating') {
    return (
      <figure className={`gen-image pending ${shape}`} data-ratio={notice.size} aria-busy="true">
        <div className="gen-canvas" role="img" aria-label="Immagine in creazione">
          <span className="gen-aurora" aria-hidden="true" /><span className="gen-grain" aria-hidden="true" />
          <span className="gen-status"><Icon name={notice.kind === 'upscale' ? 'maximize' : notice.kind === 'edit' ? 'pencil' : 'sparkles'} size={16} />
            {notice.kind === 'upscale' ? 'Ingrandisco in 2K…' : notice.kind === 'edit' ? 'Modifico l’immagine…' : 'Creo l’immagine…'} <b>{elapsed.toFixed(0)} s</b></span>
        </div>
        <figcaption>{notice.kind === 'upscale' ? notice.base : notice.prompt}</figcaption>
      </figure>
    );
  }

  if (notice.status === 'error' || missing) {
    return (
      <figure className={`gen-image failed ${shape}`}>
        <div className="gen-canvas"><span className="gen-status"><Icon name="alert" size={16} />{missing ? 'Immagine non più disponibile su questo dispositivo.' : 'Immagine non completata.'}</span></div>
        <figcaption>{notice.prompt}{onRetry && <button type="button" className="inline-action" onClick={onRetry}><Icon name="retry" size={16} />Riprova</button>}</figcaption>
      </figure>
    );
  }

  return (
    <figure className={`gen-image ${shape}`}>
      <button ref={trigger} type="button" className="gen-open" aria-label="Apri l’immagine a schermo intero" onClick={() => setZoomed(true)}>
        {url ? <img key={shownId} src={url} alt={notice.refined || notice.base || notice.prompt} width={Number(notice.size.split('x')[0])} height={Number(notice.size.split('x')[1])} decoding="async"
          onLoad={(event) => setNatural(`${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`)} /> : <span className="gen-canvas" />}
      </button>
      {notice.kind === 'edit' && (onIntensity || notice.alternatives?.length) ? <IntensityPicker notice={notice} onIntensity={onIntensity} /> : null}
      <figcaption>
        <span className="gen-meta"><Icon name={notice.kind === 'upscale' ? 'maximize' : notice.kind === 'edit' ? 'pencil' : 'image'} size={15} />
          {natural ?? notice.size.replace('x', ' × ')}{notice.seconds ? ` · ${notice.seconds.toLocaleString('it-IT', { maximumFractionDigits: 1 })} s` : ''}</span>
        <span className="gen-actions">
          {onEdit && <button type="button" className="icon-button" aria-label="Modifica a parole" data-tip="Modifica" onClick={onEdit}><Icon name="pencil" size={17} /></button>}
          {onUpscale && <button type="button" className="icon-button" aria-label="Ingrandisci in 2K" data-tip="2K" onClick={onUpscale}><Icon name="maximize" size={17} /></button>}
          {url && <a className="icon-button" href={url} download={fileName} aria-label="Scarica l’immagine" data-tip="Scarica"><Icon name="download" size={17} /></a>}
          {onVariant && <button type="button" className="icon-button" aria-label="Crea una variante" data-tip="Variante" onClick={onVariant}><Icon name="shuffle" size={17} /></button>}
          {notice.refined && <button type="button" className="icon-button" aria-label="Mostra il prompt usato" aria-expanded={showPrompt} data-tip="Prompt" onClick={() => setShowPrompt((value) => !value)}><Icon name="wand" size={17} /></button>}
        </span>
      </figcaption>
      <AnimatePresence initial={false}>
        {showPrompt && notice.refined && (
          <m.p className="gen-prompt" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>{notice.refined}</m.p>
        )}
      </AnimatePresence>
      {createPortal(
        <AnimatePresence>
          {zoomed && url && (
            <m.div className="gen-zoom" role="dialog" aria-modal="true" aria-label="Immagine a schermo intero" onMouseDown={closeZoom}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <m.img src={url} alt={notice.prompt} initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 260, damping: 28 }} onMouseDown={(event) => event.stopPropagation()} />
              <span className="gen-zoom-bar" onMouseDown={(event) => event.stopPropagation()}>
                <a className="icon-button" href={url} download={fileName} aria-label="Scarica l’immagine"><Icon name="download" /></a>
                <button type="button" className="icon-button" aria-label="Chiudi" autoFocus onClick={closeZoom}><Icon name="close" /></button>
              </span>
            </m.div>
          )}
        </AnimatePresence>, document.body)}
    </figure>
  );
}
