/**
 * @module web/project-sync
 * @description Sincronizza i progetti con l'archivio del trasporto: disco dell'app desktop o tuo server dalla web app
 * collegata (stesso archivio, quindi stessi progetti ovunque). Il browser resta la copia di lavoro: le modifiche
 * partono dopo una breve pausa, le novità degli altri dispositivi arrivano al ritorno sulla finestra e ogni minuto.
 * Prima sincronizzazione: i progetti nati solo in questo browser vengono caricati, non persi.
 */
import type { ProjectTarget, StoredProject } from './platform';
import { mergeProjects, members } from './project-merge';
import { getState, setState, subscribe, type Project, type State } from './store';

const toStored = (state: State, project: Project): StoredProject => ({ ...project, conversations: members(state, project.id) });

const SYNCED_KEY = 'nxs.projects.synced';
const SAVE_DELAY_MS = 700;
const REFRESH_MS = 60_000;

/** Firma del contenuto: cambia con nome, istruzioni, file o chat del progetto, non con il solo orario. */
function signature(project: Pick<StoredProject, 'name' | 'instructions' | 'files' | 'conversations'>) {
  return JSON.stringify([project.name, project.instructions, project.files.map((file) => [file.id, file.text.length]), [...project.conversations].sort()]);
}

/** Avvia la sincronizzazione; restituisce la funzione che la ferma. `onError` riceve frasi per l'utente. */
export function startProjectSync(target: ProjectTarget, onError: (message: string) => void = () => {}): () => void {
  let stopped = false;
  let ready = false;
  const sent = new Map<string, string>();
  const timers = new Map<string, number>();
  let lastError = 0;
  const fail = (message: string) => { if (Date.now() - lastError > 30_000) { lastError = Date.now(); onError(message); } };

  const refresh = async () => {
    if (stopped || timers.size) return; // una modifica in partenza non viene sovrascritta dalla copia del server
    try {
      const remote = await target.list();
      if (stopped || timers.size) return;
      let firstSync = false;
      try { firstSync = !window.localStorage.getItem(SYNCED_KEY); } catch { /* archivio negato: si tratta come già sincronizzato */ }
      setState((current) => ({ ...current, ...mergeProjects(current, remote, firstSync) }));
      sent.clear();
      for (const item of remote) sent.set(item.id, signature(item));
      try { window.localStorage.setItem(SYNCED_KEY, '1'); } catch { /* nulla da ricordare */ }
      ready = true;
      push();
    } catch { fail('Progetti non sincronizzati: riprovo tra poco.'); }
  };

  const save = (id: string) => {
    timers.delete(id);
    const state = getState();
    const project = state.projects.find((item) => item.id === id);
    if (!project || stopped) return;
    const stored = toStored(state, project);
    const mark = signature(stored);
    // L'orario sale anche quando cambiano solo le chat del progetto: così il server accetta la versione più nuova.
    target.save({ ...stored, updatedAt: Math.max(project.updatedAt, Date.now()) })
      .then(() => sent.set(id, mark))
      .catch(() => fail('Un progetto non è stato salvato: riprovo alla prossima modifica.'));
  };

  const push = () => {
    if (!ready || stopped) return;
    const state = getState();
    const present = new Set<string>();
    for (const project of state.projects) {
      present.add(project.id);
      if (sent.get(project.id) === signature(toStored(state, project))) continue;
      window.clearTimeout(timers.get(project.id));
      timers.set(project.id, window.setTimeout(() => save(project.id), SAVE_DELAY_MS));
    }
    for (const id of [...sent.keys()]) {
      if (present.has(id)) continue;
      sent.delete(id);
      window.clearTimeout(timers.get(id));
      timers.delete(id);
      target.remove(id).catch(() => fail('Eliminazione del progetto non sincronizzata.'));
    }
  };

  const unsubscribe = subscribe(push);
  const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);
  const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, REFRESH_MS);
  void refresh();
  return () => {
    stopped = true;
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', onVisible);
    window.clearInterval(interval);
    for (const timer of timers.values()) window.clearTimeout(timer);
  };
}
