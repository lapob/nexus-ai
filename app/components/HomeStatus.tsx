"use client";

import { useEffect, useState } from "react";
import { liveStatus } from "../lib/live-status";

const LABEL = { checking: "Verifico NexusNXS AI…", online: "NexusNXS AI è online", paused: "NexusNXS AI è in pausa", offline: "NexusNXS AI non risponde" } as const;

/** Stato del servizio dal vivo nella home: si aggiorna ogni minuto finché la pagina è visibile e porta alla pagina Stato. */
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
  return <a className="home-status" href="/status" data-state={state}><i aria-hidden="true" /><span aria-live="polite">{LABEL[state]}</span></a>;
}
