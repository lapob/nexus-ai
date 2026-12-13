/**
 * @module web/project-merge
 * @description Unione pura tra progetti del browser e dell'archivio (disco del desktop o tuo server): nessuna
 * dipendenza dal DOM, testabile direttamente.
 */
import type { StoredProject } from './platform';
import type { Project, State } from './store';

export function members(state: State, id: string) {
  return Object.entries(state.projectOf).filter(([, project]) => project === id).map(([conversation]) => conversation).sort();
}

/** Unisce l'elenco del server con lo stato locale: per ogni progetto vince la versione aggiornata più di recente. */
export function mergeProjects(current: State, remote: StoredProject[], firstSync: boolean): Pick<State, 'projects' | 'projectOf' | 'projectView'> {
  const local = new Map(current.projects.map((project) => [project.id, project]));
  const remoteIds = new Set(remote.map((project) => project.id));
  const projects: Project[] = [];
  const projectOf: Record<string, string> = {};
  for (const item of remote) {
    const mine = local.get(item.id);
    if (mine && mine.updatedAt > item.updatedAt) {
      projects.push(mine);
      for (const conversation of members(current, mine.id)) projectOf[conversation] = mine.id;
    } else {
      const { conversations, ...project } = item;
      projects.push(project);
      for (const conversation of conversations) projectOf[conversation] = item.id;
    }
  }
  // Prima volta: i progetti che esistevano solo qui salgono sul server. Dopo, un progetto assente è stato eliminato altrove.
  if (firstSync) for (const project of current.projects) if (!remoteIds.has(project.id)) {
    projects.push(project);
    for (const conversation of members(current, project.id)) projectOf[conversation] = project.id;
  }
  projects.sort((a, b) => b.updatedAt - a.updatedAt);
  const projectView = current.projectView && projects.some((project) => project.id === current.projectView) ? current.projectView : null;
  return { projects, projectOf, projectView };
}
