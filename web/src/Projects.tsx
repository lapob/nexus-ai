/**
 * @module web/Projects
 * @description Progetti come in Claude: cartelle di conversazioni con istruzioni e file propri, usati come contesto di ogni risposta.
 * Sul desktop restano su disco, con la web app collegata stanno sul tuo server (project-sync), sul web ospite nel browser.
 */
import { lang } from './locale.ts';
import { m } from 'framer-motion';
import { leave } from './leave';
import { SHEET, VEIL } from './motion';
import { useEffect, useRef, useState } from 'react';
import { acceptedMime } from './attachment-files';
import { formatSize } from './attachments';
import { Icon } from './Icon';
import { desktopBridge } from './platform';
import { fromFolder, linkFolder, unlinkFolder, useFolder } from './project-folders';
import { PROJECT_LIMITS, createProject, deleteProject, openProject, uid, updateProject, useStore, type Project, type ProjectFile } from './store';

const TEXT_ACCEPT = 'text/*,.md,.csv,.tsv,.log,.json,.xml,.yaml,.yml,.js,.ts,.tsx,.jsx,.py,.java,.c,.cpp,.h,.cs,.go,.rs,.rb,.php,.html,.css,.sql,.sh,.ps1,.ini,.toml,.srt,.vtt,.tex';

/** Legge solo file di testo, entro i limiti del progetto; gli errori sono già frasi per l'utente. */
async function readProjectFiles(files: File[], current: ProjectFile[]): Promise<{ accepted: ProjectFile[]; errors: string[] }> {
  const accepted: ProjectFile[] = [];
  const errors: string[] = [];
  let total = current.reduce((sum, file) => sum + file.text.length, 0);
  for (const file of files) {
    if (current.length + accepted.length >= PROJECT_LIMITS.files) { errors.push(`Un progetto contiene al massimo ${PROJECT_LIMITS.files} file.`); break; }
    const mime = acceptedMime(file);
    if (!mime || mime.startsWith('image/') || mime === 'application/pdf') { errors.push(`${file.name}: nei progetti vanno file di testo o codice.`); continue; }
    const text = (await file.text()).replace(/\u0000/g, '');
    if (!text.trim()) { errors.push(`${file.name}: file vuoto.`); continue; }
    if (text.length > PROJECT_LIMITS.fileChars) { errors.push(`${file.name}: supera ${Math.round(PROJECT_LIMITS.fileChars / 1000)} mila caratteri.`); continue; }
    if (total + text.length > PROJECT_LIMITS.totalChars) { errors.push('Spazio del progetto esaurito: rimuovi un file prima di aggiungerne altri.'); break; }
    total += text.length;
    accepted.push({ id: uid(), name: file.name.slice(0, 120), size: file.size, text });
  }
  return { accepted, errors };
}

const relative = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
function updatedLabel(at: number) {
  const days = Math.round((at - Date.now()) / 86_400_000);
  if (days > -1) return 'Aggiornato oggi';
  if (days > -30) return `Aggiornato ${relative.format(days, 'day')}`;
  return `Aggiornato ${relative.format(Math.round(days / 30), 'month')}`;
}

/**
 * Pagina «Progetti» come in Claude: cerca, crea, apri. Ogni scheda mostra istruzioni, chat e file;
 * aprire un progetto filtra la cronologia e le chat nuove ne ereditano istruzioni e file.
 */
export function ProjectsPage({ onEdit, onClose, disabled, storage }: { onEdit: (id: string) => void; onClose: () => void; disabled: boolean; storage: string }) {
  const projects = useStore((state) => state.projects);
  const projectOf = useStore((state) => state.projectOf);
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase('it');
  const count = (id: string) => Object.values(projectOf).filter((value) => value === id).length;
  const visible = projects.filter((project) => !needle || `${project.name} ${project.instructions}`.toLocaleLowerCase('it').includes(needle))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const full = projects.length >= PROJECT_LIMITS.projects;
  return (
    <section className="projects-page" aria-labelledby="projects-title">
      <header className="projects-page-head">
        <div>
          <h2 id="projects-title">Progetti</h2>
          <p className="muted">{storage}</p>
        </div>
        {projects.length > 0 && <button type="button" className="primary-small" disabled={disabled || full} onClick={() => { onEdit(createProject()); onClose(); }}><Icon name="plus" size={17} />Nuovo progetto</button>}
      </header>
      {projects.length > 3 && (
        <label className="search projects-search"><Icon name="search" size={18} /><input type="search" placeholder="Cerca un progetto" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Cerca un progetto" /></label>
      )}
      {projects.length === 0 ? (
        <div className="projects-empty">
          <span className="projects-empty-mark"><Icon name="stack" size={30} /></span>
          <h3>Tutto su un argomento, in un posto solo</h3>
          <p>Un progetto raccoglie chat, istruzioni e file su un argomento. Ogni chat aperta dentro il progetto li usa come contesto.</p>
          <button type="button" className="primary-small" disabled={disabled} onClick={() => { onEdit(createProject()); onClose(); }}><Icon name="folderPlus" size={18} />Crea il primo progetto</button>
        </div>
      ) : (
        <ul className="project-grid">
          {visible.map((project, index) => (
            <m.li key={project.id} className="project-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 8) * 0.03, type: 'spring', stiffness: 420, damping: 36, mass: 0.8 }}>
              <button type="button" className="project-card-open" disabled={disabled} onClick={() => { openProject(project.id); onClose(); }}>
                <strong>{project.name}</strong>
                <span className="project-card-text">{project.instructions.trim() || 'Nessuna istruzione: aggiungile per guidare le risposte.'}</span>
                <small>{[count(project.id) ? `${count(project.id)} chat` : '', project.files.length ? `${project.files.length} file` : '', updatedLabel(project.updatedAt)].filter(Boolean).join(', ')}</small>
              </button>
              <button type="button" className="icon-button small project-card-edit" aria-label={`Istruzioni e file di ${project.name}`} title="Istruzioni e file" onClick={() => onEdit(project.id)}><Icon name="sliders" size={16} /></button>
            </m.li>
          ))}
          {visible.length === 0 && <li className="muted">Nessun progetto corrisponde.</li>}
        </ul>
      )}
    </section>
  );
}

/** Scheda del progetto: nome, istruzioni, file. Le modifiche si applicano subito; eliminare chiede conferma. */
export function ProjectSheet({ projectId, onClose, notify }: { projectId: string; onClose: () => void; notify: (message: string) => void }) {
  const project = useStore((state) => state.projects.find((item) => item.id === projectId) ?? null);
  const fileRef = useRef<HTMLInputElement>(null);
  const folder = useFolder(projectId);
  const [confirming, setConfirming] = useState(false);
  const [dragging, setDragging] = useState(false);
  useEffect(() => { if (!project) onClose(); }, [project, onClose]);
  useEffect(() => { if (!confirming) return; const timer = window.setTimeout(() => setConfirming(false), 3_000); return () => window.clearTimeout(timer); }, [confirming]);
  if (!project) return null;
  const used = project.files.reduce((sum, file) => sum + file.text.length, 0);
  const add = async (files: File[]) => {
    if (!files.length) return;
    const { accepted, errors } = await readProjectFiles(files, project.files);
    if (accepted.length) updateProject(project.id, (current) => ({ files: [...current.files, ...accepted] }));
    if (errors.length) notify(errors[0]);
  };
  const own = project.files.filter((file) => !fromFolder(file));
  const shared = project.files.length - own.length;
  const patch = (update: Partial<Project>) => updateProject(project.id, () => update);
  return (
    <m.div className="overlay" role="presentation" onMouseDown={onClose} {...VEIL}>
      <m.section className="sheet glass project-sheet" role="dialog" aria-modal="true" aria-labelledby="project-title" onMouseDown={(event) => event.stopPropagation()}
        {...SHEET}>
        <header>
          <h2 id="project-title"><Icon name="folder" />Progetto</h2>
          <button type="button" className="icon-button" aria-label="Chiudi" onClick={onClose}><Icon name="close" /></button>
        </header>
        <label htmlFor="project-name">Nome</label>
        <input id="project-name" className="field" value={project.name} maxLength={PROJECT_LIMITS.name} autoFocus={project.name === 'Nuovo progetto'}
          onFocus={(event) => { if (project.name === 'Nuovo progetto') event.currentTarget.select(); }}
          onChange={(event) => patch({ name: event.target.value })} onBlur={(event) => { if (!event.target.value.trim()) patch({ name: 'Nuovo progetto' }); }} />
        <label htmlFor="project-instructions">Istruzioni</label>
        <textarea id="project-instructions" className="field project-instructions" rows={5} maxLength={PROJECT_LIMITS.instructions} value={project.instructions}
          placeholder="Come deve rispondere NexusNXS in questo progetto: ruolo, tono, formato, cosa evitare…" onChange={(event) => patch({ instructions: event.target.value })} />
        <small className="muted counter">{project.instructions.length.toLocaleString(lang)} / {PROJECT_LIMITS.instructions.toLocaleString(lang)}</small>
        <div className="project-files-head">
          <span>File del progetto</span>
          <small className="muted">{Math.round((used / PROJECT_LIMITS.totalChars) * 100)}% dello spazio</small>
        </div>
        <div className="project-drop" data-dragging={dragging}
          onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); } }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); void add([...event.dataTransfer.files]); }}>
          {(own.length > 0 || folder) && (
            <ul className="attachment-list project-files">
              {folder && (
                <li className="attachment project-folder" title="Si aggiorna da sola quando cambiano i file">
                  <Icon name="folder" /><span>{folder}</span><small>{shared} file</small>
                  <button type="button" className="icon-button small" aria-label={`Scollega ${folder}`} onClick={(event) => void leave([event.currentTarget.closest('.attachment')], () => void unlinkFolder(project.id))}><Icon name="close" /></button>
                </li>
              )}
              {own.map((file) => (
                <li key={file.id} className="attachment">
                  <Icon name="file" /><span title={file.name}>{file.name}</span><small>{formatSize(file.size)}</small>
                  <button type="button" className="icon-button small" aria-label={`Rimuovi ${file.name}`} onClick={(event) => void leave([event.currentTarget.closest('.attachment')], () => updateProject(project.id, (current) => ({ files: current.files.filter((item) => item.id !== file.id) })))}><Icon name="close" /></button>
                </li>
              ))}
            </ul>
          )}
          <input ref={fileRef} type="file" accept={TEXT_ACCEPT} multiple hidden onChange={(event) => { void add([...(event.target.files ?? [])]); event.target.value = ''; }} />
          <button type="button" className="row-button" onClick={() => fileRef.current?.click()} disabled={project.files.length >= PROJECT_LIMITS.files}>
            <Icon name="upload" size={18} />{project.files.length || folder ? 'Aggiungi file' : 'Aggiungi o trascina file di testo e codice'}
          </button>
          {!folder && typeof desktopBridge?.linkProjectFolder === 'function' && (
            <button type="button" className="row-button" onClick={() => void linkFolder(project.id).catch(() => notify('Cartella non collegata: riprova.'))}><Icon name="folderPlus" size={18} />Collega una cartella</button>
          )}
        </div>
        <footer className="project-foot">
          <button type="button" className={`ghost${confirming ? ' danger' : ''}`} onClick={() => { if (!confirming) { setConfirming(true); return; } deleteProject(project.id); notify('Progetto eliminato: le sue chat restano nella cronologia.'); }}>
            <Icon name={confirming ? 'check' : 'trash'} size={17} />{confirming ? 'Conferma eliminazione' : 'Elimina progetto'}
          </button>
          <button type="button" className="primary-small" onClick={onClose}>Fatto</button>
        </footer>
      </m.section>
    </m.div>
  );
}
