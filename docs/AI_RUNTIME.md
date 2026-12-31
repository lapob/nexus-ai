# AI Runtime

## Architettura

```text
Renderer -> preload -> IPC applicativo -> AIRuntime -> AIProvider
                                                 |-> OllamaProvider
                                                 |-> NexusServiceProvider
                                                 `-> MockProvider (solo test)
```

`AIRuntime` mantiene un solo provider attivo, normalizza gli errori e possiede
la mappa limitata `requestId -> AbortController`. `AIProviderRegistry` associa
un nome a una factory. La policy Quick/Deep e il contesto web restano nel layer
applicativo, non nel provider.

## Contratto provider

Un provider implementa `initialize`, `health`, `listModels`, `getCurrentModel`,
`setModel`, `getCapabilities`, `chat`, `streamChat`, `cancel`, `embed` e
`shutdown`. Input e output vengono validati a runtime; il modello errori usa
codici `AI_*` stabili e conserva la causa soltanto nei log del main process.

Per aggiungere un provider: implementare il contratto, registrare una factory
nel composition root e aggiungere test isolati. Nessun codice UI o di ricerca deve
cambiare.

## Streaming e cancellazione

Ollama invia NDJSON. Il provider conserva i chunk incompleti, emette una sola
sequenza terminale e restituisce anche il risultato aggregato. Il main inoltra
eventi tipizzati con `requestId` su un solo canale; il preload espone
`onStreamEvent()` che restituisce obbligatoriamente una funzione unsubscribe.
La UI filtra gli eventi per richiesta. `cancel(requestId)` abortisce soltanto la
fetch associata e il cleanup avviene in `finally` e allo shutdown.

I token di ragionamento del provider non attraversano il confine IPC. Desktop e
Android mostrano soltanto fasi sintetiche e verificabili — comprensione,
ricerca, esecuzione e controllo — mentre l'output utile continua in streaming.

## Ricerca pubblica verificabile

`research/research-policy.js` attiva la ricerca soltanto per richieste
esplicite, approfondimenti o fatti temporali. Percorsi locali, allegati,
workspace e stringhe simili a credenziali non vengono inviati a provider web.
`WebResearchService` vive esclusivamente sulla workstation e applica timeout,
limiti, cache breve, HTTPS e normalizzazione. In `auto` usa Brave quando la
chiave server è disponibile, altrimenti Wikipedia come fallback senza chiavi.

Le fonti pubbliche vengono trattate come input non fidato e non possono
autorizzare strumenti. Il modello riceve titolo, URL, estratto e i brani
delle pagine che rispondono alla domanda, e deve citare
con link Markdown. Se la verifica era necessaria ma il provider non risponde,
NexusNXS lo dichiara invece di presentare come aggiornato un dato non verificato.

## Configurazione

- `ai.provider`: per ora soltanto `ollama` in produzione;
- `ai.ollama.baseUrl`: default `http://127.0.0.1:11434`;
- `ai.ollama.timeoutMs`: default 120000 ms per generazione; il health check è comunque limitato a 3000 ms;
- `ai.chatModel`: modello principale, usato per le richieste Deep;
- `ai.fastModel`: modello a bassa latenza, usato per Quick e pianificazione; se assente usa il principale;
- `ai.embeddingModel`: selezionato automaticamente soltanto tra modelli riconosciuti come embedding, di preferenza
  `harrier-embedding:0.6b` (Microsoft Harrier 0.6B, MIT): scaricare il GGUF `Q8_0` da Hugging Face, scrivere un
  `Modelfile` con `FROM ./harrier-oss-v1-0.6b.Q8_0.gguf` e usare `ollama create harrier-embedding:0.6b`;
- `ai.autoSelectModel`: attivo per default e disattivabile dalle impostazioni.
- `NEXUS_WEB_SEARCH_MODE`: `auto` oppure `off`;
- `NEXUS_WEB_SEARCH_PROVIDER`: `auto`, `searxng`, `brave`, `openai` o `wikipedia`;
- `NEXUS_SEARXNG_URL`: endpoint del motore di ricerca self-hosted; in `auto` ha priorita sui provider esterni;
- `NEXUS_BRAVE_SEARCH_API_KEY`: segreto opzionale solo server;
- `NEXUS_OPENAI_API_KEY`, `NEXUS_OPENAI_SEARCH_MODEL`: alternativa server-side tramite Responses API con web search; il modello resta obbligatorio per evitare attivazioni e costi impliciti;
- `NEXUS_OPENAI_RESPONSES_URL`: endpoint HTTPS, predefinito a `https://api.openai.com/v1/responses`;
- `NEXUS_WEB_SEARCH_TIMEOUT_MS`: budget di rete tra 800 e 15000 ms.

Per una ricerca live senza costo per richiesta, il server puo usare una propria
istanza SearXNG con output JSON abilitato: `manage-self-hosted-search.ps1 -Action install`
la prepara come processo leggero, senza Docker. Impostare
`NEXUS_SEARXNG_URL=http://127.0.0.1:8080/`: la modalita `auto` la preferisce e
mantiene Wikipedia come fallback dichiarato. La UI non riceve endpoint o segreti.

La generazione immagini segue lo stesso confine: `NEXUS_IMAGE_API_URL` punta a
un servizio locale compatibile con `/v1/images/generations`, mentre
`NEXUS_IMAGE_MODEL` seleziona il modello. Su loopback la chiave e opzionale; per
un endpoint remoto `NEXUS_IMAGE_API_KEY` e obbligatoria. Nessun provider esterno
viene attivato implicitamente.

Sono accettati endpoint loopback e, con opt-in, IP privati RFC1918. La selezione automatica viene
verificata contro `/api/tags` a ogni bootstrap e adattata ai modelli realmente
presenti sul PC.

## Modelli ufficiali

La creazione tramite `/api/create` non è esposta al renderer o alla build
pubblica. Rimane una capability interna del provider, usata esclusivamente
dalla pipeline dello sviluppatore per produrre e verificare artefatti NexusNXS.
Gli utenti selezionano soltanto modelli installati e approvati nel catalogo.

Le risposte entrano nel dataset locale append-only soltanto dopo l'approvazione esplicita dell'utente. Il file `training-examples.jsonl` è salvato nei dati locali dell'app e costituisce la base verificabile per una futura pipeline LoRA/QLoRA; non modifica automaticamente i pesi. Una correzione o una scelta nel confronto genera anche una coppia `chosen`/`rejected` candidata per DPO. I contributi pubblici opt-in restano in `community-feedback-quarantine.jsonl` finché un revisore non li promuove esplicitamente.

## Modelli e ragionamento

Chi scrive sceglie il modello e, a parte, quanto deve ragionare:

| Modello | Per che cosa |
|---|---|
| **Sirio 3.0** (`fast`) | ogni giorno: domande, testi, immagini, voce |
| **Zenit 3.0** (`deep`) | problemi difficili, codice, analisi |

| Ragionamento | Che cosa cambia |
|---|---|
| **Basso** (`low`) | risponde senza ragionare |
| **Medio** (`medium`) | lo decide la domanda (`intelligence-routing.js`) |
| **Alto** (`high`) | ragiona sempre |
| **Extra** (`extra`) | ragiona sempre, con il doppio dello spazio |
| **Max** (`max`) | come Extra, poi ricontrolla da capo la propria soluzione prima di mostrarla |

A voce il ragionamento resta su Medio. La ricerca sul web parte da sola quando il web risponde meglio della memoria
(`research-policy.js`) e la parte Web è accesa: senza fonti risponde il modello, tranne sui dati che cambiano.

Zenit chiama **Qwen4 35B-A3B** (Apache-2.0) se è installato e ci sono almeno 6 GB di RAM liberi; altrimenti ragiona
Gemma. I due si danno il cambio sulla scheda: il passaggio richiede circa 12 secondi, e dopo tre minuti di quiete torna Gemma.

| RX 9070 XT, 32K | Gemma 4 26B | Qwen4 35B-A3B |
|---|---:|---:|
| Problemi di ragionamento | 8/10 | 10/10 |
| Domande a cui si risponde «non lo so» | 12/12 | 10/12 |

Si aggiunge a mano: i pesi `Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS` di `ISTA-DASLab` e la tabella delle parole
`Qwen4-35B-A3B-UD-IQ3_XXS-00002-of-00002.gguf` di `unsloth`, entrambi su Hugging Face. La tabella prende il nome della seconda
parte dei pesi, poi si uniscono e si registrano con un `Modelfile`:

```text
FROM ./qwen4.gguf
RENDERER qwen4
PARSER qwen4
PARAMETER temperature 1
PARAMETER top_k 20
PARAMETER top_p 0.95
PARAMETER min_p 0
PARAMETER repeat_penalty 1
```

```powershell
llama-gguf-split --merge Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf qwen4.gguf
ollama create qwen4:35b-a3b-iq3 -f Modelfile
```

### Un terzo modello, per chi possiede il PC

**Orione 3.0** (`peak`) chiama **NemoChonk Nano 95B-A7B**: lo vede e lo usa solo il proprietario, dall'app per PC. A chi è
in visita non viene mostrato, e la sua licenza chiede un accordo a parte a chi offre il modello come servizio: per questo
resta fuori dal pubblico. Servono 17 GB di RAM liberi; se mancano risponde Zenit. Arriva in circa 20 secondi e nelle nostre
prove scrive 38 token al secondo su RX 9070 XT.

| RX 9070 XT, 32K | Qwen4 35B-A3B | NemoChonk 95B-A7B |
|---|---:|---:|
| Domande difficili | 17/26 | 24/26 |
| Domande a cui si risponde «non lo so» | 12/12 | 11/12 |

Si aggiunge a mano dai pesi `NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-IQ2_XXS` di `ISTA-DASLab`, tenendo il testo della
licenza insieme al modello:

```text
FROM ./NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-IQ2_XXS.gguf
RENDERER nemochonk
PARSER nemochonk
PARAMETER temperature 1
PARAMETER top_p 1
PARAMETER min_p 0.01
PARAMETER top_k 0
LICENSE """(testo di LICENSE.md)"""
```

```powershell
ollama create nemochonk:95b-a7b-iq2 -f Modelfile
```

## Stati

- `OFFLINE`: API non raggiungibile o timeout;
- `DEGRADED`: API disponibile ma nessun modello utilizzabile;
- `READY`: modello selezionato realmente disponibile;
- `ERROR`: configurazione o risposta fondamentale invalida.

## Test

`npm test` usa `MockProvider`, fetch simulate e server HTTP locali effimeri. Non
richiede Ollama, non effettua chiamate Internet e copre health, modelli, chat,
NDJSON spezzato, cancellazione, embedding, policy web, cache, credenziali,
errori e cleanup. `npm run check:research` verifica inoltre la sintassi dei tre
moduli di ricerca.
