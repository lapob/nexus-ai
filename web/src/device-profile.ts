/**
 * @module web/device-profile
 * @description Profilo prestazioni del dispositivo. Con «Prestazioni: Auto» (Impostazioni → Aspetto) un dispositivo
 * debole (≤ 4 core o ≤ 4 GB dichiarati), il risparmio dati o la batteria sotto il 20% senza carica passano al profilo
 * leggero: `<html data-perf="lite">` toglie i vetri sfocati e le animazioni decorative continue, il nucleo scende a
 * 30 fps con densità contenuta. «Massime» lo esclude sempre, «Risparmio» lo forza. Caricato a browser libero.
 * Nessun dato lascia il dispositivo.
 */
type BatteryLike = EventTarget & { charging: boolean; level: number };
type Hints = { cores?: number; memory?: number; saveData?: boolean; battery?: { charging: boolean; level: number } | null };

/** Decisione pura (testabile): profilo leggero sì/no e il motivo. */
export function pickPerformance(choice: string | undefined, hints: Hints): { lite: boolean; reason: string } {
  if (choice === 'max') return { lite: false, reason: 'scelta' };
  if (choice === 'saver') return { lite: true, reason: 'scelta' };
  if ((hints.cores ?? 8) <= 4) return { lite: true, reason: 'processore' };
  if ((hints.memory ?? 8) <= 4) return { lite: true, reason: 'memoria' };
  if (hints.saveData) return { lite: true, reason: 'risparmio-dati' };
  if (hints.battery && !hints.battery.charging && hints.battery.level <= 0.2) return { lite: true, reason: 'batteria' };
  return { lite: false, reason: 'auto' };
}

export function startDeviceProfile(root: HTMLElement = document.documentElement) {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: EventTarget & { saveData?: boolean }; getBattery?: () => Promise<BatteryLike> };
  let battery: BatteryLike | null = null;
  const evaluate = () => {
    const { lite, reason } = pickPerformance(root.dataset.power, { cores: nav.hardwareConcurrency, memory: nav.deviceMemory, saveData: nav.connection?.saveData, battery });
    root.dataset.perfReason = reason;
    const value = lite ? 'lite' : 'full';
    if (root.dataset.perf === value) return;
    root.dataset.perf = value;
    window.dispatchEvent(new CustomEvent('nxs-perf', { detail: value }));
  };
  evaluate();
  new MutationObserver(evaluate).observe(root, { attributes: true, attributeFilter: ['data-power'] });
  nav.connection?.addEventListener?.('change', evaluate);
  void nav.getBattery?.().then((value) => {
    battery = value;
    value.addEventListener('chargingchange', evaluate);
    value.addEventListener('levelchange', evaluate);
    evaluate();
  }).catch(() => null);
}
