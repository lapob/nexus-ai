# Mappa del codice NEXUSNXS

Questa pagina è il punto di ingresso per leggere il progetto senza dover
scorrere ogni file. In VS Code, Cursor e IDE compatibili cerca `#region` per
saltare direttamente alle sezioni principali.

## Percorso di avvio

```text
src/main.js
  -> application/bootstrap.js
     -> infrastructure/electron/app-lifecycle.js
        -> infrastructure/electron/renderer-protocol.js
        -> infrastructure/electron/create-main-window.js
     -> application/register-ipc.js
        -> ai/ai-runtime.js
        -> agents/action-runtime.js
```

## Interfaccia unica (web e desktop)

```text
web/src/main.tsx            Mount React, font Geist e Geist Mono
web/src/App.tsx             Shell: conversazioni, composer, voce live, palette, preferenze
web/src/Core.tsx            Entità cosmica: particelle WebGPU (WGSL) con fallback Canvas
web/src/voice.ts            Registrazione, barge-in, filtro rumore, riproduzione progressiva
web/src/Markdown.tsx        Markdown sicuro: codice, tabelle, callout, formule, checklist
web/src/platform.ts         Web (API guest) o desktop (ponte IPC del preload)
web/src/Settings.tsx        Impostazioni a sezioni (sul desktop anche le sezioni di ControlCenter)
web/src/ControlCenter.tsx   Sezioni desktop: modelli, profilo, voce, telefono, memoria, cartella, sistema, backup
web/src/ComposerContext.tsx Riga sotto il messaggio: progetto, Locale/Cloud in Codice, modalità
web/src/Companion.tsx       Nexo: compagno animato dello spazio Codice, mai sopra la casella né sulle decisioni
web/src/DiffReview.tsx      Desktop: scheda di revisione delle azioni dell'agente (diff a righe, comando, consenso, blocchi includibili)
web/src/highlight.ts        Colori della sintassi nel diff (js, json, css, py, ps, sh), riga per riga, senza dipendenze
web/src/RowMenu.tsx         Menu «…» delle conversazioni (fissa, rinomina, elimina)
web/src/AgentExtras.tsx     Su richiesta: piano di lavoro dell'agente e avviso di memoria
web/src/PairingScreen.tsx   Su richiesta: associazione del telefono al server
web/src/Sidebar.tsx         Selettore Chat/Codice e pannello in fondo con gesto progressivo (FLIP)
web/src/icon-gestures.ts     Il gesto di ogni icona, come dati (azione → movimento); fotogrammi
web/src/icon-motion.ts       Su richiesta: motore unico delle icone vive, un gesto non si interrompe mai
web/src/VoiceWave.tsx        Onda della voce, posa di riposo; forma in voice-shape.ts, movimento in live-motion.ts
web/src/Board.tsx           Su richiesta: lavagna infinita (gesti fuori da React, tastiera, tocco); stile in board.css
web/src/board-model.ts      Lavagna, parte pura: archivio, geometria, collegamenti, documento per l'AI
web/src/gestures.ts         Gesti touch: cronologia, pannello documenti, mai «Indietro» del browser per errore
web/src/desktopPresence.ts  Desktop: parola di attivazione, Presence, avvisi proattivi
vite.config.ts              Build desktop → renderer-dist (nexus://app)
web/vite.config.ts          Build pubblica → web-dist, incorporata dal gateway e dall'edge
```
## Processo privilegiato

| File | Responsabilità |
|---|---|
| `application/ipc-contracts.js` | nomi dei canali e validazione payload |
| `application/register-ipc.js` | handler IPC e confine renderer/main |
| `application/reasoning.js` | modalità Quick/Deep e fusione delle fonti |
| `agents/action-runtime.js` | piano, consenso monouso, applicazione parziale (`narrow`), esecuzione e audit |
| `agents/agent-loop.js` | ciclo multi-step con function calling nativo, consenso, budget e annullamento |
| `agents/typed-tools.js` | strumenti con schema JSON validato, sopra il ToolBus |
| `research/page-reader.js` | apre le pagine trovate sul web e ne prende i brani utili |
| `agents/core-tools.js` | strumenti base: ora, calcolo esatto, giorni tra date, ricerca web |
| `agents/action-tools.js` | azioni PC e integrazioni MCP/n8n come strumenti `pc-*`/`mcp-*`, solo via ActionRuntime; lettura obbligatoria prima di sovrascrivere; mediatore del consenso nella chat |
| `agents/approval-relay.js` | ponte locale finestra ↔ server: richieste di consenso aperte verso Control e rifiuto dal telefono (mai approvazione) |
| `agents/syntax-check.js` | verifica automatica dopo le scritture: sintassi JSON/JS/TS in un worker che compila senza eseguire, script npm di test più vicino |
| `agents/text-diff.js` | diff a righe con blocchi, contesto e numeri di riga; `mergeHunks` ricostruisce il file coi soli blocchi accettati |
| `remote/public-web-app.js` | web app pubblica unica: incorpora `web-dist` in un documento firmato con nonce (gateway ed edge), serve `/assets/*`, `/next` → `/` |
| `web/` | nuova web app pubblica React/TypeScript: streaming, nucleo WebGPU, palette ⌘K, Markdown sicuro |
| `agents/tool-output-guard.js` | rimuove dagli output degli strumenti le frasi che istruiscono l'assistente |
| `application/memory-consolidation.js` | memoria automatica opt-in: riassunti episodici e fatti dichiarati, filtri sensibili/injection, vettori |
| `application/agent-chat.js` | modalità agente opt-in nella chat desktop: idoneità, strumenti del turno, fonti, consenso nativo |
| `core/security.js` | endpoint locali e percorsi autorizzati |
| `infrastructure/storage/portable-paths.js` | disposizione dei dati locali |
| `infrastructure/electron/quick-bar.js` | barra rapida da qualsiasi programma e azioni sul testo selezionato (Alt+Maiusc+Spazio) |
| `infrastructure/windows/selected-text.js` | legge la selezione con UI Automation, solo su richiesta; mai tasti simulati, appunti o campi password |
| `infrastructure/windows/flight-recorder.js` | scatola nera: ultimi valori prima di un arresto improvviso e causa registrata da Windows |
| `ai/model-exam.js` | esame dei modelli installati, corretto da regole fisse e pesato sull'uso (da 20 richieste in su) |
| `infrastructure/electron/window-state.js` | stato e posizione sicura della finestra |
| `infrastructure/windows/desktop-application-catalog.js` | catalogo statico, stato metadata-only e avvio sicuro delle app Windows |
| `voice/local-transcriber.js` | riconoscimento vocale: il migliore presente, poi le riserve, in un processo a parte (`listening-worker.js`), file verificati, chiusura dopo 20 minuti di silenzio |
| `ai/meaning-models.js` | modelli del significato, ognuno con le sue soglie |
| `voice/heard-names.js` | rimette a posto i nomi dei programmi trascritti a orecchio |
| `voice/native-speech.js` | adapter del backend vocale Windows/Whisper, di riserva |
| `infrastructure/storage/talk-archive.js` | archivio senza scadenza dei discorsi con l’assistente: parole, vettori e date; i giorni nominati li capisce `application/talk-when.js` |
| `remote/assistant-desk.js` | L’assistente: accesso firmato, ascolto, ordini, risposte e voce; giornate in `assistant-days.js`, ordini in `assistant-orders.js`, sveglie e orari in `assistant-clock.js`, siti in `desktop-pages.js` |
| `application/session-memory.js` | programmi aperti nell'ultima seduta, per «Dove eravamo?» |
| `application/companion.js` | come parla l’assistente e quali ricordi porta con sé; ordini detti a modo proprio in `spoken-orders.js` |
| `voice/qwen-speech.js` | voce principale Qwen3-TTS: scheda video solo mentre si parla, altrimenti processore |
| `voice/spoken-italian.js` | numeri, orari, date e prezzi letti a parole |
| `voice/speech-receiver.js` | riceve la voce mentre nasce: attacco e chiusura puliti, interruzione |
| `voice/zonos-speech.js` | ZONOS3-Mini: le altre lingue e la riserva, sul processore |
| `voice/neural-speech.js` | worker Kokoro, timeout e cancellazione last-one-wins |
| `remote/windows-system-info.js` | inventario del PC per Control: stato ogni minuto, scheda tecnica ogni 30 minuti, in secondo piano |
| `docs/VOICE_RUNTIME.md` | flusso, interruzione e criteri della risposta parlata |

## AI

| File | Responsabilità |
|---|---|
| `ai/ai-provider.js` | contratto astratto dei provider |
| `ai/ai-provider-registry.js` | registrazione dei provider |
| `ai/ai-runtime.js` | provider attivo, richieste e cancellazione |
| `ai/providers/ollama-provider.js` | adapter Ollama locale/LAN, catalogo, chat, embedding e primitive interne per la pipeline release |

## Test utili durante le modifiche

```powershell
npm run check:sections  # convenzione commenti e regioni
npm run check           # sintassi
npm test                # test unitari
npm run smoke           # Electron, preload, CSP e IPC reali
npm run verify          # check, test, smoke, doctor e audit runtime
npm run verify:full     # verifica completa più QA visivo e audit toolchain
npm run release         # verifica, installer Windows e controllo del pacchetto
```

## Ricerca rapida

- `@module`: intestazione e responsabilità di ogni file sorgente.
- `#region`: inizio di una sezione comprimibile nell'IDE.
- `NEXUSNXS-EGG`: easter egg intenzionale e innocuo.
- `SECURITY:`: decisione che non deve essere indebolita.
- `CONSENT:`: operazione soggetta a consenso umano.

Il controllo `npm run check:sections` copre JavaScript, TypeScript, TSX, CSS,
HTML, PowerShell, Python, gli script di progetto e `vite.config.ts`.
