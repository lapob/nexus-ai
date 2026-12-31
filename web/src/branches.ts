/**
 * @module web/branches
 * @description Rami di una conversazione: ogni ramo è una conversazione completa, la famiglia li tiene insieme.
 */
import type { Conversation, State } from './store.ts';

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
