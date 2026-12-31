/**
 * @module web/device-profile
 * @description Profilo prestazioni del dispositivo. Con «Prestazioni: Auto» (Impostazioni → Aspetto) un dispositivo
 * debole (≤ 4 core o ≤ 4 GB dichiarati, o senza scheda grafica), il risparmio dati o la batteria sotto il 20% senza carica passano al profilo
 * leggero: `<html data-perf="lite">` toglie i vetri sfocati e le animazioni decorative continue, il nucleo scende di
 * densità (e a 30 fps solo per risparmiare batteria o dati). In Auto conta anche la fluidità misurata, ricordata per una settimana:
 * se il dispositivo non tiene il passo del suo schermo, prima i fotogrammi e poi gli effetti. «Massime» lo esclude sempre, «Risparmio» lo forza. Caricato a browser libero.
 * Nessun dato lascia il dispositivo.
 */
type BatteryLike = EventTarget & { charging: boolean; level: number };
type Hints = { cores?: number; memory?: number; saveData?: boolean; battery?: { charging: boolean; level: number } | null; struggling?: boolean; software?: boolean };

/** Decisione pura (testabile): profilo leggero sì/no e il motivo. */
export function pickPerformance(choice: string | undefined, hints: Hints): { lite: boolean; reason: string } {
  if (choice === 'max') return { lite: false, reason: 'scelta' };
  if (choice === 'saver') return { lite: true, reason: 'scelta' };
  if (hints.software) return { lite: true, reason: 'grafica' };
  if ((hints.cores ?? 8) <= 4) return { lite: true, reason: 'processore' };
  if ((hints.memory ?? 8) <= 4) return { lite: true, reason: 'memoria' };
  if (hints.saveData) return { lite: true, reason: 'risparmio-dati' };
  if (hints.battery && !hints.battery.charging && hints.battery.level <= 0.2) return { lite: true, reason: 'batteria' };
  if (hints.struggling) return { lite: true, reason: 'fluidità' };
  return { lite: false, reason: 'auto' };
}

/**
 * Una finestra è lenta se perde più di un quinto del ritmo dello schermo: sotto 50 al secondo a 60 Hz, sotto 83 a 120 Hz.
 * Le pause lunghe (scheda nascosta, caricamenti) non contano.
 */
export function isSlowWindow(intervals: readonly number[]) {
  const valid = intervals.filter((value) => value < 250).sort((a, b) => a - b);
  if (valid.length < 45) return false;
  const beat = Math.min(17, valid[Math.floor(valid.length / 10)]);
  return valid.reduce((sum, value) => sum + value, 0) / valid.length > Math.max(beat * 1.2, 12);
}

/** Misura a finestre di 60 fotogrammi: due lente di fila → `onSlow`; dopo quattro buone riposa otto secondi e riguarda. */
function watchFluidity(onSlow: () => void) {
  let last = 0; let slow = 0; let good = 0; let intervals: number[] = [];
  const tick = (now: number) => {
    if (last) intervals.push(now - last);
    last = now;
    if (intervals.length >= 60) {
      if (isSlowWindow(intervals)) { slow += 1; good = 0; } else { good += 1; slow = 0; }
      intervals = [];
      if (slow >= 2) { onSlow(); return; }
      if (good >= 4) { good = 0; last = 0; window.setTimeout(() => requestAnimationFrame(tick), 8_000); return; }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Vero se le pagine le disegna il processore: scheda grafica assente, bloccata o spenta. */
function softwareGraphics() {
  try {
    const context = document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true });
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return !context;
  } catch { return false; }
}

/** Un dispositivo che non teneva il passo parte già leggero; dopo una settimana ci si riprova. */
const SLOW_KEY = 'nxs.perf.slow';
const SLOW_MS = 7 * 24 * 3_600_000;
const wasSlow = () => { try { return Date.now() - Number(localStorage.getItem(SLOW_KEY) || 0) < SLOW_MS; } catch { return false; } };

export function startDeviceProfile(root: HTMLElement = document.documentElement) {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: EventTarget & { saveData?: boolean }; getBattery?: () => Promise<BatteryLike> };
  let battery: BatteryLike | null = null;
  let struggling = wasSlow();
  const software = softwareGraphics();
  const evaluate = () => {
    const { lite, reason } = pickPerformance(root.dataset.power, { cores: nav.hardwareConcurrency, memory: nav.deviceMemory, saveData: nav.connection?.saveData, battery, struggling, software });
    root.dataset.perfReason = reason;
    const value = lite ? 'lite' : 'full';
    if (root.dataset.perf === value) return;
    root.dataset.perf = value;
    window.dispatchEvent(new CustomEvent('nxs-perf', { detail: value }));
  };
  evaluate();
  // Dopo l'avvio, quando i caricamenti non falsano la misura.
  if (!struggling && !software) window.setTimeout(() => watchFluidity(() => { struggling = true; try { localStorage.setItem(SLOW_KEY, String(Date.now())); } catch { /* vale per questa visita */ } evaluate(); }), 3_000);
  new MutationObserver(evaluate).observe(root, { attributes: true, attributeFilter: ['data-power'] });
  nav.connection?.addEventListener?.('change', evaluate);
  void nav.getBattery?.().then((value) => {
    battery = value;
    value.addEventListener('chargingchange', evaluate);
    value.addEventListener('levelchange', evaluate);
    evaluate();
  }).catch(() => null);
}
