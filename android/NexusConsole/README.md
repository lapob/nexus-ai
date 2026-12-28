# NexusNXS Control

Client operativo separato da NexusNXS Remote AI. Usa la stessa associazione privata
Tailscale, mostra ogni proposta prima dell'esecuzione e richiede sempre
un'autorizzazione esplicita. Il corpo è il nucleo di stelle di ogni NexusNXS; l'orbita
in tre tratti e il corpo luminoso, solo di Control, dicono lo stato del PC. Attorno all’assistente,
che è solo voce, resta la sua polvere. La grammatica motion è condivisa con NexusNXS Android; l'identità applicativa e la destinazione `/console` restano
separate. La dashboard usa un'unica vista operativa, senza modalità essenziale
o pannelli duplicati.

L'endpoint non è incluso nel repository. Per una build locale imposta
`NEXUS_CONSOLE_URL` su un'origine HTTPS autorizzata; gli indirizzi privati e le
credenziali devono restare nelle variabili d'ambiente o nelle proprietà Gradle
locali, mai nel controllo versione.

La grammatica di movimento proviene da `../shared-motion`: durate, curve e
profilo adattivo sono condivisi con NexusNXS Android e non vanno ridefiniti
dentro le singole Activity.

## Moduli

- `app`: Control per telefono.
- `wear`: Control per orologio Wear OS (schermo tondo, API 30 e successive). È un dispositivo a sé, con la propria
  chiave hardware e un accesso revocabile; i comandi che spengono o riavviano chiedono il blocco schermo.
- `../shared-console`: sessione, sicurezza, telemetria e componenti grafici usati da entrambi.
- `client.gradle`: ingressi privati, firma e varianti, uguali per i due client.

`npm run android:console` compila e firma entrambi; `npm run android:wear:install` porta l'APK sull'orologio con il
debug wireless.

## Supremo e richieste UAC

Il comando Supremo tenta prima di riusare una finestra visibile. Per poter
interagire anche con le richieste UAC, il PC deve registrare una sola volta i
broker statici tramite `npm run supremo:install-control` da PowerShell avviata
come amministratore. Il broker apre esclusivamente il binario firmato da
Nanosystems presente in Program Files e chiude esclusivamente `Supremo.exe`:
non accetta percorsi, argomenti o comandi provenienti dal telefono. In assenza
del broker l'app usa l'avvio standard e indica chiaramente `UAC limitato`.
