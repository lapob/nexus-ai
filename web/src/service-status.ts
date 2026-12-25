/**
 * @module web/service-status
 * @description Lo stato del servizio com'è davvero, con le stesse parole ovunque: un'AI spenta è spenta, mai «in accensione».
 */
export type ReachedStatus = 'ready' | 'preparing' | 'paused' | 'offline';
export type ServiceStatus = ReachedStatus | 'unknown';

export const STATUS_LABEL: Record<ServiceStatus, string> = { ready: 'Online', preparing: 'In accensione', paused: 'AI spenta', offline: 'Offline', unknown: 'Connessione…' };

/** Perché ora non si può inviare; vuoto quando si può. */
export const BLOCKED_LABEL: Partial<Record<ServiceStatus, string>> = { paused: 'L’AI è spenta', offline: 'Server non raggiungibile' };

/** Un'accensione dura al massimo pochi minuti: oltre questo limite l'attesa non è più un'accensione. */
export const STARTING_LIMIT_MS = 180_000;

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
