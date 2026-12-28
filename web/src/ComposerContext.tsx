/**
 * @module web/ComposerContext
 * @description Riga di contesto sotto la casella del messaggio, come in Claude Code: a sinistra il progetto
 * («Inizia da zero» o il progetto scelto) e, nello spazio Codice, dove lavora (Locale/Cloud); a destra la modalità
 * di risposta (Rapido/Approfondito). Ogni scelta è un menu contenuto, navigabile da tastiera. Caricato dopo l'avvio.
 */
import { AnimatePresence, m } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { desktopBridge } from './platform';
import { CodeEnvironment } from './CodeEnvironment';
import { useMenuPlacement } from './menu-placement';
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
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const items = [...(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])];
      if (!items.length) return;
      event.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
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

function Choice({ icon, title, hint, checked, onPick }: { icon: IconName; title: string; hint: string; checked: boolean; onPick: () => void }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={checked} onClick={onPick}>
      <span className="code-env-icon"><Icon name={icon} size={17} /></span>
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

/** Modalità di risposta, a destra come il selettore del modello in Claude; dentro anche la ricerca web dal vivo. */
function ModePicker({ live }: { live: boolean }) {
  const mode = useStore((state) => state.mode);
  const web = useStore((state) => state.web) && live;
  const { agent, toggle } = useAgentMode();
  const set = (next: 'fast' | 'deep') => setState((state) => ({ ...state, mode: next }));
  return (
    <MenuChip label={`NexusNXS ${mode === 'deep' ? 'Approfondito' : 'Rapido'}${agent ? ', agente attivo' : ''}${web ? ', con ricerca web' : ''}: modalità di risposta`} title="Modalità di risposta" align="end"
      chip={<span className="context-model">{agent && <span className="context-web" title="Agente attivo"><Icon name="wand" size={14} /></span>}{web && <span className="context-web" title="Ricerca web attiva"><Icon name="globe" size={14} /></span>}<strong>NexusNXS</strong>{' '}<span>{mode === 'deep' ? 'Approfondito' : 'Rapido'}</span></span>}>
      {(close) => (
        <>
          <p className="code-env-title">Modalità di risposta</p>
          <Choice icon="bolt" title="Rapido" hint="Risponde subito con il modello veloce. Ideale per quasi tutto." checked={mode !== 'deep'} onPick={() => { set('fast'); close(); }} />
          <Choice icon="sparkles" title="Approfondito" hint="Ragiona più a lungo e risponde in modo più completo. Più lento." checked={mode === 'deep'} onPick={() => { set('deep'); close(); }} />
          {live && <><p className="code-env-title">Fonti</p>
          <button type="button" role="menuitemcheckbox" aria-checked={web} onClick={() => setState((state) => ({ ...state, web: !state.web }))}>
            <span className="code-env-icon"><Icon name="globe" size={17} /></span>
            <span className="code-env-text"><strong>Cerca sul web</strong><small>Ogni risposta parte da una ricerca dal vivo, con le fonti citate.</small></span>
            <span className={`context-switch${web ? ' on' : ''}`} aria-hidden="true"><i /></span>
          </button></>}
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

export function ComposerContext({ live, code, notify, onEditProject }: { /** C'è la ricerca sul web. */ live: boolean; code: boolean; notify: (text: string) => void; onEditProject: (id: string) => void }) {
  const name = useStore((state) => (projectFor(state.activeId, state) ?? state.projects.find((item) => item.id === state.projectView))?.name ?? null);
  return (
    <div className="composer-context">
      <ProjectPicker notify={notify} onEditProject={onEditProject} />
      {code && <CodeEnvironment projectName={name} notify={notify} />}
      <span className="context-spacer" aria-hidden="true" />
      <ModePicker live={live} />
    </div>
  );
}
