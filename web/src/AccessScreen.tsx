/**
 * @module web/AccessScreen
 * @description L'AI risponde solo al suo proprietario: un browser o un'app nuovi entrano una volta con un codice. Caricata solo quando serve.
 */
import { useState } from 'react';
import { m } from 'framer-motion';
import { SHEET } from './motion';

export function AccessScreen({ enroll, onEntered }: { enroll: (code: string) => Promise<void>; onEntered: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const enter = async () => {
    setBusy(true); setError('');
    try { await enroll(code); onEntered(); }
    catch (failure) { setError(String((failure as Error)?.message || 'Accesso non riuscito.')); }
    finally { setBusy(false); }
  };
  return (
    <div className="overlay" role="presentation">
      <m.section className="sheet glass" role="dialog" aria-modal="true" aria-labelledby="access-title"
        initial={SHEET.initial} animate={SHEET.animate} transition={SHEET.transition}>
        <form className="access-form" onSubmit={(event) => { event.preventDefault(); void enter(); }}>
          <header><h2 id="access-title">Questa AI è privata</h2></header>
          <input className="field access-code" aria-label="Codice di accesso" placeholder="Codice" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} autoFocus maxLength={12}
            value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} required />
          {error && <p className="pair-error" role="alert">{error}</p>}
          <button type="submit" className="live-cta pair-submit" disabled={busy || code.replace(/[^A-Z0-9]/g, '').length < 8}>{busy ? 'Un attimo…' : 'Entra'}</button>
          <p className="muted access-own">NexusNXS è open source:&nbsp;<a href="https://github.com/lapob/nexus-ai" target="_blank" rel="noreferrer">puoi averne una tua</a>.</p>
        </form>
      </m.section>
    </div>
  );
}