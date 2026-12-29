import type { SiteView } from "./lib/site-metadata";

/** Nel browser ogni pagina porta solo il proprio codice; il server la annuncia già nell'intestazione. */
const loaders: Readonly<Record<string, () => Promise<{ default: SiteView["Page"]; metadata?: SiteView["metadata"] }>>> = {
  "/": () => import("./page"),
  "/desktop": () => import("./desktop/page"),
  "/downloads": () => import("./downloads/page"),
  "/security": () => import("./security/page"),
  "/privacy": () => import("./privacy/page"),
  "/terms": () => import("./terms/page"),
  "/novita": () => import("./novita/page"),
  "/maintenance": () => import("./maintenance/page"),
  "/status": () => import("./status/page"),
  "/misure": () => import("./misure/page"),
};

export async function loadView(pathname: string): Promise<SiteView | undefined> {
  if (!Object.hasOwn(loaders, pathname)) return undefined;
  const page = await loaders[pathname]();
  return { Page: page.default, metadata: page.metadata ?? {} };
}
