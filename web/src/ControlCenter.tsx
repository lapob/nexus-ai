/**
 * @module web/ControlCenter
 * @description Sezioni del desktop dentro Impostazioni: modelli e motore, profilo, voce, telefono (associazione QR),
 * memoria, cartella di lavoro, sistema e backup cifrato. Usa soltanto il ponte IPC del preload.
 */
import QRCode from 'qrcode';
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Select } from './Select';
import { confirmDialog } from './confirm';
import { setWakeWordEnabled, wakeWordEnabled } from './desktopPresence';
import { desktopBridge } from './platform';

// #region 01 — Tipi del ponte

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
export type DesktopSectionId = 'models' | 'profile' | 'phone' | 'memory' | 'workspace' | 'system' | 'voice' | 'backup';

const bridge = () => desktopBridge as Record<string, (...args: Any[]) => Promise<Any>>;
const formatBytes = (bytes: number) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
const formatDate = (time: number) => time ? new Date(time).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const message = (error: unknown, fallback: string) => String((error as Error)?.message || fallback).slice(0, 220);

// #endregion

// #region 02 — Contenitore

/**
 * Una sezione desktop dentro Impostazioni (non più un foglio a parte): stesso ponte IPC, contenuto
 * che scorre con il pannello delle impostazioni. Caricata solo sul desktop, alla prima apertura.
 */
export function DesktopSection({ section, notify }: { section: DesktopSectionId; notify: (text: string) => void }) {
  const [settings, setSettings] = useState<Any>(null);
  const reload = useCallback(async () => { setSettings((await bridge().bootstrap())?.settings ?? null); }, []);
  useEffect(() => { void reload().catch(() => notify('Impostazioni non leggibili.')); }, [notify, reload]);
  const save = useCallback(async (patch: Any) => {
    try { setSettings(await bridge().saveSettings(patch)); notify('Salvato.'); }
    catch (error) { notify(message(error, 'Salvataggio non riuscito.')); }
  }, [notify]);
  return (
    <div className="panel desktop-panel" data-section={section}>
      {!settings ? <p className="muted">Carico…</p>
        : section === 'models' ? <Models settings={settings} save={save} notify={notify} />
          : section === 'profile' ? <Profile settings={settings} save={save} />
            : section === 'phone' ? <Phone notify={notify} />
              : section === 'memory' ? <Memory settings={settings} save={save} notify={notify} />
                : section === 'workspace' ? <Workspace notify={notify} />
                  : section === 'system' ? <System notify={notify} />
                    : section === 'voice' ? <VoiceDesktop notify={notify} />
                      : <Data notify={notify} onImported={reload} />}
    </div>
  );
}

function Switch({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="switch-row">
      <span><strong>{label}</strong><small>{hint}</small></span>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function Row({ children }: { children: ReactNode }) { return <div className="row">{children}</div>; }

// #endregion

// #region 03 — Modelli e motore

function Models({ settings, save, notify }: { settings: Any; save: (patch: Any) => Promise<void>; notify: (text: string) => void }) {
  const [models, setModels] = useState<Any[]>([]);
  const [provisioning, setProvisioning] = useState<Any>(null);
  const [progress, setProgress] = useState('');
  useEffect(() => {
    void bridge().listModels().then((list: Any[]) => setModels(list.filter((item) => item?.capabilities?.chat !== false))).catch(() => setModels([]));
    void bridge().provisioningStatus().then(setProvisioning).catch(() => setProvisioning(null));
    const off = bridge().onProvisioningEvent?.((event: Any) => {
      // Download interrotto: il server riprende da solo da dove era arrivato.
      if (event.type === 'progress' && event.status === 'retrying') { setProgress(`${event.model || ''}: connessione persa, riprendo tra ${Math.max(1, Math.round((Number(event.waitMs) || 0) / 1000))} s`.trim()); return; }
      if (event.type === 'progress' || event.type === 'model-start') setProgress(`${event.model || ''} ${Number.isFinite(event.percent) ? `${Math.round(event.percent)}%` : ''}`.trim());
      if (event.type === 'complete' || event.type === 'cancelled' || event.type === 'error') {
        setProgress(event.type === 'error' ? message(event.error, 'Installazione non riuscita.') : '');
        void bridge().provisioningStatus().then(setProvisioning);
      }
    }) as unknown as (() => void) | undefined;
    return () => off?.();
  }, []);
  const recommended = provisioning?.profiles?.find((profile: Any) => profile.id === provisioning.recommended);
  const current = settings.autoSelectModel !== false ? 'auto' : settings.chatModel || settings.model || 'auto';
  return (
    <>
      <label htmlFor="model-select">Modello di conversazione</label>
      <Select id="model-select" className="field" value={current} onChange={(value) => void save(value === 'auto'
        ? { autoSelectModel: true } : { autoSelectModel: false, chatModel: value, model: value })}
        options={[{ value: 'auto', label: 'Automatico', hint: 'Sceglie il modello migliore per ogni richiesta' },
          ...models.map((model) => ({ value: String(model.id), label: String(model.name || model.id), hint: model.recommended ? 'Consigliato' : undefined }))]} />
      <Switch label="Modalità agente" hint="Usa strumenti in sequenza (calcolo, note, ricerca, azioni sul PC con consenso)." checked={settings.agentMode === true} onChange={(value) => void save({ agentMode: value })} />
      <label htmlFor="temperature">Creatività · {Number(settings.temperature ?? 0.3).toFixed(1)}</label>
      <input id="temperature" type="range" min="0" max="1" step="0.1" defaultValue={settings.temperature ?? 0.3}
        style={{ '--value': Number(settings.temperature ?? 0.3) } as CSSProperties}
        onInput={(event) => event.currentTarget.style.setProperty('--value', event.currentTarget.value)}
        onChange={(event) => void save({ temperature: Number(event.target.value) })} />
      {provisioning && (
        <div className="card">
          <strong>Motore locale</strong>
          <small>{provisioning.engineAvailable ? 'Motore pronto' : 'Motore non installato'} · {provisioning.installed?.length ?? 0} modelli · disco libero {provisioning.freeDiskBytes ? formatBytes(provisioning.freeDiskBytes) : '—'}</small>
          {!provisioning.engineAvailable && <button type="button" className="secondary" onClick={() => void bridge().openEngineInstaller()}>Installa il motore</button>}
          {recommended && !recommended.complete && (
            provisioning.active || progress
              ? <Row><span className="muted">Installazione {progress}</span><button type="button" className="secondary" onClick={() => void bridge().cancelProvisioning()}>Annulla</button></Row>
              : <button type="button" className="secondary" onClick={async () => {
                if (!await confirmDialog({ title: `Scaricare il profilo «${recommended.label}»?`, message: `Verranno scaricati ${formatBytes(recommended.downloadBytes)} di modelli locali. Puoi annullare durante il download.`, confirmLabel: 'Scarica' })) return;
                try { await bridge().startProvisioning(recommended.id); } catch (error) { notify(message(error, 'Installazione non avviata.')); }
              }}>Installa modelli consigliati · {recommended.label} ({formatBytes(recommended.downloadBytes)})</button>
          )}
        </div>
      )}
    </>
  );
}

// #endregion

// #region 04 — Profilo

function Profile({ settings, save }: { settings: Any; save: (patch: Any) => Promise<void> }) {
  const [draft, setDraft] = useState<Any>(settings.personalization ?? {});
  const field = (key: string, label: string, placeholder = '') => (
    <><label htmlFor={`p-${key}`}>{label}</label>
      <input id={`p-${key}`} className="field" value={draft[key] ?? ''} placeholder={placeholder} maxLength={120} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} /></>
  );
  return (
    <>
      {field('userName', 'Come ti chiami')}
      {field('assistantName', 'Nome dell’assistente', 'NexusNXS')}
      {field('occupation', 'Di cosa ti occupi')}
      {field('interests', 'Interessi')}
      <label htmlFor="p-custom">Istruzioni personali</label>
      <textarea id="p-custom" className="field" rows={4} maxLength={2000} value={draft.customInstructions ?? ''} onChange={(event) => setDraft({ ...draft, customInstructions: event.target.value })} />
      <button type="button" className="primary" onClick={() => void save({ personalization: draft })}>Salva profilo</button>
    </>
  );
}

// #endregion

// #region 05 — Telefono

function Phone({ notify }: { notify: (text: string) => void }) {
  const [status, setStatus] = useState<Any>(null);
  const [pairing, setPairing] = useState<Any>(null);
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => setStatus(await bridge().remoteStatus()), []);
  useEffect(() => { void refresh().catch(() => setStatus(null)); }, [refresh]);
  useEffect(() => {
    if (!pairing?.code) { setQr(''); return; }
    // Stesso schema della UI precedente: la fotocamera consegna il QR solo all'app NexusNXS.
    const urls: string[] = pairing.urls ?? [];
    const base = urls.find((url) => /\/\/100\.|\.ts\.net/i.test(url)) || urls[0] || status?.publicUrl || status?.localUrl || '';
    if (!base) { setQr(''); return; }
    const server = new URL(base).origin;
    void QRCode.toDataURL(`nexus://remote?pair=${encodeURIComponent(pairing.code)}&server=${encodeURIComponent(server)}`,
      { width: 300, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#A8F4F4', light: '#031010' } }).then(setQr).catch(() => setQr(''));
  }, [pairing, status]);
  const connect = async () => {
    setBusy(true);
    try {
      if (!status?.running) {
        const result = await bridge().setupRemoteAccess('away');
        if (result?.status !== 'ready') {
          notify(result?.status === 'install-required' ? 'Installa Tailscale su PC e telefono con lo stesso account, poi riprova.'
            : result?.status === 'authorization-required' ? 'Completa l’autorizzazione nella pagina aperta, poi riprova.' : 'Collegamento non completato.');
          return;
        }
        await refresh();
      }
      setPairing(await bridge().createRemotePairing());
    } catch (error) { notify(message(error, 'Collegamento non riuscito.')); }
    finally { setBusy(false); }
  };
  return (
    <>
      <p className="muted">Collega NexusNXS Control: inquadra il QR con l’app sul telefono. Il codice vale pochi minuti e si può revocare.</p>
      <button type="button" className="primary" disabled={busy} onClick={() => void connect()}><Icon name="plus" />{busy ? 'Preparo…' : 'Collega un telefono'}</button>
      {pairing && (
        <div className="pairing">
          {qr ? <img src={qr} alt="QR per associare il telefono a NexusNXS" width="220" height="220" /> : null}
          <span className="code" aria-label={`Codice ${pairing.code.split('').join(' ')}`}>{pairing.code}</span>
          <small>Scade alle {new Date(pairing.expiresAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</small>
        </div>
      )}
      <label>Dispositivi collegati</label>
      {status?.devices?.length ? (
        <ul className="list">{status.devices.map((device: Any) => (
          <li key={device.id}><span><strong>{device.name}</strong><small>Ultimo accesso {formatDate(device.lastSeenAt)}</small></span>
            <button type="button" className="icon-button small" aria-label={`Revoca ${device.name}`} onClick={async () => {
              if (!await confirmDialog({ title: `Revocare l’accesso di «${device.name}»?`, message: 'Il dispositivo non potrà più usare NexusNXS finché non lo associ di nuovo.', confirmLabel: 'Revoca', tone: 'danger' })) return;
              setStatus(await bridge().revokeRemoteDevice(device.id));
            }}><Icon name="trash" /></button></li>
        ))}</ul>
      ) : <p className="muted">Nessun telefono collegato.</p>}
    </>
  );
}

// #endregion

// #region 06 — Memoria

function Memory({ settings, save, notify }: { settings: Any; save: (patch: Any) => Promise<void>; notify: (text: string) => void }) {
  const [items, setItems] = useState<Any[] | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{ id: number; content: string } | null>(null);
  const [digest, setDigest] = useState<{ added: Any[]; toConfirm: Any[] } | null>(null);
  const refresh = useCallback(async () => {
    setItems(await bridge().listMemories());
    if (bridge().memoryDigest) setDigest(await bridge().memoryDigest());
  }, []);
  useEffect(() => {
    void refresh().catch(() => setItems([]));
    // Aprire la memoria vale come revisione settimanale fatta: l'invito non ricompare per 7 giorni.
    try { localStorage.setItem('nxs.memory.reviewedAt', String(Date.now())); } catch { /* archiviazione non disponibile */ }
  }, [refresh]);
  const visible = (items ?? []).filter((item) => item.content.toLocaleLowerCase('it').includes(query.toLocaleLowerCase('it')));
  return (
    <>
      <Switch label="Memoria automatica" hint="Ricorda fatti utili dalle conversazioni (mai dati sensibili). Spenta: solo ciò che chiedi di ricordare."
        checked={settings.memoryMode === 'automatic'} onChange={(value) => void save({ memoryMode: value ? 'automatic' : 'explicit' })} />
      {digest && digest.added.length > 0 && (
        <section className="digest" aria-label="Riepilogo della settimana">
          <header>
            <Icon name="memory" size={16} />
            <strong>Questa settimana</strong>
            <small>{digest.added.length === 1 ? '1 ricordo nuovo' : `${digest.added.length} ricordi nuovi`}{digest.toConfirm.length ? ` · ${digest.toConfirm.length} da confermare` : ' · tutti confermati'}</small>
          </header>
          {digest.toConfirm.length > 0 && (
            <ul className="list">{digest.toConfirm.map((item) => (
              <li key={item.id}>
                <span><strong>{item.content}</strong><small>Dedotto da una conversazione · {formatDate(item.createdAt)}</small></span>
                <span className="actions">
                  <button type="button" className="icon-button small" aria-label="Conferma ricordo" title="È corretto, tienilo" onClick={async () => { await bridge().confirmMemory(item.id); await refresh(); notify('Ricordo confermato.'); }}><Icon name="check" /></button>
                  <button type="button" className="icon-button small" aria-label="Dimentica ricordo" title="Dimentica" onClick={async () => { await bridge().forgetMemory(item.id); await refresh(); }}><Icon name="trash" /></button>
                </span>
              </li>
            ))}</ul>
          )}
        </section>
      )}
      <Row>
        <input className="field" type="search" placeholder="Cerca nei ricordi…" aria-label="Cerca nei ricordi" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button type="button" className="secondary" onClick={async () => { const result = await bridge().exportMemories(); if (result?.status === 'saved') notify(`Esportati ${result.count} ricordi.`); }}>Esporta</button>
      </Row>
      {items === null ? <p className="muted">Carico…</p> : visible.length === 0 ? <p className="muted">Nessun ricordo.</p> : (
        <ul className="list">{visible.map((item) => (
          <li key={item.id}>
            {editing && editing.id === item.id ? (
              <form className="edit" onSubmit={async (event) => {
                event.preventDefault();
                await bridge().updateMemory(item.id, editing.content.trim());
                setEditing(null); await refresh();
              }}>
                <textarea className="field" rows={3} value={editing.content} aria-label="Testo del ricordo" onChange={(event) => setEditing({ id: item.id, content: event.target.value })} />
                <Row><button type="submit" className="primary">Salva</button><button type="button" className="secondary" onClick={() => setEditing(null)}>Annulla</button></Row>
              </form>
            ) : (
              <>
                <span><strong>{item.content}</strong><small>{item.confidence !== 'user-confirmed' ? 'Dedotto' : 'Confermato da te'} · {formatDate(item.updatedAt)}</small></span>
                <span className="actions">
                  <button type="button" className="icon-button small" aria-label="Modifica ricordo" onClick={() => setEditing({ id: item.id, content: item.content })}><Icon name="sliders" /></button>
                  <button type="button" className="icon-button small" aria-label="Dimentica ricordo" onClick={async () => { await bridge().forgetMemory(item.id); await refresh(); }}><Icon name="trash" /></button>
                </span>
              </>
            )}
          </li>
        ))}</ul>
      )}
    </>
  );
}

// #endregion

// #region 07 — Workspace

function Workspace({ notify }: { notify: (text: string) => void }) {
  const [workspace, setWorkspace] = useState<Any>(null);
  useEffect(() => { void bridge().getWorkspace().then(setWorkspace).catch(() => setWorkspace(null)); }, []);
  return (
    <>
      <p className="muted">La cartella di lavoro su cui l’agente può leggere e, con il tuo consenso, modificare file.</p>
      <div className="card"><strong>{workspace?.active ? workspace.name : 'Nessuna cartella'}</strong><small>{workspace?.active ? workspace.path : 'Scegli una cartella per lavorare sui tuoi progetti.'}</small></div>
      <Row>
        <button type="button" className="primary" onClick={async () => { try { setWorkspace(await bridge().selectWorkspace()); } catch (error) { notify(message(error, 'Cartella non disponibile.')); } }}>Scegli cartella</button>
        {workspace?.active && <button type="button" className="secondary" onClick={async () => setWorkspace(await bridge().clearWorkspace())}>Scollega</button>}
      </Row>
    </>
  );
}

// #endregion

// #region 08 — Sistema

function System({ notify }: { notify: (text: string) => void }) {
  const [startup, setStartup] = useState<Any>(null);
  const [update, setUpdate] = useState<Any>(null);
  const [diagnostics, setDiagnostics] = useState<Any>(null);
  const [cache, setCache] = useState<Any>(null);
  const [history, setHistory] = useState<Any[]>([]);
  const [timeline, setTimeline] = useState<Any[]>([]);
  const loadTimeline = () => void bridge().actionTimeline?.().then((items: Any[]) => setTimeline(Array.isArray(items) ? items.slice(0, 12) : [])).catch(() => null);
  useEffect(() => {
    void bridge().startupStatus().then(setStartup).catch(() => null);
    void bridge().updateStatus().then(setUpdate).catch(() => null);
    void bridge().diagnostics().then(setDiagnostics).catch(() => null);
    void bridge().responseCacheStats().then(setCache).catch(() => null);
    void bridge().actionHistory().then((items: Any[]) => setHistory(items.slice(0, 6))).catch(() => null);
    loadTimeline();
    const off = bridge().onUpdateEvent?.(setUpdate) as unknown as (() => void) | undefined;
    return () => off?.();
  }, []);
  const updateLabel: Record<string, string> = { disabled: 'Aggiornamenti disattivati', checking: 'Controllo…', current: 'Aggiornato', available: `Disponibile la ${update?.version || 'nuova versione'}`, downloading: 'Scarico l’aggiornamento…', ready: update?.automatic ? `La ${update?.version || 'nuova versione'} si installa da sola quando non usi l’app` : 'Aggiornamento pronto', installing: 'Riavvio in corso…', paused: 'Distribuzione in pausa', deferred: 'In arrivo a breve', error: update?.phase === 'download' ? 'Download interrotto' : 'Controllo non riuscito' };
  return (
    <>
      {startup?.available && <Switch label="Avvio con Windows" hint="Il motore resta attivo in background; l’interfaccia si apre quando serve."
        checked={startup.enabled === true} onChange={async (value) => setStartup(await bridge().configureStartup(value))} />}
      <div className="card">
        <strong>Versione {update?.currentVersion || update?.version || '—'}</strong>
        <small>{updateLabel[update?.status] || '—'}{update?.status === 'downloading' ? ` · ${Math.round(update.progress || 0)}%` : ''}</small>
        <Row>
          <button type="button" className="secondary" onClick={async () => setUpdate(await bridge().checkForUpdates())}>Controlla aggiornamenti</button>
          {(update?.status === 'available' || (update?.status === 'error' && update?.phase === 'download')) && <button type="button" className="primary" onClick={async () => setUpdate(await bridge().downloadUpdate())}>Aggiorna e riavvia</button>}
          {update?.status === 'ready' && <button type="button" className="primary" onClick={() => void bridge().installUpdate()}>Installa e riavvia l’app</button>}
        </Row>
      </div>
      <div className="card">
        <strong>Stato</strong>
        <small>AI {diagnostics?.ai?.ok ? 'pronta' : diagnostics?.ai?.status || '—'} · Voce {diagnostics?.voice?.available ? 'disponibile' : 'non disponibile'} · Motore {diagnostics?.runtime?.available ? 'attivo' : '—'}</small>
        <Row>
          <button type="button" className="secondary" onClick={async () => { const result = await bridge().reindex(); notify(`Indicizzate ${result.notes} note.`); }}>Reindicizza le note</button>
          <button type="button" className="secondary" disabled={!cache?.entries} onClick={async () => { const result = await bridge().clearResponseCache(); setCache({ entries: 0, hits: 0 }); notify(`Cache svuotata (${result.removed}).`); }}>Svuota cache ({cache?.entries ?? 0})</button>
        </Row>
      </div>
      <label>Modifiche dell’agente</label>
      {timeline.length ? <ol className="timeline">{timeline.map((entry) => (
        <li key={entry.id} data-restored={entry.restored || undefined} data-blocked={(!entry.restored && !entry.restorable) || undefined}>
          <span className="timeline-dot" aria-hidden="true" />
          <span className="timeline-body">
            <strong title={entry.files.join('\n')}>{entry.files.slice(0, 2).join(', ')}{entry.fileCount === 3 ? ' e un altro' : entry.fileCount > 3 ? ` e altri ${entry.fileCount - 2}` : ''}</strong>
            <small>{formatDate(entry.at)} · {entry.fileCount === 1 ? '1 file' : `${entry.fileCount} file`}{entry.created ? ` · ${entry.created === 1 ? '1 nuovo' : `${entry.created} nuovi`}` : ''}{entry.restored ? ' · ripristinata' : !entry.restorable ? ' · file cambiati dopo: non ripristinabile' : ''}</small>
          </span>
          {!entry.restored && <button type="button" className="secondary" disabled={!entry.restorable}
            aria-label={`Torna a prima di questa modifica: ${entry.files.slice(0, 2).join(', ')}`}
            onClick={async () => { try { const result = await bridge().rewindActions(entry.id); if (result?.status !== 'cancelled') notify(result?.message || 'Fatto.'); } catch (error) { notify((error as Error)?.message || 'Ripristino non riuscito.'); } loadTimeline(); }}>Torna qui</button>}
        </li>
      ))}</ol> : <p className="muted">Nessuna modifica dell’agente in questo spazio di lavoro.</p>}
      <label>Ultime azioni sul computer</label>
      {history.length ? <ul className="list">{history.map((entry, index) => (
        <li key={`${entry.timestamp}-${index}`}><span><strong>{entry.tool} · {entry.event}</strong><small>{entry.preview || formatDate(Date.parse(entry.timestamp))}</small></span></li>
      ))}</ul> : <p className="muted">Nessuna azione registrata.</p>}
      <button type="button" className="secondary" onClick={async () => { const result = await bridge().undoLastAction(); notify(result?.message || 'Fatto.'); loadTimeline(); }}>Annulla l’ultima modifica a un file</button>
    </>
  );
}

/** Voce sul desktop: parola di attivazione locale, pacchetto Qwen3 su GPU e impostazioni vocali di Windows. */
function VoiceDesktop({ notify }: { notify: (text: string) => void }) {
  const [wakeWord, setWakeWord] = useState(wakeWordEnabled);
  return (
    <>
      <Switch label="Parola di attivazione «Nexus»" hint="Dì «Nexus» e l’entità ti ascolta in voce live. Il riconoscimento è locale; si sospende mentre parli o ascolta."
        checked={wakeWord} onChange={(value) => { setWakeWordEnabled(value); setWakeWord(value); }} />
      <VoicePack notify={notify} />
      <Row><button type="button" className="secondary" onClick={() => void bridge().openVoiceSettings()}>Impostazioni voce di Windows</button></Row>
    </>
  );
}

// Pacchetto voce Qwen3 su GPU (voice/voice-pack nel processo principale): scaricato
// solo su richiesta, verificato file per file, attivo dopo il riavvio dell'app.
type PackProgress = { phase: string; received: number; total: number } | null;
const PACK_PHASE: Record<string, string> = { download: 'Scarico', hash: 'Controllo l’archivio', extract: 'Estraggo i file', verify: 'Verifico l’integrità', done: 'Installato' };
// Quota della barra complessiva per fase: [inizio, ampiezza]. L'estrazione non riporta byte e avanza a gradino.
const PACK_SPAN: Record<string, [number, number]> = { download: [0, 50], hash: [0, 50], extract: [50, 10], verify: [60, 38], done: [100, 0] };
const ipcMessage = (error: unknown, fallback: string) => message(error, fallback).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

function VoicePack({ notify }: { notify: (text: string) => void }) {
  const [pack, setPack] = useState<Any>(null);
  const [engine, setEngine] = useState<string>('');
  const [progress, setProgress] = useState<PackProgress>(null);
  const [working, setWorking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const refresh = useCallback(async () => {
    const [status, caps] = await Promise.all([bridge().voicePackStatus(), bridge().neuralVoiceCapabilities().catch(() => null)]);
    setPack(status);
    setEngine(String(caps?.backend || ''));
  }, []);
  useEffect(() => {
    if (typeof bridge().voicePackStatus !== 'function') return undefined;
    void refresh().catch(() => setPack(null));
    const off = bridge().onVoicePackEvent?.((event: Any) => setProgress({ phase: String(event?.phase || ''), received: Number(event?.received) || 0, total: Number(event?.total) || 0 })) as unknown as (() => void) | undefined;
    return () => off?.();
  }, [refresh]);
  if (!pack || pack.reason === 'unsupported') return null;

  const size = pack.downloadBytes ? formatBytes(pack.downloadBytes) : '1,6 GB';
  const percent = progress?.total ? Math.min(100, Math.round((progress.received / progress.total) * 100)) : null;
  const [spanStart, spanWidth] = PACK_SPAN[progress?.phase || ''] || [0, 0];
  const overall = Math.max(2, Math.round(spanStart + (spanWidth * (percent ?? 0)) / 100));
  const install = async () => {
    if (!await confirmDialog({ title: 'Scaricare la voce Qwen3?', message: `Verranno scaricati ${size}. La voce usa la GPU e richiede il riavvio di NexusNXS.`,
      detail: 'Ogni file viene verificato prima dell’uso. Quando la VRAM è occupata dal modello di conversazione parla automaticamente Kokoro.', confirmLabel: 'Scarica' })) return;
    setWorking(true);
    setInstalling(true);
    setProgress({ phase: '', received: 0, total: 0 });
    try { await bridge().installVoicePack(); notify('Voce Qwen3 installata. Riavvia NexusNXS per usarla.'); }
    catch (error) { notify(/annullata/i.test(ipcMessage(error, '')) ? 'Installazione annullata.' : ipcMessage(error, 'Installazione della voce non riuscita.')); }
    finally { setWorking(false); setInstalling(false); setProgress(null); await refresh().catch(() => null); }
  };
  const remove = async () => {
    if (!await confirmDialog({ title: 'Rimuovere la voce Qwen3?', message: `Libera ${pack.bytes ? formatBytes(pack.bytes) : 'lo spazio del pacchetto'} sul disco. NexusNXS tornerà a parlare con Kokoro.`, confirmLabel: 'Rimuovi', tone: 'danger' })) return;
    setWorking(true);
    try { await bridge().removeVoicePack(); notify('Voce Qwen3 rimossa.'); }
    catch (error) { notify(ipcMessage(error, 'Rimozione non riuscita.')); }
    finally { setWorking(false); await refresh().catch(() => null); }
  };
  const restart = async () => {
    try { if (!await bridge().restartForVoicePack()) await refresh(); } catch (error) { notify(ipcMessage(error, 'Riavvio non riuscito.')); }
  };
  const busy = working || Boolean(pack.busy);
  const summary = !pack.eligible
    ? 'Richiede Windows e una GPU con almeno 12 GB di VRAM. Su questo computer parla Kokoro.'
    : busy && progress ? `${PACK_PHASE[progress.phase] || 'Preparo'}${percent !== null ? ` · ${percent}%` : '…'}`
      : pack.restartRequired ? (pack.installed ? 'Installata. Riavvia NexusNXS per usarla.' : 'Rimossa. Riavvia NexusNXS per completare.')
        : pack.active ? (engine === 'qwen3-tts' ? `In uso · versione ${pack.version} · ${formatBytes(pack.bytes)}` : 'Installata · la GPU è occupata dal modello, ora parla Kokoro')
          : pack.available ? `Voce più naturale sulla GPU, da scaricare (${size}). Kokoro resta la riserva.` : 'Pacchetto non ancora pubblicato.';
  return (
    <div className="card" aria-busy={busy}>
      <strong>Voce Qwen3 su GPU</strong>
      <small role="status" aria-live="polite">{summary}</small>
      {busy && (
        <span className="plan-progress" role="progressbar" aria-label="Avanzamento della voce Qwen3" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={overall} aria-valuetext={summary} style={{ '--plan-progress': `${overall}%` } as CSSProperties}><i /></span>
      )}
      {pack.eligible && (
        <Row>
          {installing && progress?.phase !== 'done' && <button type="button" className="secondary" onClick={() => void bridge().cancelVoicePack()}><Icon name="close" />Annulla</button>}
          {!busy && !pack.installed && <button type="button" className="primary" disabled={!pack.available} onClick={() => void install()}><Icon name="download" />Scarica la voce ({size})</button>}
          {!busy && pack.restartRequired && pack.canRestart && <button type="button" className="primary" onClick={() => void restart()}><Icon name="retry" />Riavvia NexusNXS</button>}
          {!busy && pack.installed && <button type="button" className="secondary" onClick={() => void remove()}><Icon name="trash" />Rimuovi</button>}
        </Row>
      )}
    </div>
  );
}

// #endregion

// #region 09 — Dati

function Data({ notify, onImported }: { notify: (text: string) => void; onImported: () => Promise<void> }) {
  const [passphrase, setPassphrase] = useState('');
  const strong = passphrase.length >= 12;
  return (
    <>
      <p className="muted">Backup cifrato di impostazioni, memoria e cronologia. Senza la frase segreta il file non si può aprire.</p>
      <label htmlFor="backup-pass">Frase segreta (almeno 12 caratteri)</label>
      <input id="backup-pass" className="field" type="password" autoComplete="new-password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} />
      <Row>
        <button type="button" className="primary" disabled={!strong} onClick={async () => {
          try { const result = await bridge().exportPersonalData({}, passphrase); if (result?.status === 'saved') notify('Backup salvato.'); }
          catch (error) { notify(message(error, 'Backup non riuscito.')); }
        }}>Esporta backup</button>
        <button type="button" className="secondary" disabled={!strong} onClick={async () => {
          // La conferma arriva dopo la scelta del file, quando l'archivio è già verificato (dialogo integrato dal processo principale).
          try { const result = await bridge().importPersonalData(passphrase); if (result?.status === 'imported') { notify('Backup importato.'); await onImported(); } }
          catch (error) { notify(message(error, 'Importazione non riuscita.')); }
        }}>Importa backup</button>
      </Row>
    </>
  );
}

// #endregion
