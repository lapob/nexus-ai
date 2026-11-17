import { formatRatio, type UptimeDay, type UptimeTimeline } from "../lib/uptime-history";

const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
// Formato fisso (niente Intl): identico nel Worker e nel browser, nessuna differenza in idratazione.
const dayLabel = (iso: string) => { const [, month, day] = iso.split("-").map(Number); return `${day} ${MONTHS[month - 1]}`; };
const LEVEL_TEXT = { ok: "operativo", warn: "interruzioni brevi", down: "interruzioni", none: "nessuna misura" } as const;

function describe(day: UptimeDay): string {
  if (!day.total) return `${dayLabel(day.day)}: ${LEVEL_TEXT.none}`;
  return `${dayLabel(day.day)}: ${formatRatio(day.ok / day.total)} · ${LEVEL_TEXT[day.level]}`;
}

/** Timeline a 90 barre: una per giorno, colore per esito; nessuna percentuale prima della prima misura. */
export function UptimeHistory({ timeline }: { timeline: UptimeTimeline | null | undefined }) {
  if (!timeline || timeline.ratio === null) {
    return <div className="uptime-empty"><strong>Raccolta dati in corso</strong><p>Il servizio viene controllato ogni 5 minuti. La timeline a 90 giorni compare qui con la prima misura reale: nessuna percentuale simulata.</p><span>NESSUN INCIDENTE PUBBLICO REGISTRATO</span></div>;
  }
  const { days, measuredDays, ratio } = timeline;
  const first = days[0], last = days[days.length - 1];
  const incidents = days.filter((day) => day.level === "warn" || day.level === "down").length;
  return <div className="uptime-history">
    <div className="uptime-summary">
      <strong>{formatRatio(ratio)}</strong>
      <span>disponibilità {measuredDays < days.length ? `negli ultimi ${measuredDays} ${measuredDays === 1 ? "giorno misurato" : "giorni misurati"}` : "negli ultimi 90 giorni"}</span>
    </div>
    <ol className="uptime-bars" aria-label={`Disponibilità giornaliera dal ${dayLabel(first.day)} al ${dayLabel(last.day)}`}>
      {days.map((day) => <li key={day.day} data-level={day.level} title={describe(day)}><span className="sr-only">{describe(day)}</span></li>)}
    </ol>
    <div className="uptime-axis" aria-hidden="true"><span>90 giorni fa</span><span>Oggi</span></div>
    <p className="uptime-legend">
      <span data-level="ok">Operativo</span><span data-level="warn">Interruzioni brevi</span><span data-level="down">Interruzioni</span><span data-level="none">Nessuna misura</span>
    </p>
    <span className="uptime-foot">{incidents ? `${incidents} ${incidents === 1 ? "GIORNO" : "GIORNI"} CON INTERRUZIONI` : "NESSUNA INTERRUZIONE NEL PERIODO MISURATO"} · CONTROLLO OGNI 5 MINUTI</span>
  </div>;
}
