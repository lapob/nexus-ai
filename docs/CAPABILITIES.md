# Capacità di NexusNXS AI

Mappa onesta di cosa sa fare oggi l'AI sul server (RX 9070 XT 16 GB, 32 GB RAM), con quali componenti, entro
quali limiti e cosa manca rispetto all'obiettivo: un assistente locale e open source che faccia tutto ciò che
fanno le AI commerciali a pagamento. Aggiornare questa pagina a ogni capacità aggiunta o tolta.

## Regola di memoria video

La GPU ha 16 GB: **un solo modello grande alla volta**. Il modello di chat (Gemma 4 26B A4B QAT, 14,5 GB a 32K
di contesto) e la generazione di immagini (FLUX.2 [klein] 4B in ComfyUI) non stanno insieme in VRAM: il server
alterna, e il primo uso dopo uno scambio costa il caricamento. Qualsiasi nuova capacità deve rispettare questo
budget o girare in CPU.

## Cosa fa oggi

| Area | Cosa | Componenti | Limiti |
| --- | --- | --- | --- |
| Conversazione | Chat in italiano, due modelli (Sirio 3.0 e Zenit 3.0) e cinque livelli di ragionamento | Gemma 4 26B A4B QAT via Ollama gestito, Qwen4 35B A3B per il livello più profondo; 87–99 token/s misurati il 20/12/2026 | Un utente alla volta usa la GPU al massimo; contesto 32K |
| Ricerca | Ricerca web con fonti citate, che parte da sola quando serve; ciò che riguarda te viene dalla memoria personale | `web-search`, `recall-memory` | Le fonti web pubbliche dipendono dalla rete; niente navigazione interattiva |
| Memoria | Preferenze e fatti personali modificabili, con provenienza e scadenza; tutto ciò che si dice con l’assistente, per sempre, ritrovato per parole, significato e data | `personal-memory.sqlite3`, `talk.sqlite3` | Solo proprietario; web app e app pubblica non hanno memoria |
| Accesso | Il proprietario entra sempre; agli altri l'AI si apre e si chiude da Control | — | Chiudere vale subito |
| Visione | Legge immagini allegate (schermate, foto, documenti) | Gemma 4 26B, lo stesso modello della chat | Nessuno scambio in VRAM; i PC senza Gemma usano qwen3-vl |
| Immagini | Genera e modifica immagini (anche con maschera e variazioni di stile); le ingrandisce in 4K senza ridisegnare il soggetto | ComfyUI + MOSS-Image con adattatore a 8 passi per foto e scene (circa 10 s a 1024²); scritte, quantità precise e modifiche con Ming-Image Design (12 passi, 15–25 s), che cambia solo ciò che si chiede; zone disegnate a mano e ripiego leggero con FLUX.2 [klein] 4B fp8 (4 passi); ingrandimento con SeedVR2 in un solo passo, circa 40 s | Non contemporanea alla chat in VRAM; Z-Image-Turbo resta come ripiego in `config/local-image-runtime.json` |
| Voce | Risponde a voce mentre la frase nasce, si interrompe parlando; trascrizione locale in 25 lingue europee | Qwen3-TTS (predefinita, sulla scheda video quando c'è posto), ZONOS3-Mini e Kokoro di riserva; Parakeet TDT 0.6B v3 (CPU), Whisper di riserva | In Control solo l’assistente usa il microfono, mentre è a schermo; l'audio non si salva |
| Azioni sul PC | Apre app e file, legge e scrive file, crea progetti multi-file, esegue script e `npm run` | `agents/action-tools.js`: `open_application`, `open_path`, `read_file`, `write_file(s)`, `run_script`, `run_command`, cestino | Solo nella cartella di lavoro, con consenso, checkpoint e ripristino; niente shell libera |
| Integrazioni | Server MCP locali e flussi n8n configurati dal proprietario | `plugins/local-integrations.js`, `run_integration` | Solo integrazioni dichiarate e validate |
| Controllo remoto | Control (Android): accensione, pausa, servizi, risorse, modelli, backup, notifiche | `remote-session-gateway.js`, app Control | Azioni sensibili con prova del dispositivo e sblocco del telefono |
| Cura del server | Elenco dei modelli in uso (sola lettura), storico accensioni, backup cifrato settimanale | `model-library`, `model-inventory`, `ai-start-history`, `weekly-backup` | Download solo dal catalogo, su runtime dedicato 11435 |

## Cosa manca rispetto all'obiettivo

In ordine di valore per il proprietario. Ogni voce è un progetto a sé, con test, consenso e documentazione.

1. **Usare il browser**: aprire siti, leggere, compilare moduli e navigare per conto dell'utente. Servono un
   browser isolato (profilo dedicato, nessuna credenziale salvata), il consenso per ogni invio o acquisto e il
   blocco di pagamenti e password.
2. **Costruire siti, app e giochi con anteprima dal vivo**: un'area di lavoro per progetto con server di
   anteprima, test automatici e screenshot che l'AI legge con il modello visivo per correggersi da sola.
   Le basi ci sono già (`write_files`, `run_command`, checkpoint).
3. **Controllare il desktop**: schermate e clic su app native, con elenco di app consentite e livelli di
   permesso (lettura, clic, completo). Rischio più alto: va dopo il browser.
4. **Immagini al massimo**: fatto il 20/12/2026 il confronto Z-Image-Turbo contro FLUX.2 [klein] 4B (8 prompt,
   stesso seed, 1024²): klein 7–12 s contro 36–107 s, qualità pari o migliore su testo, ritratti e paesaggi;
   adottato. Il 31/12/2026 si è aggiunto Ming-Image Design per testo e modifiche: conta e scrive giusto dove klein
   sbagliava, e lascia intatto il resto dell'immagine. Sulle scritte piccole può ancora sbagliare una parola.
   Lo stesso giorno MOSS-Image è diventato il generatore di foto e scene: sulle stesse richieste mani, volti e
   oggetti escono giusti dove klein sbagliava. Ming resta per scritte e conteggi, dove è il più preciso.
5. **Giochi**: aiuto durante il gioco (guida, lettura dello schermo) solo con la modalità gioco che libera la
   GPU; non deve rubare frame.

## Come si verifica

- `npm run check`, `npm test`, `npm run check:overlap` a ogni modifica.
- `npm run verify:experience` e `ai:evaluate:gate` (qwen3:8b e 14b) a ogni rilascio desktop.
- Le capacità nuove entrano nella tabella solo dopo una prova dal vivo sul server, con la sua misura.
