/**
 * @module web/Icon
 * @description Icone Lucide (ISC): lo standard lineare moderno, su griglia 24 con tratto 1,75 e terminali
 * arrotondati. La geometria è compilata in anticipo in un tracciato per icona (icon-paths.ts, generato da
 * scripts/generate-icon-paths.mjs): il risultato è identico al set e nel bundle non entra alcun runtime.
 * Le icone sono decorative: il nome accessibile resta sul pulsante.
 */
import { ICON_PATHS } from './icon-paths';

export type IconName = keyof typeof ICON_PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
