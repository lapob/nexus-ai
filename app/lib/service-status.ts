import { NEXUSNXS_AI_ACCESS_URL, NEXUSNXS_AI_READINESS_URL } from "./service-endpoints";

type NexusNxsAiStatus = {
  /** Chi visita può usarla adesso. */
  online: boolean;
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
  const checkedAt = new Date();

  try {
    const response = await fetch(NEXUSNXS_AI_READINESS_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    const data = await response.json().catch(() => ({})) as { status?: string };
    return { online: response.ok && data.status === "ready" && await openToAll(), checkedAt };
  } catch {
    console.warn("NEXUSNXS_AI_HEALTH_CHECK_FAILED");
    return { online: false, checkedAt };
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
