/**
 * @module web/GeneratedImage
 * @description Scheda dell'immagine generata: anteprima cosmica con tempo trascorso durante la creazione, poi
 * l'immagine con zoom a schermo intero, download, variante e prompt effettivo.
 */
import { lang } from './locale.ts';
import { AnimatePresence, m } from 'framer-motion';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from './back-stack';
import { Icon } from './Icon';
import { imageUrl } from './imagine';
import { shownImageId, type ImageNotice } from './store';
import { Thumb } from './Thumb';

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
            {active && <Thumb group={`intensity-${notice.id}`} className="gen-intensity-thumb" />}
            <span className="gen-intensity-label">{busy ? <span className="gen-intensity-spinner" aria-hidden="true" /> : null}{label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Confronto prima/dopo: l'originale a sinistra della linea, la modifica a destra. Si trascina con dito o
 * mouse ovunque sull'immagine; da tastiera è un normale cursore (frecce, Home, Fine).
 */
function CompareSlider({ after, before, alt, width, height }: { after: string; before: string; alt: string; width: number; height: number }) {
  const [split, setSplit] = useState(50);
  const box = useRef<HTMLDivElement>(null);
  const follow = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect?.width) return;
    setSplit(Math.round(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)) * 10) / 10);
  };
  return (
    <div ref={box} className="gen-compare" style={{ '--split': `${split}%` } as CSSProperties}
      onPointerDown={(event) => { if ((event.target as HTMLElement).tagName === 'INPUT') return; event.currentTarget.setPointerCapture(event.pointerId); follow(event.clientX); }}
      onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) follow(event.clientX); }}>
      <img src={after} alt={alt} width={width} height={height} decoding="async" draggable={false} />
      <img className="gen-compare-before" src={before} alt="" aria-hidden="true" width={width} height={height} decoding="async" draggable={false} />
      <span className="gen-compare-tag before" aria-hidden="true">Prima</span>
      <span className="gen-compare-tag after" aria-hidden="true">Dopo</span>
      <span className="gen-compare-line" aria-hidden="true"><span className="gen-compare-knob"><Icon name="chevrons" size={16} /></span></span>
      <input className="gen-compare-range" type="range" min={0} max={100} step={1} value={split} aria-label="Confronto prima e dopo"
        aria-valuetext={`${Math.round(split)}% originale`} onChange={(event) => setSplit(Number(event.currentTarget.value))} />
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
  const [comparing, setComparing] = useState(false);
  const [beforeUrl, setBeforeUrl] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const comparable = (notice.kind === 'edit' || notice.kind === 'upscale') && !!notice.source;

  // L'originale si carica solo quando si apre il confronto.
  useEffect(() => {
    if (!comparing || !notice.source || beforeUrl) return;
    let alive = true;
    void imageUrl(notice.source).then((value) => { if (!alive) return; if (value) setBeforeUrl(value); else setComparing(false); });
    return () => { alive = false; };
  }, [comparing, notice.source, beforeUrl]);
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
  useBackLayer(zoomed, closeZoom);
  const fileName = `nexusnxs-${new Date(notice.startedAt).toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`;
  const shape = SIZE_CLASS[notice.size] ?? 'square';

  if (notice.status === 'generating') {
    return (
      <figure className={`gen-image pending ${shape}`} data-ratio={notice.size} aria-busy="true">
        <div className="gen-canvas" role="img" aria-label="Immagine in creazione">
          <span className="gen-aurora" aria-hidden="true" /><span className="gen-grain" aria-hidden="true" />
          <span className="gen-status"><Icon name={notice.kind === 'upscale' ? 'maximize' : notice.kind === 'edit' ? 'pencil' : 'sparkles'} size={16} />
            {notice.kind === 'upscale' ? 'Ingrandisco in 4K…' : notice.kind === 'edit' ? 'Modifico l’immagine…' : 'Creo l’immagine…'} <b>{elapsed.toFixed(0)} s</b></span>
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
      {comparing && url && beforeUrl ? (
        <CompareSlider after={url} before={beforeUrl} alt={notice.refined || notice.base || notice.prompt}
          width={Number(notice.size.split('x')[0])} height={Number(notice.size.split('x')[1])} />
      ) : (
        <button ref={trigger} type="button" className="gen-open" aria-label="Apri l’immagine a schermo intero" onClick={() => setZoomed(true)}>
          {url ? <img key={shownId} src={url} alt={notice.refined || notice.base || notice.prompt} width={Number(notice.size.split('x')[0])} height={Number(notice.size.split('x')[1])} decoding="async"
            onLoad={(event) => setNatural(`${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`)} /> : <span className="gen-canvas" />}
        </button>
      )}
      {notice.kind === 'edit' && (onIntensity || notice.alternatives?.length) ? <IntensityPicker notice={notice} onIntensity={onIntensity} /> : null}
      <figcaption>
        <span className="gen-meta"><Icon name={notice.kind === 'upscale' ? 'maximize' : notice.kind === 'edit' ? 'pencil' : 'image'} size={15} />
          {natural ?? notice.size.replace('x', ' × ')}{notice.seconds ? ` · ${notice.seconds.toLocaleString(lang, { maximumFractionDigits: 1 })} s` : ''}</span>
        <span className="gen-actions">
          {comparable && <button type="button" className={`icon-button${comparing ? ' active' : ''}`} aria-label="Confronta prima e dopo" aria-pressed={comparing} data-tip="Prima/dopo"
            onClick={() => setComparing((value) => !value)}><Icon name="eye" size={17} /></button>}
          {onEdit && <button type="button" className="icon-button" aria-label="Modifica a parole" data-tip="Modifica" onClick={onEdit}><Icon name="pencil" size={17} /></button>}
          {onUpscale && <button type="button" className="icon-button" aria-label="Ingrandisci in 4K" data-tip="4K" onClick={onUpscale}><Icon name="maximize" size={17} /></button>}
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
