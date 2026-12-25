/**
 * @module web/branches
 * @description Rami di una conversazione: ogni ramo è una conversazione completa, la famiglia li tiene insieme. Dove si
 * dividono non è scritto da nessuna parte: si ricava confrontando i messaggi, così resta giusto anche quando la
 * cronologia torna dal disco con identificativi nuovi. Solo calcolo, nessuna interfaccia.
 */
import type { Conversation, Message, State } from './store.ts';

// #region Famiglia

/** Rami della stessa conversazione, compresa lei; da sola se non è mai stata divisa. */
export function family(id: string | null | undefined, state: Pick<State, 'conversations' | 'familyOf'>): Conversation[] {
  const root = id ? state.familyOf[id] : undefined;
  return state.conversations.filter((item) => item.id === id || (root !== undefined && state.familyOf[item.id] === root));
}

/** Una riga per famiglia: il ramo aperto, altrimenti il più recente. L'ordine dell'elenco resta quello ricevuto. */
export function onePerFamily<T>(items: T[], idOf: (item: T) => string, familyOf: Record<string, string>, activeId: string | null = null): T[] {
  const activeRoot = activeId ? familyOf[activeId] : undefined;
  const seen = new Set<string>();
  return items.flatMap((item) => {
    const root = familyOf[idOf(item)];
    if (!root) return [item];
    if (seen.has(root)) return [];
    seen.add(root);
    return [root === activeRoot ? items.find((entry) => idOf(entry) === activeId) ?? item : item];
  });
}

// #endregion
// #region Punti di divisione

const same = (a: Message, b: Message) => a.role === b.role && a.content === b.content;

/** Quanti messaggi iniziali hanno in comune. */
export function sharedLength(a: Message[], b: Message[]) {
  const limit = Math.min(a.length, b.length);
  let at = 0;
  while (at < limit && same(a[at], b[at])) at += 1;
  return at;
}

export interface BranchPoint { /** Versione mostrata, da 0. */ current: number; /** Conversazione da aprire per ogni versione. */ ids: string[] }

/** Messaggi della conversazione che hanno altre versioni in un altro ramo, per posizione. */
export function branchPoints(active: Conversation, members: Conversation[]): Map<number, BranchPoint> {
  const others = new Map<number, Conversation[]>();
  for (const member of members) {
    if (member.id === active.id) continue;
    const at = sharedLength(active.messages, member.messages);
    // Un ramo che finisce dove l'altro continua non è una versione diversa: si raggiunge dalla mappa.
    if (at >= active.messages.length || at >= member.messages.length) continue;
    others.set(at, [...(others.get(at) ?? []), member]);
  }
  const points = new Map<number, BranchPoint>();
  for (const [at, list] of others) {
    const versions: Array<{ message: Message; id: string; updatedAt: number }> = [{ message: active.messages[at], id: active.id, updatedAt: Infinity }];
    for (const member of list) {
      const message = member.messages[at];
      const known = versions.find((version) => same(version.message, message));
      if (!known) versions.push({ message, id: member.id, updatedAt: member.updatedAt });
      else if (member.updatedAt > known.updatedAt) { known.id = member.id; known.updatedAt = member.updatedAt; }
    }
    versions.sort((a, b) => a.message.createdAt - b.message.createdAt);
    points.set(at, { ids: versions.map((version) => version.id), current: versions.findIndex((version) => version.id === active.id) });
  }
  return points;
}

// #endregion
// #region Mappa

export interface BranchRow {
  /** Conversazione che si apre; null per i tratti comuni a più rami. */
  id: string | null;
  label: string;
  updatedAt: number;
  depth: number;
  /** Riga da cui parte (-1 per l'inizio). */
  parent: number;
}

const excerpt = (messages: Message[]) => {
  const message = messages.find((item) => item.role === 'user');
  if (message) return message.content.replace(/\s+/g, ' ').trim().slice(0, 120);
  return messages.length ? messages[0].content.replace(/[#*|`>_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Altra risposta' : 'Da continuare';
};

/** Righe della mappa, dall'inizio alle punte: i tratti comuni una volta sola, poi ogni ramo rientrato sotto di loro. */
export function branchRows(members: Conversation[]): BranchRow[] {
  const rows: BranchRow[] = [];
  const walk = (group: Conversation[], from: number, depth: number, parent: number) => {
    if (group.length === 1) {
      const [item] = group;
      rows.push({ id: item.id, label: excerpt(item.messages.slice(from)), updatedAt: item.updatedAt, depth, parent });
      return;
    }
    const to = Math.min(...group.slice(1).map((item) => sharedLength(group[0].messages, item.messages)));
    let base = parent;
    let next = depth;
    if (to > from) {
      base = rows.push({ id: null, label: excerpt(group[0].messages.slice(from, to)), updatedAt: 0, depth, parent }) - 1;
      next = depth + 1;
    }
    const versions: Conversation[][] = [];
    for (const item of group) {
      const known = item.messages.length > to && versions.find((version) => version[0].messages.length > to && same(version[0].messages[to], item.messages[to]));
      if (known) known.push(item); else versions.push([item]);
    }
    const startedAt = (version: Conversation[]) => version[0].messages[to]?.createdAt ?? Infinity;
    versions.sort((a, b) => startedAt(a) - startedAt(b));
    for (const version of versions) walk(version, to, next, base);
  };
  if (members.length) walk(members, 0, 0, -1);
  return rows;
}

// #endregion
