/**
 * @module web/service-status
 * @description Lo stato del servizio com'è davvero, con le stesse parole ovunque: un'AI spenta è spenta, mai «in accensione».
 */
export type ReachedStatus = 'ready' | 'preparing' | 'paused' | 'offline';
export type ServiceStatus = ReachedStatus | 'unknown';

export const STATUS_LABEL: Record<ServiceStatus, string> = { ready: 'Online', preparing: 'In accensione', paused: 'Non disponibile', offline: 'Non disponibile', unknown: 'Connessione…' };

/** Un'accensione dura al massimo pochi minuti: oltre questo limite l'attesa non è più un'accensione. */
export const STARTING_LIMIT_MS = 180_000;

/** Aperta, chiusa (privata o spenta) o non ancora saputo: la pagina mostra una cosa sola per volta. */
export type Access = 'unknown' | 'open' | 'shut';

/**
 * `admitted` è null finché non si sa. Un'attesa breve a pagina aperta non la chiude; da chiusa, si apre solo quando l'AI è pronta.
 */
export function nextAccess(before: Access, status: ServiceStatus, admitted: boolean | null, busy: boolean): Access {
  if (admitted === false) return 'shut';
  if (status === 'paused' || status === 'offline') return busy && before === 'open' ? 'open' : 'shut';
  if (status === 'preparing') return before === 'open' ? 'open' : 'shut';
  if (status === 'unknown' || admitted === null) return before;
  return 'open';
}

export function reachedStatus(ok: boolean, declared: unknown): ReachedStatus {
  if (ok) return 'ready';
  return declared === 'paused' || declared === 'offline' ? declared : 'preparing';
}

/** Interpreta readyz: 200 pronto; spenta o irraggiungibile quando il server o il gateway lo dichiara; il resto è avvio. */
export async function readStatus(response: Response): Promise<ReachedStatus> {
  if (response.status === 502 || response.status === 504) return 'offline';
  const body = response.ok ? null : await response.json().catch(() => null) as { status?: unknown } | null;
  return reachedStatus(response.ok, body?.status);
}
