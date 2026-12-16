/**
 * @module web/Icon
 * @description Icone Lucide (ISC) su griglia 24, compilate in anticipo in un tracciato per icona (icon-paths.ts,
 * generato da scripts/generate-icon-paths.mjs): nel bundle non entra alcun runtime.
 * Nitidezza: il tratto ha uno spessore fisso in pixel di schermo (non-scaling-stroke), deciso e uguale a ogni
 * dimensione: 2 px da 16 px in su, 1,75 px sotto. Le dimensioni dispari passano al pari successivo, così l'icona
 * si centra su pixel interi invece di cadere a metà pixel e sfocarsi.
 * Le icone sono decorative: il nome accessibile resta sul pulsante.
 */
import { ICON_PATHS } from './icon-paths';

export type IconName = keyof typeof ICON_PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const px = size % 2 ? size + 1 : size;
  return (
    <svg className="icon" viewBox="0 0 24 24" width={px} height={px} fill="none" stroke="currentColor" strokeWidth={px >= 16 ? 2 : 1.75} strokeLinecap="round" strokeLinejoin="round"
      shapeRendering="geometricPrecision" aria-hidden="true" focusable="false">
      <path d={ICON_PATHS[name]} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
