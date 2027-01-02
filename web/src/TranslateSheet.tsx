/**
 * @module web/TranslateSheet
 * @description Traduci un documento: scegli il file e la lingua, torna lo stesso documento con le parole cambiate. Il file
 * si legge e si ricompone qui; al motore arrivano solo i suoi brani.
 */
import { say } from './locale.ts';
import { m } from 'framer-motion';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import './translate-sheet.css';
import { authorized } from './api';
import { formatSize } from './attachments';
import { TRANSLATABLE, TRANSLATE_ACCEPT, openDocument } from './document-text';
import { Icon } from './Icon';
import { SHEET, VEIL } from './motion';
import { desktopBridge } from './platform';
import { Select } from './Select';
import { failure, translateSegments, type TranslateCall } from './translate';
import { LANGUAGES } from './translate-languages';

// #region Collegamento

const viaWeb: TranslateCall = async (request, signal) => {
  let response: Response;
  try { response = await authorized('/api/guest/translate', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) }); }
  catch (error) { signal.throwIfAborted(); throw failure(String((error as Error)?.message || 'Connessione persa.'), 'wait'); }
  const body = await response.json().catch(() => ({})) as { texts?: unknown; error?: string; status?: string };
  if (response.ok && Array.isArray(body.texts)) return body.texts.map(String);
  const message = body.error || 'Traduzione non riuscita.';
  if (response.status === 422) throw failure(message, 'incomplete');
  // Fila, avvio del motore o server appena irraggiungibile passano da soli; AI spenta e limite del giorno no.
  const passing = response.status === 429 ? !/domani/i.test(message) : response.status >= 502 && body.status !== 'paused';
  throw failure(message, passing ? 'wait' : undefined);
};

const viaDesktop: TranslateCall = async (request, signal) => {
  const stopped = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  try { return (await Promise.race([desktopBridge!.translateTexts(request), stopped]) as { texts: string[] }).texts; }
  catch (error) {
    signal.throwIfAborted();
    const message = String((error as Error)?.message || '').replace(/^Error invoking remote method '[^']*':\s*(?:\w*Error:\s*)?/, '') || 'Traduzione non riuscita.';
    throw failure(message, /non completata/i.test(message) ? 'incomplete' : /attendi|prepar|coda|occupat|raggiungibil/i.test(message) ? 'wait' : undefined);
  }
};

const CHOICE_KEY = 'nxs.translate.language';
const BOTH_KEY = 'nxs.translate.both';
const rememberedBoth = () => { try { return localStorage.getItem(BOTH_KEY) === '1'; } catch { return false; } };
const remembered = () => { try { const value = localStorage.getItem(CHOICE_KEY) ?? ''; return LANGUAGES.some((item) => item.value === value) ? value : 'en'; } catch { return 'en'; } };

function download(url: string, name: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

// #endregion

export function TranslateSheet({ initial, onClose }: { initial: File | null; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(initial);
  const [language, setLanguage] = useState(remembered);
  /** Originale e traduzione nello stesso file. */
  const [both, setBoth] = useState(rememberedBoth);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ url: string; name: string; left: number } | null>(null);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const work = useRef<AbortController | null>(null);
  const running = progress !== null;
  useEffect(() => () => work.current?.abort(), []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const choose = (next: File | undefined) => {
    if (!next || running) return;
    setResult(null);
    setError(TRANSLATABLE.test(next.name) ? '' : /\.pdf$/i.test(next.name) ? 'Un PDF non si può riscrivere: usa il file da cui è nato.' : 'Formato non supportato.');
    if (TRANSLATABLE.test(next.name)) setFile(next);
  };
  const run = async () => {
    if (!file) { pick.current?.click(); return; }
    const controller = new AbortController();
    work.current = controller;
    setError(''); setResult(null); setProgress(0);
    try {
      // Aperto ogni volta: una seconda lingua parte dal documento originale, non dalla traduzione.
      const opened = await openDocument(file, both);
      if (!opened.segments.length) throw new Error('Questo file non contiene testo da tradurre.');
      const { left } = await translateSegments(opened.segments, language, desktopBridge ? viaDesktop : viaWeb, { signal: controller.signal, onProgress: setProgress });
      const blob = await opened.save(language);
      controller.signal.throwIfAborted();
      const name = file.name.replace(/(\.[^.]+)$/, ` (${both ? 'originale e ' : ''}${LANGUAGES.find((item) => item.value === language)!.label.toLowerCase()})$1`);
      const url = URL.createObjectURL(blob);
      setResult({ url, name, left });
      download(url, name);
    } catch (cause) {
      if (!controller.signal.aborted) setError(say(String((cause as Error)?.message || 'Traduzione non riuscita.')));
    } finally { if (work.current === controller) { work.current = null; setProgress(null); } }
  };

  return (
    <m.div className="overlay" role="presentation" onMouseDown={() => { if (!running) onClose(); }} {...VEIL}>
      <m.section className="sheet glass translate-sheet" role="dialog" aria-modal="true" aria-labelledby="translate-title" onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); onClose(); } }} {...SHEET}>
        <header>
          <h2 id="translate-title">Traduci documento</h2>
          <button type="button" className="icon-button" aria-label="Chiudi" onClick={onClose}><Icon name="close" /></button>
        </header>
        <input ref={pick} type="file" accept={TRANSLATE_ACCEPT} hidden onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ''; }} />
        <button type="button" className="translate-file" autoFocus data-dragging={dragging} data-running={running} data-done={Boolean(result)} disabled={running} style={{ '--done': progress ?? (result ? 1 : 0) } as CSSProperties}
          onClick={() => pick.current?.click()}
          onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); setDragging(true); } }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(false); choose(event.dataTransfer.files[0]); }}>
          <Icon name={result ? 'check' : file ? 'file' : 'upload'} size={20} />
          <span><strong>{file?.name ?? (window.matchMedia('(pointer: coarse)').matches ? 'Scegli un documento' : 'Scegli o trascina un documento')}</strong><small>{file ? formatSize(file.size) : 'Word, PowerPoint, Excel, OpenDocument, testo, sottotitoli'}</small></span>
          {running && <output>{Math.round(progress * 100)}%</output>}
        </button>
        {error && <p className="translate-note" role="alert" data-tone="danger">{error}</p>}
        {result && result.left > 0 && <p className="translate-note" role="status">{result.left === 1 ? 'Un passaggio è rimasto' : `${result.left} passaggi sono rimasti`} nella lingua originale.</p>}
        <footer>
          <Select value={language} options={LANGUAGES} ariaLabel="Lingua della traduzione" className="field" onChange={(value) => { if (running) return; setLanguage(value); setResult(null); try { localStorage.setItem(CHOICE_KEY, value); } catch { /* resta per questa volta */ } }} />
          <button type="button" className="icon-button translate-both" aria-pressed={both} aria-label="Originale accanto alla traduzione" title="Originale accanto alla traduzione" disabled={running}
            onClick={() => { setBoth(!both); setResult(null); try { localStorage.setItem(BOTH_KEY, both ? '0' : '1'); } catch { /* resta per questa volta */ } }}><Icon name="columns" size={19} /></button>
          {running
            ? <button type="button" className="ghost" onClick={() => work.current?.abort()}><Icon name="stop" size={15} />Ferma</button>
            : result
              ? <button type="button" className="primary-small" onClick={() => download(result.url, result.name)}><Icon name="download" size={16} />Scarica</button>
              : <button type="button" className="primary-small" disabled={!file} onClick={() => void run()}>Traduci</button>}
        </footer>
      </m.section>
    </m.div>
  );
}
