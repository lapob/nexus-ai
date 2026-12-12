/**
 * @module web/Settings
 * @description Impostazioni e preferenze (risposte, tono, lingua, microfono, cancellazione dati locali) con le informazioni
 * legali e open source. Caricato alla prima apertura: resta fuori dal modulo d'ingresso.
 */
import { m } from 'framer-motion';
import { SHEET, VEIL } from './motion';
import { Suspense, lazy, useEffect, useState } from 'react';
import type { Preferences } from './api';
import { Icon, type IconName } from './Icon';
import { confirmDialog } from './confirm';
import { platform } from './platform';
import { clearAll, getState, setState } from './store';
import { loadChunk } from './chunks';

const loadVoice = loadChunk(() => import('./voice'));
const Select = lazy(loadChunk(() => import('./Select').then((module) => ({ default: module.Select }))));

/** AGPL §13: chi usa il servizio in rete deve poter raggiungere il codice sorgente corrispondente. */
export const SOURCE_URL = 'https://github.com/lapob/nexus-ai';
export const LEGAL_LINKS: ReadonlyArray<{ href: string; label: string; icon: IconName }> = [
  { href: SOURCE_URL, label: 'Codice sorgente', icon: 'code' },
  { href: `${SOURCE_URL}/blob/main/LICENSE`, label: 'Licenza AGPL-3.0', icon: 'scale' },
  { href: `${SOURCE_URL}/blob/main/THIRD_PARTY_NOTICES.md`, label: 'Licenze di terze parti', icon: 'list' },
  { href: 'https://nexusnxs.com/privacy', label: 'Privacy', icon: 'shield' },
  { href: 'https://nexusnxs.com/terms', label: 'Termini d’uso', icon: 'file' }
];

/** Scelta del microfono per dettatura e voce live; resta solo su questo dispositivo. */
function MicrophonePicker() {
  const [devices, setDevices] = useState<Array<{ id: string; label: string }>>([]);
  const [selected, setSelected] = useState('');
  useEffect(() => {
    let alive = true;
    void loadVoice().then((voice) => { if (alive) setSelected(voice.preferredMicrophone()); return voice.listMicrophones(); })
      .then((list) => { if (alive) setDevices(list); }).catch(() => null);
    return () => { alive = false; };
  }, []);
  if (devices.length < 2) return null;
  return (
    <>
      <label htmlFor="microphone">Microfono</label>
      <Suspense fallback={<div className="field select-trigger" aria-hidden="true" />}><Select id="microphone" className="field" value={selected}
        onChange={(value) => { void loadVoice().then((voice) => voice.setPreferredMicrophone(value)); setSelected(value); }}
        options={[{ value: '', label: 'Predefinito di sistema' }, ...devices.map((device) => ({ value: device.id, label: device.label }))]} /></Suspense>
    </>
  );
}

export function Settings({ preferences, onClose, onCleared }: { preferences: Preferences; onClose: () => void; onCleared: () => void }) {
  const set = (patch: Partial<Preferences>) => setState((state) => ({ ...state, preferences: { ...state.preferences, ...patch } }));
  const option = <K extends keyof Preferences>(key: K, values: Array<[Preferences[K], string]>) => (
    <div className="segmented" role="radiogroup">
      {values.map(([value, label]) => (
        <button key={String(value)} type="button" role="radio" aria-checked={preferences[key] === value} data-active={preferences[key] === value}
          onClick={() => set({ [key]: value } as Partial<Preferences>)}>{label}</button>
      ))}
    </div>
  );
  return (
    <m.div className="overlay" role="presentation" onMouseDown={onClose} {...VEIL}>
      <m.section className="sheet glass" role="dialog" aria-modal="true" aria-labelledby="settings-title" onMouseDown={(event) => event.stopPropagation()}
        {...SHEET}>
        <header><h2 id="settings-title">Impostazioni e preferenze</h2><button type="button" className="icon-button" aria-label="Chiudi" onClick={onClose}><Icon name="close" /></button></header>
        <label>Lunghezza delle risposte</label>
        {option('responseStyle', [['concise', 'Concise'], ['natural', 'Naturali'], ['detailed', 'Dettagliate']])}
        <label>Tono</label>
        {option('tone', [['neutral', 'Equilibrato'], ['warm', 'Caloroso'], ['direct', 'Diretto']])}
        <label>Lingua</label>
        {option('responseLanguage', [['auto', 'Auto'], ['it', 'IT'], ['en', 'EN'], ['es', 'ES'], ['fr', 'FR'], ['de', 'DE']])}
        <MicrophonePicker />
        <p className="muted">Le preferenze accompagnano le richieste; nome e dati personali non vengono inviati.</p>
        <button type="button" className="danger" onClick={async () => {
          if (!await confirmDialog({ title: 'Cancellare tutte le conversazioni?', message: 'Le conversazioni salvate su questo dispositivo verranno eliminate. L’operazione non si può annullare.', confirmLabel: 'Cancella tutto', tone: 'danger' })) return;
          for (const conversation of getState().conversations) platform.removeConversation(conversation.id);
          clearAll(); await platform.forgetRemote(); onClose(); onCleared();
        }}><Icon name="trash" />Cancella dati locali</button>
        <nav className="legal-links" aria-label="Informazioni legali e open source">
          {LEGAL_LINKS.map((link) => (
            <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer"><Icon name={link.icon} size={16} /><span>{link.label}</span></a>
          ))}
        </nav>
        <p className="muted legal-note">NexusNXS è software libero sotto licenza AGPL-3.0: puoi studiarlo, modificarlo e ridistribuirlo.</p>
      </m.section>
    </m.div>
  );
}
