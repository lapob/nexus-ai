/**
 * @module web/AccessScreen
 * @description L'ingresso pubblico è chiuso: lo decide il proprietario. Appena riapre si entra, senza ricaricare la pagina. Caricata solo quando serve.
 */
import { useEffect } from 'react';
import { m } from 'framer-motion';
import { SHEET } from './motion';

const RETRY_MS = 20_000;

export function AccessScreen({ admitted, onEntered }: { admitted: () => Promise<boolean | null>; onEntered: () => void }) {
  useEffect(() => {
    let live = true;
    const knock = () => { if (!document.hidden) void admitted().then((allowed) => { if (live && allowed) onEntered(); }); };
    const timer = window.setInterval(knock, RETRY_MS);
    document.addEventListener('visibilitychange', knock);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', knock); };
  }, [admitted, onEntered]);
  return (
    <div className="overlay" role="presentation">
      <m.section className="sheet glass access-sheet" role="dialog" aria-modal="true" aria-labelledby="access-title"
        initial={SHEET.initial} animate={SHEET.animate} transition={SHEET.transition}>
        <header><h2 id="access-title">Ora questa AI è privata</h2></header>
        <p className="muted access-own">NexusNXS è open source:&nbsp;<a href="https://github.com/lapob/nexus-ai" target="_blank" rel="noreferrer">puoi averne una tua</a>.</p>
      </m.section>
    </div>
  );
}