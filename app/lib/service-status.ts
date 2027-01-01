import { NEXUSNXS_AI_ACCESS_URL, NEXUSNXS_AI_READINESS_URL } from "./service-endpoints";

type NexusNxsAiStatus = {
  /** Chi visita può usarla adesso. */
  online: boolean;
  /** Il server risponde ma l'AI non è a disposizione: spenta o riservata al proprietario, senza distinguere. */
  paused: boolean;
  /** Il servizio funziona, aperto o no: è ciò che misura lo storico. */
  ready: boolean;
  latencyMs: number | null;
  checkedAt: Date;
};

const STATUS_TTL_MS = 10_000;
let cachedStatus: NexusNxsAiStatus | null = null;
let cachedUntil = 0;
let pendingCheck: Promise<NexusNxsAiStatus> | null = null;

/** L'ingresso è aperto a tutti? Senza risposta vale la prontezza del servizio. */
async function openToAll(): Promise<boolean> {
  const response = await fetch(NEXUSNXS_AI_ACCESS_URL, { cache: "no-store", signal: AbortSignal.timeout(4000) }).catch(() => null);
  await response?.body?.cancel();
  return response?.status !== 403;
}

async function probeNexusNxsAi(): Promise<NexusNxsAiStatus> {
  const started = Date.now();
  const checkedAt = new Date();

  try {
    const response = await fetch(NEXUSNXS_AI_READINESS_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    // /readyz risponde 503 anche quando l'AI è in pausa: il corpo dice quale dei due casi.
    const data = await response.json().catch(() => ({})) as { status?: string };
    const paused = response.status === 503 && data.status === "paused";
    if (!response.ok && !paused) console.warn("NEXUSNXS_AI_HEALTH_CHECK_UNAVAILABLE", response.status);
    const latencyMs = Date.now() - started;
    const ready = response.ok && data.status === "ready";
    const online = ready && await openToAll();
    return {
      online,
      paused: paused || (ready && !online),
      ready,
      latencyMs,
      checkedAt,
    };
  } catch {
    console.warn("NEXUSNXS_AI_HEALTH_CHECK_FAILED");
    return { online: false, paused: false, ready: false, latencyMs: null, checkedAt };
  }
}

export async function checkNexusNxsAi(): Promise<NexusNxsAiStatus> {
  if (cachedStatus && Date.now() < cachedUntil) return cachedStatus;
  if (pendingCheck) return pendingCheck;

  pendingCheck = probeNexusNxsAi()
    .then((status) => {
      cachedStatus = status;
      cachedUntil = Date.now() + STATUS_TTL_MS;
      return status;
    })
    .finally(() => {
      pendingCheck = null;
    });

  return pendingCheck;
}
