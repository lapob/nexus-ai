/**
 * @module web/Icon
 * @description Icone Lucide (ISC) su griglia 24, compilate in anticipo in un tracciato per icona (icon-paths.ts,
 * generato da scripts/generate-icon-paths.mjs): nel bundle non entra alcun runtime.
 * Nitidezza: il tratto è uguale a ogni dimensione, 2 px da 16 px in su e 1,75 px sotto, convertito in unità della
 * griglia. Niente non-scaling-stroke: il browser lo ricalcola a ogni fotogramma e l'icona in movimento sfarfalla. Le dimensioni dispari passano al pari successivo, così l'icona
 * si centra su pixel interi invece di cadere a metà pixel e sfocarsi.
 * Ogni tratto è un elemento a sé, così il CSS può muovere le parti (parentesi che si aprono, matita che scrive).
 * Le icone sono decorative: il nome accessibile resta sul pulsante.
 */
import { ICON_PATHS } from './icon-paths';

export type IconName = keyof typeof ICON_PATHS;

const parts = new Map<IconName, string[]>();
function partsOf(name: IconName) {
  let list = parts.get(name);
  if (!list) { list = ICON_PATHS[name].split(/(?=M)/); parts.set(name, list); }
  return list;
}

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const px = size % 2 ? size + 1 : size;
  return (
    <svg className="icon" data-icon={name} viewBox="0 0 24 24" width={px} height={px} fill="none" stroke="currentColor" strokeWidth={(px >= 16 ? 48 : 42) / px} strokeLinecap="round" strokeLinejoin="round"
      shapeRendering="geometricPrecision" aria-hidden="true" focusable="false">
      {partsOf(name).map((d, index) => <path key={index} d={d} />)}
    </svg>
  );
}
