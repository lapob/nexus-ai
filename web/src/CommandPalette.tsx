/**
 * @module web/CommandPalette
 * @description Palette dei comandi (Ctrl+K) e foglio delle scorciatoie (Ctrl+.): caricati alla prima apertura.
 */
import { m } from 'framer-motion';
import { useState } from 'react';
import { Icon, type IconName } from './Icon';
import { SHEET, SPRING, VEIL } from './motion';

export interface Action { id: string; label: string; hint?: string; icon?: IconName; run: () => void }

export function CommandPalette({ actions, onClose }: { actions: Action[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const needle = query.trim().toLocaleLowerCase('it');
  const filtered = actions.filter((action) => `${action.label} ${action.hint ?? ''}`.toLocaleLowerCase('it').includes(needle));
  const run = (action?: Action) => { if (!action) return; onClose(); action.run(); };
  return (
    <m.div className="overlay" role="presentation" onMouseDown={onClose} {...VEIL}>
      <m.div className="palette glass" role="dialog" aria-modal="true" aria-label="Comandi" onMouseDown={(event) => event.stopPropagation()}
        initial={{ opacity: 0, scale: 0.975, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.985, transition: { duration: 0.14 } }} transition={{ ...SPRING, stiffness: 520 }}>
        <input autoFocus value={query} placeholder="Cerca un comando o una conversazione…" aria-label="Cerca comandi" role="combobox" aria-expanded="true" aria-controls="palette-list"
          onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') { event.preventDefault(); setIndex((value) => Math.min(filtered.length - 1, value + 1)); }
            else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex((value) => Math.max(0, value - 1)); }
            else if (event.key === 'Enter') { event.preventDefault(); run(filtered[index]); }
          }} />
        <ul id="palette-list" role="listbox">
          {filtered.map((action, position) => (
            <li key={action.id} role="option" aria-selected={position === index} data-selected={position === index}
              onMouseEnter={() => setIndex(position)} onClick={() => run(action)}>
              {action.icon && <Icon name={action.icon} size={18} />}<span>{action.label}</span>{action.hint && <kbd>{action.hint}</kbd>}
            </li>
          ))}
          {filtered.length === 0 && <li className="muted">Nessun comando.</li>}
        </ul>
      </m.div>
    </m.div>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl+K', 'Comandi e conversazioni'], ['Ctrl+Maiusc+O', 'Nuova conversazione'], ['Ctrl+B', 'Mostra o nascondi la barra laterale'],
  ['Ctrl+Maiusc+L', 'Voce live'], ['Ctrl+Maiusc+Spazio', 'Barra rapida da qualsiasi programma (app desktop)'], ['Alt+Maiusc+Spazio', 'Chiedi sul testo selezionato in qualsiasi programma (app desktop)'], ['Ctrl+,', 'Impostazioni e preferenze'], ['Ctrl+.', 'Scorciatoie da tastiera'], ['Ctrl+Maiusc+F', 'Modalità focus: solo nucleo e messaggio'], ['/', 'Comandi rapidi nel messaggio'],
  ['Invio', 'Invia'], ['Maiusc+Invio', 'Vai a capo'], ['Esc', 'Chiudi pannelli, interrompi o esci dal focus']
];

export function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <m.div className="overlay" role="presentation" onMouseDown={onClose} {...VEIL}>
      <m.section className="sheet glass" role="dialog" aria-modal="true" aria-labelledby="keys-title" onMouseDown={(event) => event.stopPropagation()}
        {...SHEET}>
        <header><h2 id="keys-title">Scorciatoie da tastiera</h2><button type="button" className="icon-button" aria-label="Chiudi" onClick={onClose}><Icon name="close" /></button></header>
        <dl className="shortcuts">{SHORTCUTS.map(([keys, label]) => <div key={keys}><dt>{label}</dt><dd>{keys.split('+').map((key) => <kbd key={key}>{key}</kbd>)}</dd></div>)}</dl>
      </m.section>
    </m.div>
  );
}
