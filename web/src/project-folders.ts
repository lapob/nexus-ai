/**
 * @module web/project-folders
 * @description Cartelle vive nell'app desktop: i file di una cartella collegata entrano nel progetto e lo seguono. Il
 * programma legge il disco, qui arrivano nome e testi. Caricato solo dove il ponte del desktop le offre.
 */
import { useSyncExternalStore } from 'react';
import { desktopBridge } from './platform';
import { PROJECT_LIMITS, getState, subscribe, updateProject, type ProjectFile } from './store';

type Change = { id: string; name: string; files: ProjectFile[]; missing: boolean };

/** Prefisso dei file arrivati da una cartella (lo assegna application/project-folders). */
export const fromFolder = (file: ProjectFile) => file.id.startsWith('d-');

let folders: Record<string, string> = {};
const listeners = new Set<() => void>();
const publish = (next: Record<string, string>) => { folders = next; for (const listener of listeners) listener(); };

/** Nome della cartella collegata al progetto, vuoto se non ce n'è. */
export const useFolder = (id: string) => useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => folders[id] ?? '');

/** Prima i file aggiunti a mano, poi quelli della cartella finché c'è posto. */
export function blend(current: ProjectFile[], incoming: ProjectFile[]): ProjectFile[] {
  const files = current.filter((file) => !fromFolder(file));
  let total = files.reduce((sum, file) => sum + file.text.length, 0);
  for (const file of incoming) {
    if (files.length >= PROJECT_LIMITS.files) break;
    if (total + file.text.length > PROJECT_LIMITS.totalChars) continue;
    total += file.text.length;
    files.push(file);
  }
  return files;
}

function receive({ id, name, files, missing }: Change) {
  // Cartella momentaneamente assente (disco staccato): i testi già letti restano.
  if (missing) return;
  const project = getState().projects.find((item) => item.id === id);
  // All'avvio la cartella può arrivare prima dei progetti: si applica appena compaiono.
  if (!project) { const stop = subscribe(() => { if (getState().projects.some((item) => item.id === id)) { stop(); receive({ id, name, files, missing }); } }); return; }
  const next = blend(project.files, files);
  if (next.map((file) => file.id).join() !== project.files.map((file) => file.id).join()) updateProject(id, () => ({ files: next }));
}

export async function linkFolder(id: string): Promise<string> {
  const name = String(await desktopBridge!.linkProjectFolder(id) || '');
  if (name) publish({ ...folders, [id]: name });
  return name;
}

export async function unlinkFolder(id: string) {
  await desktopBridge!.unlinkProjectFolder(id);
  const { [id]: _removed, ...rest } = folders;
  publish(rest);
  updateProject(id, (project) => ({ files: project.files.filter((file) => !fromFolder(file)) }));
}

/** Comincia a seguire le cartelle collegate. Eliminare un progetto scollega la sua (register-ipc). */
export function startProjectFolders(): () => void {
  if (typeof desktopBridge?.projectFolders !== 'function') return () => {};
  const stop = desktopBridge.onProjectFolder(receive);
  void Promise.resolve(desktopBridge.projectFolders()).then((found: Record<string, string> | null) => publish(found ?? {})).catch(() => null);
  return stop;
}
