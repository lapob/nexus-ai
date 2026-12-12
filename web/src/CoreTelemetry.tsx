/**
 * @module web/CoreTelemetry
 * @description Telemetria olografica attorno al nucleo (home, schermi larghi): quattro richiami con linea guida
 * che si traccia dall'anello e un valore vero (stato, latenza misurata, modalità, ora locale). Solo CSS sul
 * compositor (scale/opacity), un aggiornamento al minuto per l'ora: il nucleo non perde fotogrammi.
 * Decorativo per i lettori di schermo: gli stessi dati sono già annunciati dall'intestazione e dal compositore.
 */
import { memo, useEffect, useState } from 'react';
import type { ChatMode } from './api';

type Status = 'ready' | 'preparing' | 'offline' | 'unknown';

const STATUS_LABEL: Record<Status, string> = { ready: 'Online', preparing: 'Avvio', offline: 'Offline', unknown: 'Collego…' };

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = 0;
    const schedule = () => { timer = window.setTimeout(() => { setNow(new Date()); schedule(); }, 60_000 - (Date.now() % 60_000) + 50); };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);
  return now;
}

/** Latenza leggibile: arrotondata ai 5 ms sotto i 100 ms, poi ai 10 ms, oltre il secondo in secondi. */
export function latencyLabel(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  return `${Math.max(1, Math.round(ms / (ms < 100 ? 5 : 10)) * (ms < 100 ? 5 : 10))} ms`;
}

export const CoreTelemetry = memo(function CoreTelemetry({ status, latency, mode }: { status: Status; latency: number | null; mode: ChatMode }) {
  const now = useClock();
  const time = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const items = [
    { side: 'left', slot: 1, label: 'Stato', value: STATUS_LABEL[status], tone: status },
    { side: 'left', slot: 2, label: 'Latenza', value: latencyLabel(status === 'ready' ? latency : null) },
    { side: 'right', slot: 1, label: 'Modalità', value: mode === 'deep' ? 'Approfondita' : 'Rapida' },
    { side: 'right', slot: 2, label: 'Ora locale', value: time }
  ] as const;
  return (
    <div className="core-telemetry" aria-hidden="true">
      {items.map((item, index) => (
        <div key={item.label} className="telemetry" data-side={item.side} data-slot={item.slot} data-tone={'tone' in item ? item.tone : undefined}
          style={{ '--i': index } as React.CSSProperties}>
          <span className="telemetry-line" />
          <span className="telemetry-text">
            <span className="telemetry-label">{item.label}</span>
            <span className="telemetry-value" key={item.value}>{item.value}</span>
          </span>
        </div>
      ))}
    </div>
  );
});
