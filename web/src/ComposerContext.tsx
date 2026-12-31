/**
 * @module web/ComposerContext
 * @description Riga di contesto sotto la casella del messaggio, come in Claude Code: a sinistra il progetto
 * («Inizia da zero» o il progetto scelto) e, nello spazio Codice, dove lavora (Locale/Cloud); a destra il modello
 * e quanto ragiona. Ogni scelta è un menu contenuto, navigabile da tastiera. Caricato dopo l'avvio.
 */
import { AnimatePresence, m } from 'framer-motion';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { desktopBridge } from './platform';
import { CodeEnvironment } from './CodeEnvironment';
import { useMenuPlacement } from './menu-placement';
import { EFFORTS, knowOwnMind, mindName, minds } from './minds';
import { assignProject, createProject, getState, openProject, projectFor, setState, useStore } from './store';

const MENU_MOTION = {
  initial: { opacity: 0, y: 6, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 4, scale: 0.98, transition: { duration: 0.12 } },
  transition: { type: 'spring' as const, stiffness: 520, damping: 38 }
};

/** Pulsante a capsula con menu: chiude con Esc o clic fuori, frecce su/giù tra le voci. */
function MenuChip({ label, icon, chip, align = 'start', title, children }: {
  label: string; icon?: IconName; chip: ReactNode; align?: 'start' | 'end'; title: string; children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useMenuPlacement(open, root, '.context-menu');
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); root.current?.querySelector<HTMLButtonElement>('.context-chip')?.focus(); return; }
      const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
      if (!forward && event.key !== 'ArrowUp' && event.key !== 'ArrowLeft') return;
      const items = [...(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])];
      if (!items.length) return;
      event.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (forward ? 1 : -1) + items.length) % items.length].focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key, true);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[role^="menuitem"][aria-checked="true"], [role^="menuitem"]')?.focus());
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true); };
  }, [open]);
  return (
    <div className="context-menu-root" ref={root}>
      <button type="button" className="context-chip" aria-haspopup="menu" aria-expanded={open} aria-label={label} title={title} onClick={() => setOpen((value) => !value)}>
        {icon && <Icon name={icon} size={15} />}{chip}<Icon name="chevron" size={13} />
      </button>
      <AnimatePresence>
        {open && (
          <m.div className="code-env-menu context-menu" data-align={align} role="menu" aria-label={label} {...MENU_MOTION}>
            {children(() => setOpen(false))}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Choice({ icon, title, hint, checked, onPick }: { icon?: IconName; title: string; hint: string; checked: boolean; onPick: () => void }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={checked} data-plain={!icon || undefined} onClick={onPick}>
      {icon && <span className="code-env-icon"><Icon name={icon} size={17} /></span>}
      <span className="code-env-text"><strong>{title}</strong><small>{hint}</small></span>
      {checked ? <Icon name="check" size={16} /> : <span aria-hidden="true" />}
    </button>
  );
}

/** Progetto della conversazione: nella home sceglie dove nasce la chat, a conversazione avviata la sposta. */
function ProjectPicker({ notify, onEditProject }: { notify: (text: string) => void; onEditProject: (id: string) => void }) {
  const projects = useStore((state) => state.projects);
  const started = useStore((state) => Boolean(state.conversations.find((item) => item.id === state.activeId)?.messages.length));
  const current = useStore((state) => projectFor(state.activeId, state) ?? state.projects.find((item) => item.id === state.projectView) ?? null);
  const pick = (id: string | null) => {
    const conversation = getState().activeId;
    if (started && conversation) {
      assignProject(conversation, id);
      const name = id ? getState().projects.find((item) => item.id === id)?.name : null;
      notify(name ? `Spostata in «${name}»: da ora usa istruzioni e file del progetto.` : 'Conversazione tolta dal progetto.');
      return;
    }
    openProject(id);
    if (conversation) assignProject(conversation, id);
  };
  return (
    <MenuChip label={current ? `Progetto: ${current.name}` : 'Progetto: nessuno, inizia da zero'} title="Progetto della conversazione"
      icon={current ? 'folder' : 'compose'} chip={<span>{current ? current.name : 'Inizia da zero'}</span>}>
      {(close) => (
        <>
          <p className="code-env-title">{started ? 'Sposta la conversazione' : 'Dove nasce la conversazione'}</p>
          <Choice icon="compose" title="Inizia da zero" hint="Nessun progetto: niente istruzioni o file aggiuntivi." checked={!current} onPick={() => { pick(null); close(); }} />
          <div className="context-menu-list">
            {projects.slice(0, 12).map((project) => (
              <Choice key={project.id} icon="folder" title={project.name} checked={current?.id === project.id} onPick={() => { pick(project.id); close(); }}
                hint={[project.files.length ? `${project.files.length} file` : 'Nessun file', project.instructions.trim() ? 'istruzioni attive' : ''].filter(Boolean).join(' · ')} />
            ))}
          </div>
          <div className="context-menu-foot">
            <button type="button" role="menuitem" className="code-env-link" onClick={() => {
              close();
              const id = createProject();
              const conversation = getState().activeId;
              if (conversation && !started) assignProject(conversation, id);
              onEditProject(id);
            }}><Icon name="folderPlus" size={15} />Nuovo progetto</button>
            {current && <button type="button" role="menuitem" className="code-env-link" onClick={() => { close(); onEditProject(current.id); }}><Icon name="pencil" size={15} />Istruzioni e file</button>}
          </div>
        </>
      )}
    </MenuChip>
  );
}

/** Solo app desktop: l'agente usa browser, file e finestre di questo computer. Stato condiviso con le impostazioni. */
function useAgentMode() {
  const [agent, setAgent] = useState(false);
  const bridge = desktopBridge as unknown as { bootstrap?: () => Promise<{ settings?: { agentMode?: boolean } }>; saveSettings?: (patch: { agentMode: boolean }) => Promise<{ agentMode?: boolean }> } | null;
  useEffect(() => { if (__DESKTOP_UI__) void bridge?.bootstrap?.().then((state) => setAgent(state?.settings?.agentMode === true)).catch(() => {}); }, [bridge]);
  const toggle = () => { const next = !agent; setAgent(next); void bridge?.saveSettings?.({ agentMode: next }).then((saved) => setAgent(saved?.agentMode === true)).catch(() => setAgent(!next)); };
  return { agent, toggle };
}

/** Solo app desktop: chiede al server se per questa installazione c'è un modello in più. Se non risponde resta ciò che si sapeva. */
function OwnMind() {
  useEffect(() => {
    const bridge = desktopBridge as unknown as { listModels?: () => Promise<{ name?: string; peak?: boolean }[]> } | null;
    void bridge?.listModels?.().then((models) => {
      if (!Array.isArray(models) || !models.length) return;
      const name = String(models.find((model) => model.peak)?.name || '').slice(0, 40);
      knowOwnMind(name);
      setState((state) => (state.ownMind || '') === name ? state : { ...state, ownMind: name, mode: !name && state.mode === 'peak' ? 'deep' : state.mode });
    }).catch(() => {});
  }, []);
  return null;
}

/** Modello e ragionamento. Cambiando livello il menu resta aperto: si legge che cosa fa ciascuno. */
function ModePicker() {
  const mode = useStore((state) => state.mode);
  const effort = useStore((state) => state.effort);
  useStore((state) => state.ownMind);
  const level = Math.max(0, EFFORTS.findIndex((item) => item.id === effort));
  const { agent, toggle } = useAgentMode();
  return (
    <MenuChip label={`${mindName(mode)} ${EFFORTS[level].name}: modello e ragionamento${agent ? ', agente attivo' : ''}`} title="Modello e ragionamento" align="end"
      chip={<span className="context-model">{agent && <span className="context-web" title="Agente attivo"><Icon name="wand" size={14} /></span>}<strong>{mindName(mode)}</strong>{' '}<span>{EFFORTS[level].name}</span></span>}>
      {(close) => (
        <>
          <p className="code-env-title">Modello</p>
          {__DESKTOP_UI__ && <OwnMind />}
          {minds().map((mind) => <Choice key={mind.mode} title={mind.name} hint={mind.hint} checked={mode === mind.mode} onPick={() => { setState((state) => ({ ...state, mode: mind.mode })); close(); }} />)}
          <p className="code-env-title" id="effort-title">Ragionamento</p>
          <div className="effort" role="group" aria-labelledby="effort-title" style={{ '--at': level } as CSSProperties}>
            <i aria-hidden="true" />
            {EFFORTS.map((item) => <button key={item.id} type="button" role="menuitemradio" aria-checked={effort === item.id} title={item.hint} onClick={() => setState((state) => ({ ...state, effort: item.id }))}>{item.name}</button>)}
          </div>
          <p className="effort-hint" key={effort}>{EFFORTS[level].hint}</p>
          {__DESKTOP_UI__ && <>
            <p className="code-env-title">Azioni</p>
            <button type="button" role="menuitemcheckbox" aria-checked={agent} onClick={toggle}>
              <span className="code-env-icon"><Icon name="wand" size={17} /></span>
              <span className="code-env-text"><strong>Agente</strong><small>Usa browser, file e finestre del PC. Chiede conferma prima di ogni azione con effetti.</small></span>
              <span className={`context-switch${agent ? ' on' : ''}`} aria-hidden="true"><i /></span>
            </button>
          </>}
        </>
      )}
    </MenuChip>
  );
}

export function ComposerContext({ code, notify, onEditProject }: { code: boolean; notify: (text: string) => void; onEditProject: (id: string) => void }) {
  const name = useStore((state) => (projectFor(state.activeId, state) ?? state.projects.find((item) => item.id === state.projectView))?.name ?? null);
  return (
    <div className="composer-context">
      <ProjectPicker notify={notify} onEditProject={onEditProject} />
      {code && <CodeEnvironment projectName={name} notify={notify} />}
      <span className="context-spacer" aria-hidden="true" />
      <ModePicker />
    </div>
  );
}
