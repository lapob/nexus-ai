/** Un tocco sui pulsanti dell'intestazione o del menu arrivato prima che la pagina sia attiva: si ricorda e si esegue appena possibile. */
type EarlyTap = { target: HTMLElement | null; stop: () => void };
const early = () => (globalThis as unknown as { nxsEarlyTap?: EarlyTap }).nxsEarlyTap;

/** Va nella testa del documento: deve ascoltare dal primo istante, prima di ogni altro file. */
export const EARLY_TAP_SCRIPT = `(()=>{const t=window.nxsEarlyTap={target:null,stop:()=>document.removeEventListener("click",f,true)};function f(e){t.target=e.target.closest?.("header button,body>button[aria-expanded]")||null}document.addEventListener("click",f,true)})()`;

/** Da qui in poi i pulsanti rispondono da soli. */
export const stopEarlyTap = () => early()?.stop();

export function replayEarlyTap() {
  const tap = early();
  const target = tap?.target;
  if (!tap || !target) return;
  tap.target = null;
  target.click();
}