/**
 * @module web/AccessScreen
 * @description L'ingresso pubblico è chiuso: lo decide il proprietario. Compare e sparisce da sola, senza ricaricare la pagina. Caricata solo quando serve.
 */
import { m } from 'framer-motion';
import { SHEET, VEIL } from './motion';

export function AccessScreen() {
  return (
    <m.div className="overlay" role="presentation" initial={VEIL.initial} animate={VEIL.animate} exit={VEIL.exit}>
      <m.section className="sheet glass access-sheet" role="dialog" aria-modal="true" aria-labelledby="access-title"
        initial={SHEET.initial} animate={SHEET.animate} exit={SHEET.exit} transition={SHEET.transition}>
        <header><h2 id="access-title">Ora questa AI è privata</h2></header>
        <p className="muted access-own">NexusNXS è open source:&nbsp;<a href="https://github.com/lapob/nexus-ai" target="_blank" rel="noreferrer">puoi averne una tua</a>.</p>
      </m.section>
    </m.div>
  );
}