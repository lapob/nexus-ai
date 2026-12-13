/**
 * @module web/PairingScreen
 * @description Associazione del telefono al server (ingresso privato), caricata solo quando serve: non pesa
 * sull'avvio di chi è già collegato.
 */
import { useCallback, useEffect, useState } from 'react';
import { m } from 'framer-motion';
import { SHEET } from './motion';
import { pairDevice } from './paired';
/**
 * Associazione di questo dispositivo al PC (ingresso privato). Il link del QR
 * porta già il codice (#pair=…&device=…): in quel caso l'associazione parte da sola.
 */
export function PairingScreen({ onPaired }: { onPaired: () => void }) {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const [code, setCode] = useState(fragment.get('pair') || '');
  const [name, setName] = useState(fragment.get('device') || 'Telefono');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pair = useCallback(async (value: string, device: string) => {
    setBusy(true); setError('');
    try {
      await pairDevice(value, device);
      history.replaceState(null, '', window.location.pathname);
      onPaired();
    } catch (failure) { setError(String((failure as Error)?.message || 'Associazione non riuscita.')); }
    finally { setBusy(false); }
  }, [onPaired]);
  useEffect(() => { if (fragment.get('pair')) void pair(fragment.get('pair')!, fragment.get('device') || 'Telefono'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="overlay" role="presentation">
      <m.form className="sheet glass" role="dialog" aria-modal="true" aria-labelledby="pair-title" onSubmit={(event) => { event.preventDefault(); void pair(code, name); }}
        initial={SHEET.initial} animate={SHEET.animate} transition={SHEET.transition}>
        <header><h2 id="pair-title">Collega questo dispositivo</h2></header>
        <p className="muted">Inserisci il codice di associazione mostrato nell’app desktop, in Impostazioni → Telefono. Il collegamento è privato e revocabile.</p>
        <label htmlFor="pair-code">Codice</label>
        <input id="pair-code" className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={12} value={code} onChange={(event) => setCode(event.target.value)} required />
        <label htmlFor="pair-name">Nome del dispositivo</label>
        <input id="pair-name" className="field" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        {error && <p className="pair-error" role="alert">{error}</p>}
        <button type="submit" className="live-cta pair-submit" disabled={busy || !code.trim()}>{busy ? 'Collego…' : 'Collega'}</button>
      </m.form>
    </div>
  );
}
