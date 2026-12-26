import { NexusPresence } from "./components/NexusOperationalState";

/** Attesa senza parole: parla il segno, i lettori di schermo leggono la sua descrizione. */
export default function Loading() {
  return (
    <main className="nexus-operational-page" id="main-content" role="status" aria-busy="true">
      <NexusPresence state="loading" />
    </main>
  );
}
