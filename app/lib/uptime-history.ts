/**
 * Storico pubblico di disponibilità: il Worker controlla la prontezza di NexusNXS AI ogni 5 minuti (cron) e salva
 * solo l'esito (giorno UTC, fascia di 5 minuti, raggiungibile sì/no). Nessun indirizzo, nessun dato personale,
 * nessun dettaglio del server. Le righe oltre 95 giorni vengono eliminate.
 */

export const UPTIME_DAYS = 90;
export const SLOT_MINUTES = 5;
const SLOTS_PER_DAY = (24 * 60) / SLOT_MINUTES;
const RETENTION_DAYS = 95;

/** Sottoinsieme di D1 usato dallo storico (lo stesso database del blocco salute aggiornamenti). */
export interface UptimeDatabase {
  prepare(sql: string): { bind(...values: unknown[]): { run(): Promise<unknown>; all<T>(): Promise<{ results: T[] }> } };
}

export type UptimeLevel = "ok" | "warn" | "down" | "none";
export type UptimeDay = { day: string; ok: number; total: number; level: UptimeLevel };
export type UptimeTimeline = { days: UptimeDay[]; measuredDays: number; ratio: number | null };

const SCHEMA = "CREATE TABLE IF NOT EXISTS uptime_probe (day TEXT NOT NULL, slot INTEGER NOT NULL, ok INTEGER NOT NULL, PRIMARY KEY (day, slot))";

const isoDay = (at: Date) => at.toISOString().slice(0, 10);
const shiftDays = (at: Date, days: number) => new Date(at.getTime() + days * 86_400_000);

export function slotOf(at: Date): number {
  return Math.min(SLOTS_PER_DAY - 1, Math.floor((at.getUTCHours() * 60 + at.getUTCMinutes()) / SLOT_MINUTES));
}

/** Registra un controllo; una sola riga per fascia, l'ultimo esito vince. */
export async function recordProbe(db: UptimeDatabase, at: Date, ok: boolean): Promise<void> {
  await db.prepare(SCHEMA).bind().run();
  await db.prepare("INSERT OR REPLACE INTO uptime_probe (day, slot, ok) VALUES (?1, ?2, ?3)").bind(isoDay(at), slotOf(at), ok ? 1 : 0).run();
  // Una volta al giorno (prima fascia) si eliminano le righe scadute.
  if (slotOf(at) === 0) await db.prepare("DELETE FROM uptime_probe WHERE day < ?1").bind(isoDay(shiftDays(at, -RETENTION_DAYS))).run();
}

export function levelOf(ok: number, total: number): UptimeLevel {
  if (!total) return "none";
  const ratio = ok / total;
  return ratio >= 0.995 ? "ok" : ratio >= 0.95 ? "warn" : "down";
}

/** Timeline di `days` giorni che termina oggi (UTC), dai totali giornalieri. */
export function buildTimeline(rows: Array<{ day: string; ok: number; total: number }>, now: Date, days = UPTIME_DAYS): UptimeTimeline {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const timeline: UptimeDay[] = [];
  let ok = 0, total = 0, measuredDays = 0;
  for (let index = days - 1; index >= 0; index--) {
    const day = isoDay(shiftDays(now, -index));
    const row = byDay.get(day);
    const dayOk = Math.max(0, Number(row?.ok) || 0), dayTotal = Math.max(0, Number(row?.total) || 0);
    if (dayTotal) { measuredDays++; ok += dayOk; total += dayTotal; }
    timeline.push({ day, ok: dayOk, total: dayTotal, level: levelOf(dayOk, dayTotal) });
  }
  return { days: timeline, measuredDays, ratio: total ? ok / total : null };
}

export async function readTimeline(db: UptimeDatabase, now: Date): Promise<UptimeTimeline | null> {
  try {
    const from = isoDay(shiftDays(now, -(UPTIME_DAYS - 1)));
    const { results } = await db.prepare("SELECT day, SUM(ok) AS ok, COUNT(*) AS total FROM uptime_probe WHERE day >= ?1 GROUP BY day").bind(from).all<{ day: string; ok: number; total: number }>();
    return buildTimeline(results, now);
  } catch {
    return null; // tabella non ancora creata o database non raggiungibile: la pagina mostra la raccolta in corso
  }
}

/** Percentuale leggibile, senza arrotondare per eccesso a 100%. */
export function formatRatio(ratio: number): string {
  const floored = Math.floor(ratio * 10_000) / 100;
  return `${floored.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}
