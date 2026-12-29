import Home from "./page";
import Desktop, { metadata as desktop } from "./desktop/page";
import Downloads, { metadata as downloads } from "./downloads/page";
import Security, { metadata as security } from "./security/page";
import Status, { metadata as status } from "./status/page";
import Privacy, { metadata as privacy } from "./privacy/page";
import Terms, { metadata as terms } from "./terms/page";
import Measurements, { metadata as measurements } from "./misure/page";
import Updates, { metadata as updates } from "./novita/page";
import Maintenance, { metadata as maintenance } from "./maintenance/page";
import type { SiteView } from "./lib/site-metadata";

const pages: Readonly<Record<string, SiteView>> = {
  "/": { Page: Home, metadata: {} },
  "/desktop": { Page: Desktop, metadata: desktop },
  "/downloads": { Page: Downloads, metadata: downloads },
  "/security": { Page: Security, metadata: security },
  "/privacy": { Page: Privacy, metadata: privacy },
  "/terms": { Page: Terms, metadata: terms },
  "/novita": { Page: Updates, metadata: updates },
  "/maintenance": { Page: Maintenance, metadata: maintenance },
  "/status": { Page: Status, metadata: status },
  "/misure": { Page: Measurements, metadata: measurements },
};

/** Sul server tutte le pagine sono già pronte. */
export const viewOf = (pathname: string) => Object.hasOwn(pages, pathname) ? pages[pathname] : undefined;
