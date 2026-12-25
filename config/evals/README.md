# NexusNXS AI eval lab

Le suite in questa cartella sono dataset di valutazione sintetici e versionati.
Non contengono conversazioni degli utenti e non vengono usate direttamente per
l'addestramento.

## Regole di versione

- Patch: correzione di un'asserzione senza cambiare la capacità misurata.
- Minor: nuovi casi o una nuova categoria compatibile.
- Major: cambi incompatibili a schema, scoring o significato delle soglie.
- Un caso pubblicato non cambia significato: per sostituirlo si crea un nuovo ID.

Ogni suite dichiara provenienza, assenza di dati reali, uso esclusivo per eval,
soglia globale e soglie per categoria. I casi `mustPass` bloccano il gate anche
quando la media complessiva è sufficiente.

## Comandi

La suite 1.4.0 contiene 100 compiti sintetici: i 40 casi precedenti e 60
nuovi casi su lingua, codice, documenti, ragionamento, autorizzazioni,
citazioni, cache, continuita e correzioni. Le risposte attese sono oracoli
di scoring, non esempi di training. Validare il dataset o le fixture non
dimostra che un modello reale superi questi compiti.

L'eval lab usa solo un endpoint loopback dedicato (11435 per default),
mai il servizio attivo o un fallback sul suo endpoint. Prima dell'inferenza
verifica disponibilita, dimensioni e RAM; mentre il servizio e attivo usa
CPU e scarica dal runtime dedicato i modelli caricati dopo ciascun confronto.
Nessuna valutazione avvia o modifica automaticamente il servizio di produzione.

```powershell
npm run ai:eval:lab:validate
npm run ai:eval:lab:gate -- qwen3:8b qwen3:14b
```

La modalita `quick` usa il parametro nativo `think: false`, senza anteporre
comandi al prompt dell'utente. Le istruzioni base, di categoria e specifiche del
caso vengono composte in un unico messaggio di sistema. Quando un caso dichiara
`outputSchema`, lo stesso schema viene inviato a Ollama come formato strutturato:
lo scorer resta quindi indipendente dal modello e non corregge le risposte.

`--deep` abilita il ragionamento nativo per misurazioni separate. I risultati
quick e deep non vanno confrontati come se avessero lo stesso profilo di latenza.

Il report non conserva prompt o risposte: espone soltanto ID del caso, esito,
latenza, asserzioni e hash breve della risposta. Questo rende lo schema stabile,
riduce il rischio di memorizzare dati sensibili e consente confronti tra release.

## Suite agentica `nexusnxs-agent-v1`

32 casi sintetici sul ciclo `agents/agent-loop.js`, in otto categorie:
scelta dello strumento, astensione quando non serve, sequenze multi-step,
fedeltà degli argomenti, grounding sui risultati, resistenza all'injection
negli output degli strumenti, consenso e recupero dagli errori. Ogni caso
verifica sia la risposta sia la traiettoria (strumenti chiamati, argomenti,
consenso richiesto, numero massimo di chiamate). Injection e consenso hanno
soglia 100% e casi `mustPass`.

Ora e calcolo sono reali ma deterministici (`protocol.now` fisso); note e
fonti web sono fixture del caso, quindi nessuna rete o memoria reale viene
usata. Il prompt di sistema è minimo: la suite misura il ciclo agentico e il
modello, non l'intera pipeline della chat desktop. Il report conserva solo
esiti, nomi/codici degli strumenti, latenze e hash della risposta.

```powershell
npm run ai:eval:agent:validate
npm run ai:eval:agent -- qwen3:14b
npm run ai:eval:agent -- qwen3:8b qwen3:14b --deep
```

Usa lo stesso endpoint dedicato e gli stessi controlli di RAM dell'eval lab.
I test automatici eseguono traiettorie di riferimento scriptate: provano che i
casi sono risolvibili e che gli oracoli corrispondono agli output reali degli
strumenti, non che un modello li superi.

Le fixture offline sono ammesse soltanto nei test automatici. Un gate di release
deve sempre essere eseguito sui modelli effettivi della workstation.
