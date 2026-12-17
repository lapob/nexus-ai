/**
 * Stato di NexusNXS AI letto nel browser da /api/status (stessa origine). Una sola richiesta condivisa da
 * intestazione e home, riusata per 30 secondi: nessun doppione mentre la pagina si apre.
 */
export type LiveState = "online" | "paused" | "offline";

const REUSE_MS = 30_000;
let pending: Promise<LiveState> | null = null;
let fetchedAt = 0;

export function liveStatus(): Promise<LiveState> {
  if (pending && Date.now() - fetchedAt < REUSE_MS) return pending;
  fetchedAt = Date.now();
  pending = fetch("/api/status", { cache: "no-store", keepalive: true })
    .then((response) => response.json())
    .then((value: { online?: unknown; paused?: unknown }): LiveState => (value.online === true ? "online" : value.paused === true ? "paused" : "offline"))
    .catch((): LiveState => "offline");
  return pending;
}