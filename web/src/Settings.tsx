/**
 * @module web/Settings
 * @description Impostazioni a sezioni, come in Claude: Generale (risposte, tono, lingua), Aspetto (accento, movimento,
 * testo, densità), Voce (microfono), Dati e privacy (dove stanno i dati, esportazione, cancellazione) e Informazioni
 * (licenza e link legali). Ogni voce esiste in un solo posto. Caricato alla prima apertura: fuori dal modulo d'ingresso.
 */
import { m, AnimatePresence } from 'framer-motion';
import { SHEET, VEIL } from './motion';
import { Suspense, lazy, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { Preferences } from './api';
import { Icon, type IconName } from './Icon';
import { confirmDialog } from './confirm';
import { leave } from './leave';
import { desktopBridge, isOwnerInstall, platform } from './platform';
import { clearAll, getState, setState } from './store';
import { loadChunk } from './chunks';
import type { DesktopSectionId } from './ControlCenter';
import { ACCENTS, getAppearance, onAppearance, seasonOf, setAppearance, type Appearance } from './appearance';

const loadVoice = loadChunk(() => import('./voice'));
const Select = lazy(loadChunk(() => import('./Select').then((module) => ({ default: module.Select }))));
// Sezioni del desktop (ponte IPC): chunk separato, mai scaricato dalla web app.
const DesktopSection = lazy(__DESKTOP_UI__
  ? loadChunk(() => import('./ControlCenter').then((module) => ({ default: module.DesktopSection })))
  : () => Promise.resolve({ default: (_props: { section: DesktopSectionId; notify: (text: string) => void }): ReactNode => null }));

/** AGPL §13: chi usa il servizio in rete deve poter raggiungere il codice sorgente corrispondente. */
export const SOURCE_URL = 'https://github.com/lapob/nexus-ai';
export const LEGAL_LINKS: ReadonlyArray<{ href: string; label: string; icon: IconName }> = [
  { href: SOURCE_URL, label: 'Codice sorgente', icon: 'code' },
  { href: `${SOURCE_URL}/blob/main/LICENSE`, label: 'Licenza AGPL-3.0', icon: 'scale' },
  { href: `${SOURCE_URL}/blob/main/THIRD_PARTY_NOTICES.md`, label: 'Licenze di terze parti', icon: 'list' },
  { href: 'https://nexusnxs.com/privacy', label: 'Privacy', icon: 'shield' },
  { href: 'https://nexusnxs.com/terms', label: 'Termini d’uso', icon: 'file' }
];

export type SettingsSection = 'general' | 'profile' | 'appearance' | 'voice' | 'models' | 'memory' | 'workspace' | 'phone' | 'system' | 'data' | 'about';
type Section = SettingsSection;
/** Ordine pensato per frequenza d'uso; le voci `desktop` (ex Centro di controllo) compaiono solo nell'app desktop. */
const ALL_SECTIONS: ReadonlyArray<{ id: Section; label: string; icon: IconName; desktop?: boolean }> = [
  { id: 'general', label: 'Generale', icon: 'sliders' },
  { id: 'profile', label: 'Profilo', icon: 'user', desktop: true },
  { id: 'appearance', label: 'Aspetto', icon: 'palette' },
  { id: 'voice', label: 'Voce', icon: 'mic' },
  { id: 'models', label: 'Modelli', icon: 'sparkles', desktop: true },
  { id: 'memory', label: 'Memoria', icon: 'memory', desktop: true },
  { id: 'workspace', label: 'Cartella di lavoro', icon: 'folder', desktop: true },
  { id: 'phone', label: 'Telefono', icon: 'phone', desktop: true },
  { id: 'system', label: 'Sistema', icon: 'classic', desktop: true },
  { id: 'data', label: 'Dati e privacy', icon: 'shield' },
  { id: 'about', label: 'Informazioni', icon: 'info' }
];
const SECTIONS = ALL_SECTIONS.filter((item) => !item.desktop || (__DESKTOP_UI__ && Boolean(desktopBridge)));
const HINTS: Partial<Record<Section, string>> = {
  profile: 'Come ti chiami e cosa deve sapere di te l’assistente.',
  models: 'Modello di conversazione, modalità agente e motore locale.',
  memory: 'Cosa ricorda NexusNXS di te. Puoi correggere o dimenticare ogni ricordo.',
  workspace: 'La cartella su cui Codice e l’agente lavorano sul computer.',
  phone: 'Collega un telefono e gestisci i dispositivi autorizzati.',
  system: 'Avvio, aggiornamenti, stato del motore e azioni eseguite sul computer.'
};

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (value: T) => void }) {
  return (
    <div className="segmented settings-segmented" role="radiogroup" aria-label={label}>
      {options.map(([option, text]) => (
        <button key={option} type="button" role="radio" aria-checked={value === option} data-active={value === option} onClick={() => onChange(option)}>{text}</button>
      ))}
    </div>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text"><span>{title}</span>{hint && <small>{hint}</small>}</div>
      <div className="settings-row-control">{children}</div>
    </div>
  );
}

/** Scelta del microfono per dettatura e voce live; resta solo su questo dispositivo. */
function MicrophonePicker() {
  const [devices, setDevices] = useState<Array<{ id: string; label: string }> | null>(null);
  const [selected, setSelected] = useState('');
  useEffect(() => {
    let alive = true;
    void loadVoice().then((voice) => { if (alive) setSelected(voice.preferredMicrophone()); return voice.listMicrophones(); })
      .then((list) => { if (alive) setDevices(list); }).catch(() => { if (alive) setDevices([]); });
    return () => { alive = false; };
  }, []);
  if (!devices) return <div className="field select-trigger" aria-hidden="true" />;
  if (devices.length < 2) return <span className="settings-value">Predefinito di sistema</span>;
  return (
    <Suspense fallback={<div className="field select-trigger" aria-hidden="true" />}><Select id="microphone" className="field" value={selected} ariaLabel="Microfono"
      onChange={(value) => { void loadVoice().then((voice) => voice.setPreferredMicrophone(value)); setSelected(value); }}
      options={[{ value: '', label: 'Predefinito di sistema' }, ...devices.map((device) => ({ value: device.id, label: device.label }))]} /></Suspense>
  );
}

function useAppearance(): Appearance {
  const [value, setValue] = useState(getAppearance);
  useEffect(() => onAppearance(setValue), []);
  return value;
}

/** Scarica tutte le conversazioni di questo dispositivo in un file JSON leggibile (portabilità dei dati). */
function exportConversations() {
  const { conversations, projects } = getState();
  const payload = { format: 'nexusnxs.conversations', version: 1, exportedAt: new Date().toISOString(), conversations, projects };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `nexusnxs-conversazioni-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function Settings({ preferences, onClose, onCleared, notify, initialSection }: { preferences: Preferences; onClose: () => void; onCleared: () => void; notify: (text: string) => void; initialSection?: Section }) {
  const [owner, setOwner] = useState(false);
  useEffect(() => { let alive = true; void isOwnerInstall().then((value) => { if (alive) setOwner(value); }); return () => { alive = false; }; }, []);
  const sections = SECTIONS.filter((item) => owner || item.id !== 'phone');
  const [section, setSection] = useState<Section>(() => SECTIONS.some((item) => item.id === initialSection) ? initialSection as Section : 'general');
  // Sul telefono le schede scorrono in orizzontale: quella attiva viene portata in vista con morbidezza.
  useEffect(() => {
    const active = document.querySelector<HTMLElement>('.settings-nav [data-active="true"]');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [section]);
  const desktop = (id: DesktopSectionId) => (
    <>
      {HINTS[section] && <p className="settings-lead">{HINTS[section]}</p>}
      <Suspense fallback={<p className="muted settings-loading">Carico…</p>}><DesktopSection section={id} notify={notify} /></Suspense>
    </>
  );
  const look = useAppearance();
  const set = (patch: Partial<Preferences>) => setState((state) => ({ ...state, preferences: { ...state.preferences, ...patch } }));
  const count = getState().conversations.length;
  const where = platform.kind === 'desktop' ? 'Conversazioni, progetti e memoria restano su questo computer.'
    : platform.kind === 'paired' ? 'Le conversazioni restano su questo dispositivo; le risposte arrivano dal tuo server collegato.'
    : 'Le conversazioni restano in questo browser; le risposte arrivano dal servizio NexusNXS.';
  const body: Record<Section, ReactNode> = {
    general: (
      <>
        <Row title="Lunghezza delle risposte"><Segmented label="Lunghezza delle risposte" value={preferences.responseStyle} onChange={(value) => set({ responseStyle: value })} options={[['concise', 'Concise'], ['natural', 'Naturali'], ['detailed', 'Dettagliate']]} /></Row>
        <Row title="Tono"><Segmented label="Tono" value={preferences.tone} onChange={(value) => set({ tone: value })} options={[['neutral', 'Equilibrato'], ['warm', 'Caloroso'], ['direct', 'Diretto']]} /></Row>
        <Row title="Lingua delle risposte" hint="Auto risponde nella lingua in cui scrivi."><Segmented label="Lingua" value={preferences.responseLanguage} onChange={(value) => set({ responseLanguage: value })} options={[['auto', 'Auto'], ['it', 'IT'], ['en', 'EN'], ['es', 'ES'], ['fr', 'FR'], ['de', 'DE']]} /></Row>
        <p className="settings-note">Le preferenze accompagnano le richieste; nome e dati personali non vengono inviati.</p>
      </>
    ),
    appearance: (
      <>
        <Row title="Colore d’accento" hint={look.accent === 'season'
          ? `Tema stagionale: ${seasonOf().name.toLowerCase()}${seasonOf().festive ? ', con l’aurora delle feste' : ''}. Il nucleo sfuma piano tra due colori.`
          : 'Tinge bordi, selezioni, luci dell’interfaccia e il nucleo.'}>
          <div className="accent-swatches" role="radiogroup" aria-label="Colore d’accento">
            {ACCENTS.map((accent) => (
              <button key={accent.id} type="button" role="radio" aria-checked={look.accent === accent.id} data-active={look.accent === accent.id} aria-label={accent.label} title={accent.label}
                data-swatch={accent.id} style={{ '--swatch': accent.color } as CSSProperties} onClick={() => setAppearance({ accent: accent.id })}><i aria-hidden="true" /></button>
            ))}
          </div>
        </Row>
        <Row title="Animazioni" hint="Auto segue l’impostazione del sistema.">
          <Segmented label="Animazioni" value={look.motion} onChange={(value) => setAppearance({ motion: value })} options={[['auto', 'Auto'], ['full', 'Complete'], ['reduced', 'Ridotte']]} />
        </Row>
        <Row title="Prestazioni" hint="Auto alleggerisce effetti e nucleo se il dispositivo non tiene il passo, col risparmio dati o con la batteria scarica.">
          <Segmented label="Prestazioni" value={look.power} onChange={(value) => setAppearance({ power: value })} options={[['auto', 'Auto'], ['max', 'Massime'], ['saver', 'Risparmio']]} />
        </Row>
        <Row title="Dimensione del testo">
          <Segmented label="Dimensione del testo" value={look.text} onChange={(value) => setAppearance({ text: value })} options={[['small', 'Piccolo'], ['normal', 'Normale'], ['large', 'Grande']]} />
        </Row>
        <Row title="Densità" hint="Compatta mostra più conversazioni nella barra.">
          <Segmented label="Densità" value={look.density} onChange={(value) => setAppearance({ density: value })} options={[['comfortable', 'Comoda'], ['compact', 'Compatta']]} />
        </Row>
        <Row title="Nexo" hint="Il compagno animato. Trascinalo ovunque; doppio clic lo riporta al suo posto.">
          <Segmented label="Nexo" value={look.companion} onChange={(value) => setAppearance({ companion: value })} options={[['on', 'Visibile'], ['off', 'Nascosto']]} />
        </Row>
      </>
    ),
    voice: (
      <>
        <Row title="Microfono" hint="Per dettatura e voce live. La scelta resta su questo dispositivo."><MicrophonePicker /></Row>
        {desktopBridge && <Suspense fallback={null}><DesktopSection section="voice" notify={notify} /></Suspense>}
        <p className="settings-note">L’audio serve solo a trascrivere la richiesta e non viene conservato.</p>
      </>
    ),
    profile: desktopBridge ? desktop('profile') : null,
    models: desktopBridge ? desktop('models') : null,
    memory: desktopBridge ? desktop('memory') : null,
    workspace: desktopBridge ? desktop('workspace') : null,
    phone: desktopBridge ? desktop('phone') : null,
    system: desktopBridge ? desktop('system') : null,
    data: (
      <>
        <div className="settings-callout"><Icon name="shield" size={18} /><p>{where}</p></div>
        <Row title="Esporta le conversazioni" hint={`${count} ${count === 1 ? 'conversazione' : 'conversazioni'} e i progetti, in un file JSON.`}>
          <button type="button" className="settings-button" onClick={exportConversations} disabled={!count}><Icon name="download" size={16} />Esporta</button>
        </Row>
        <Row title="Cancella dati locali" hint="Elimina conversazioni e progetti da questo dispositivo.">
          <button type="button" className="settings-button danger-button" onClick={async () => {
            if (!await confirmDialog({ title: 'Cancellare tutte le conversazioni?', message: 'Le conversazioni salvate su questo dispositivo verranno eliminate. L’operazione non si può annullare.', confirmLabel: 'Cancella tutto', tone: 'danger' })) return;
            // Prima si chiude la finestra, poi le conversazioni escono in fila: si vede che cosa è stato cancellato.
            onClose();
            await leave(document.querySelectorAll('.conversation-list .conversation'), () => {
              for (const conversation of getState().conversations) platform.removeConversation(conversation.id);
              clearAll();
            });
            await platform.forgetRemote(); onCleared();
          }}><Icon name="trash" size={16} />Cancella</button>
        </Row>
        {desktopBridge && (
          <>
            <h3 className="settings-subhead">Backup cifrato</h3>
            <Suspense fallback={null}><DesktopSection section="backup" notify={notify} /></Suspense>
          </>
        )}
      </>
    ),
    about: (
      <>
        <div className="settings-about"><strong>NexusNXS AI</strong><span>Software libero sotto licenza AGPL-3.0: puoi studiarlo, modificarlo e ridistribuirlo.</span></div>
        <nav className="legal-links" aria-label="Informazioni legali e open source">
          {LEGAL_LINKS.map((link) => (
            <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer"><Icon name={link.icon} size={16} /><span>{link.label}</span></a>
          ))}
        </nav>
      </>
    )
  };
  return (
    <m.div className="overlay" role="presentation" onMouseDown={onClose} {...VEIL}>
      <m.section className="sheet settings-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title" onMouseDown={(event) => event.stopPropagation()} {...SHEET}>
        <header><h2 id="settings-title">Impostazioni</h2><button type="button" className="icon-button" aria-label="Chiudi" onClick={onClose}><Icon name="close" /></button></header>
        <div className="settings-layout">
          <nav className="settings-nav" role="tablist" aria-label="Sezioni" aria-orientation="vertical"
            onKeyDown={(event) => {
              const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
              if (!step) return;
              event.preventDefault();
              const next = sections[(sections.findIndex((item) => item.id === section) + step + sections.length) % sections.length];
              setSection(next.id);
              (event.currentTarget.querySelector(`[data-id="${next.id}"]`) as HTMLButtonElement | null)?.focus();
            }}>
            {sections.map((item) => (
              <button key={item.id} type="button" role="tab" data-id={item.id} id={`settings-tab-${item.id}`} aria-selected={section === item.id} aria-controls="settings-panel" tabIndex={section === item.id ? 0 : -1}
                data-active={section === item.id} onClick={() => setSection(item.id)}>
                {section === item.id && <m.span className="settings-nav-thumb" layoutId="settings-thumb" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
                <Icon name={item.icon} size={17} /><span>{item.label}</span>
              </button>
            ))}
          </nav>
          <div className="settings-panel" id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${section}`}>
            <AnimatePresence mode="wait" initial={false}>
              <m.div key={section} className="settings-content" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }} transition={{ type: 'spring', stiffness: 460, damping: 38 }}>
                {body[section]}
              </m.div>
            </AnimatePresence>
          </div>
        </div>
      </m.section>
    </m.div>
  );
}
