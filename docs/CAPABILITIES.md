# Capacità di NexusNXS AI

Mappa onesta di cosa sa fare oggi l'AI sul server (RX 9070 XT 16 GB, 32 GB RAM), con quali componenti, entro
quali limiti e cosa manca rispetto all'obiettivo: un assistente locale e open source che faccia tutto ciò che
fanno le AI commerciali a pagamento. Aggiornare questa pagina a ogni capacità aggiunta o tolta.

## Regola di memoria video

La GPU ha 16 GB: **un solo modello grande alla volta**. Il modello di chat (Gemma 4 26B A4B QAT, 14,5 GB a 32K
di contesto) e la generazione di immagini (Z-Image-Turbo in ComfyUI) non stanno insieme in VRAM: il server
alterna, e il primo uso dopo uno scambio costa il caricamento. Qualsiasi nuova capacità deve rispettare questo
budget o girare in CPU.

## Cosa fa oggi

| Area | Cosa | Componenti | Limiti |
| --- | --- | --- | --- |
| Conversazione | Chat in italiano, Rapido e Approfondito (più ragionamento e testo) | Gemma 4 26B A4B QAT via Ollama gestito; 87–99 token/s misurati il 20/12/2026 | Un utente alla volta usa la GPU al massimo; contesto 32K |
| Ricerca | Ricerca web con fonti citate, conoscenza privata in Markdown (retrieval ibrido) | `web-search`, `search-knowledge`, `knowledge/rag.js` | Le fonti web pubbliche dipendono dalla rete; niente navigazione interattiva |
| Memoria | Preferenze e fatti personali modificabili, con provenienza e scadenza | `personal-memory.sqlite3` | Solo proprietario; gli ospiti non hanno memoria |
| Visione | Legge immagini allegate (schermate, foto, documenti) | qwen3-vl 8B / 4B | Cambia modello in VRAM: la prima risposta è più lenta |
| Immagini | Genera e modifica immagini (anche con maschera e variazioni di stile) | ComfyUI + Z-Image-Turbo (8 passi, encoder Qwen3-4B, VAE Flux) | Non contemporanea alla chat in VRAM |
| Voce | Risponde a voce, interrompibile; trascrizione locale | Kokoro (predefinita), Qwen3-TTS GGUF 0.6B (pacchetto opzionale), Whisper | Control non registra audio per contratto |
| Azioni sul PC | Apre app e file, legge e scrive file, crea progetti multi-file, esegue script e `npm run` | `agents/action-tools.js`: `open_application`, `open_path`, `read_file`, `write_file(s)`, `run_script`, `run_command`, cestino | Solo nella cartella di lavoro (vault), con consenso, checkpoint e ripristino; niente shell libera |
| Integrazioni | Server MCP locali e flussi n8n configurati dal proprietario | `plugins/local-integrations.js`, `run_integration` | Solo integrazioni dichiarate e validate |
| Controllo remoto | Control (Android): accensione, pausa, servizi, risorse, modelli, backup, notifiche | `remote-session-gateway.js`, app Control | Azioni sensibili con prova del dispositivo e sblocco del telefono |
| Cura del server | Spazio modelli, pulizia dei modelli di prova, download dei modelli, storico accensioni, backup cifrato settimanale | `model-library`, `model-housekeeping`, `model-downloads`, `ai-start-history`, `weekly-backup` | Download solo dal catalogo, su runtime dedicato 11435 |

## Cosa manca rispetto all'obiettivo

In ordine di valore per il proprietario. Ogni voce è un progetto a sé, con test, consenso e documentazione.

1. **Usare il browser**: aprire siti, leggere, compilare moduli e navigare per conto dell'utente. Servono un
   browser isolato (profilo dedicato, nessuna credenziale salvata), il consenso per ogni invio o acquisto e il
   blocco di pagamenti e password, come nelle regole di sicurezza agentica (`AGENTIC_SECURITY.md`).
2. **Costruire siti, app e giochi con anteprima dal vivo**: un'area di lavoro per progetto con server di
   anteprima, test automatici e screenshot che l'AI legge con il modello visivo per correggersi da sola.
   Le basi ci sono già (`write_files`, `run_command`, checkpoint).
3. **Controllare il desktop**: schermate e clic su app native, con elenco di app consentite e livelli di
   permesso (lettura, clic, completo). Rischio più alto: va dopo il browser.
4. **Immagini al massimo**: valutare modelli più grandi in quantizzazione (es. FP8/GGUF) contro Z-Image-Turbo
   su qualità e tempo, sempre dentro 16 GB e con alternanza alla chat.
5. **Giochi**: aiuto durante il gioco (guida, lettura dello schermo) solo con la modalità gioco che libera la
   GPU; non deve rubare frame.

## Come si verifica

- `npm run check`, `npm test`, `npm run check:overlap` a ogni modifica.
- `npm run verify:experience` e `ai:evaluate:gate` (qwen3:8b e 14b) a ogni rilascio desktop.
- Le capacità nuove entrano nella tabella solo dopo una prova dal vivo sul server, con la misura scritta in
  `CONTINUITA.md`.
