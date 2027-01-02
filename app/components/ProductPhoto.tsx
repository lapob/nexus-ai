import photos from "../data/product-photos.json";
import Image from "./SiteImage";
import { ProductImageZoom } from "./ProductImageZoom";
import { language } from "../../i18n/locale";

/** Foto vere dell'app per PC, rifatte a ogni versione con `npm run photos`: mai ritocchi né ricostruzioni. */
const VIEWS = {
  home: "Schermata principale di NexusNXS per PC, con il Core e il campo per scrivere",
  conversation: "Conversazione in NexusNXS per PC: un itinerario di tre giorni con tabella e consigli",
  code: "Codice in NexusNXS per PC: una funzione spiegata e pronta da copiare",
  search: "Ricerca di NexusNXS per PC tra chat e sessioni di codice",
} as const;
export type ProductView = keyof typeof VIEWS;
export const photographedVersion = photos.version;

export function ProductPhoto({ view }: { view: ProductView }) {
  const src = `/products/desktop-${view}${language() === "it" ? "" : "-en"}.webp`;
  return <div className="product-photo">
    <ProductImageZoom src={src} label={VIEWS[view]}>
      <Image src={src} alt={VIEWS[view]} width={photos.width} height={photos.height} draggable={false} />
    </ProductImageZoom>
  </div>;
}
