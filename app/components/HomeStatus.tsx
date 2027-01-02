"use client";

import { useEffect, useState } from "react";
import { liveStatus } from "../lib/live-status";
import { t } from "../../i18n/locale";

const LABEL = { checking: "NexusNXS AI", online: "NexusNXS AI è online", offline: "NexusNXS AI non disponibile" } as const;

/** Stato del servizio dal vivo nella home: lo dice la luce, le parole restano ai lettori di schermo. Si aggiorna ogni minuto finché la pagina è visibile e porta alla pagina Stato. */
export function HomeStatus() {
  const [state, setState] = useState<keyof typeof LABEL>("checking");
  useEffect(() => {
    let active = true;
    const check = () => { if (!document.hidden) void liveStatus().then((value) => { if (active) setState(value); }); };
    check();
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, []);
  return <a className="home-status" href="/status" data-state={state} aria-label={t("Stato: {0}", t(LABEL[state]))}><i aria-hidden="true" />Stato</a>;
}
