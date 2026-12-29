import { hydrateRoot } from "react-dom/client";
import { loadView } from "./page-loaders";
import { SiteDocument } from "./site-document";
import type { SiteDocumentData } from "./lib/site-metadata";

const bootstrap = document.getElementById("nexus-site-state");
if (bootstrap?.textContent) {
  const data: SiteDocumentData = JSON.parse(bootstrap.textContent);
  // Se il pezzo della pagina non arriva, resta quella già disegnata dal server: si legge e i collegamenti funzionano.
  const view = await loadView(data.pathname).catch(() => loadView(data.pathname));
  hydrateRoot(document, <SiteDocument data={data} view={view} />);
}
