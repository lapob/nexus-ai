# Meno cose, icone sempre vere, Accensione al polso: Control 1.87.0, orologio 1.14.0 (24 dicembre 2026)

- **Icone vere** (`AppLibrary`): erano nella cache di Android e si leggevano solo entrando nella pagina App, così il menu dell'orologio mostrava segni generici. Ora stanno in `files/app-library`, un file per icona già ritagliata (`AppPlateDrawable.Icon.bytes/read`; cambiando la preparazione va alzato `RECIPE`), e si leggono all'avvio. In attesa la lastra resta vuota; il segno disegnato rimane solo a ciò che sul PC non ha un'icona. Il menu si aggiorna mentre è aperto.
- **Accensione al polso** (`WatchPages.engine`, `WatchKey.lamps`): un tasto per tutto con una luce per ogni parte, e AI, Web e Immagini da sole. La luce si accende quando il PC conferma, non al tocco. Spegnere l'AI o tutto chiede conferma; ricerca e immagini no, come sul telefono.
- **Tolto**: cronologia locale delle azioni (doppione del registro), prova di ripristino a mano (resta quella mensile automatica), barre RAM e VRAM in Servizi, righe dei dispositivi e dei modelli sempre aperte, comandi dell'AI mentre è spenta.
- **Allarmi**: un evento di sicurezza critico dice che cos'è e smette di comparire in Panoramica dopo aver aperto il centro notifiche.
- **Carico alto** (`load-watch.js`): l'avviso restava trenta minuti anche a carico rientrato. Ora sparisce alla prima misura sotto l'85%.
- **Profilo di compilazione** (`console-prof.txt`, `CompileProfile`): il file `.dm` viaggia con l'APK, con la sua impronta, così Android compila durante l'installazione. Vale dall'aggiornamento successivo a questo, perché a installare è la versione vecchia.
- **Chiusura improvvisa** (già nella 1.86.0): aprendo Control, da chiusa, con una scorciatoia o un avviso che porta a un'altra sezione, gli strumenti della Panoramica venivano aggiornati prima di esistere. `OverviewSection.update` ora aspetta la costruzione.
- **Fluidità**: il filo di luce sul bordo resta a pulsanti principali e schede; ripetuto su ogni pulsante costava fino a 3 ms a fotogramma. A regime l'avvio è uguale alla 1.86.0 (circa 0,17 s nell'emulatore).

# Pagina ferma sotto il dito, app sull'altro monitor, prima e dopo: Control 1.86.0 (24 dicembre 2026)

- **Salti in su e in giù** (`PageScrollView`): quando una scheda più in alto arrivava, cresceva o spariva, tutto il resto si spostava (misurati 90 px in un fotogramma). Ora la pagina si corregge della stessa misura nello stesso fotogramma, anche col dito sopra o in piena corsa. `hold()` tiene ferma la tessera appena toccata: è l'unico posto che corregge lo scorrimento.
- **All'apertura**: altezza delle barre misurata prima del primo disegno (`ConsoleShell.heightOf`) ed emblema già al suo posto (`GateStage.settle`). Prima la pagina nasceva in alto e scendeva di 338 px.
- **Letture a turno** (`ConsoleSession.Host.whenCalm`): le risposte periodiche aspettano che la pagina sia ferma, al massimo 1,5 s, poi una per fotogramma. I comandi rispondono subito.
- **Sezioni una alla volta** (`DashboardScreen.unbuilt`): all'avvio si costruisce solo quella che si vede, le altre a pagina ferma o quando si aprono.
- **Niente righe che vanno e vengono**: `LiveRows` toglie un dato solo dopo cinque letture mancate, `MediaPanel` si richiude solo alla seconda conferma. Diagnosi, quadro strumenti, scudo e fila delle app cambiano altezza scorrendo.
- **Doppio tocco** su un'app aperta: la finestra passa sul monitor accanto (azione firmata `move-application`; `window-probe.js` → `Move`). Mantiene misura, ingrandimento e schermo intero. Ogni riga mostra i monitor in miniatura con acceso quello giusto; al telefono arrivano solo quanti monitor e quale, mai misure o nomi. Con un monitor solo il tocco singolo non aspetta il secondo.
- **Prima e dopo** (`BeforeAfterView`): la scheda Novità mostra due immagini da scorrere col dito. A ogni versione: due schermate con dati di esempio, `npm run android:pictures`, poi `WhatsNewCard.PICTURED` e `CHANGE_AT`. Se le immagini non sono della versione installata tornano le righe scritte.
- Misure sull'emulatore, con la scheda grafica del PC al 97%: fotogrammi persi 5,7% → 4,3% nell'uso; l'app lavora 0,5 ms a fotogramma, il resto è la grafica dell'emulatore.
# Corona per le app aperte, pagine più essenziali, avvio più corto: Control 1.85.0, orologio 1.13.0, desktop 0.3.72 (24 dicembre 2026)

- **Corona** (`WatchSwitch`): dal nucleo, girando indietro, si sfogliano le app aperte del PC; un tocco porta davanti quella al centro. Arrivando al nucleo con la corona serve una pausa di 600 ms, così la scelta non si apre per inerzia. La stessa voce è nel menu («Passa a…»). Non chiude mai nulla.
- **«Porta davanti» con Claude** (`presence-bootstrap.js`): riavviarla non bastava, Windows non lascia passare davanti chi parte in sottofondo. Se è già aperta si usa la sua finestra (`claudeWindows`, `probe.front`). Claude e NexusNXS ora possono risultare in primo piano: prima il contratto li scartava.
- **Zeri finti**: finché il lettore dei sensori si sveglia, lo stato dice `activity.waiting` e Control mostra «…» senza scrivere zeri nella storia.
- **Aggiornamenti sul telefono** (`UpdatePill`): niente parola «Cerca», basta toccare; resta nella descrizione per l'accessibilità. Le righe dei dispositivi autorizzati non spezzano più la data.
- **Web e desktop**: tolta la telemetria attorno al nucleo (`CoreTelemetry`), che ripeteva stato e modalità già visibili. Nucleo fino a 440 px sugli schermi alti.
- **Avvio web** (`inlineWebApp`): carattere e moduli importati subito sono nel documento, dopo l'ingresso, quindi partono in parallelo. Quelli su richiesta restano fuori.
- Misure: il primo avvio di un browser appena creato perde circa un secondo per accendere la scheda grafica, non per il nostro codice (84 ms senza GPU).
- **Sfondo che lampeggiava al cambio scheda**: la pagina in arrivo portava una lastra quasi nera che spariva a fine passaggio, e il vetro delle barre aveva una seconda copia del cielo che saltava subito alla nuova tinta. Ora il cielo è uno solo (`ReactiveSkyDrawable.onShift`), la lastra ha per fondo il cielo stesso e le barre cambiano tinta insieme al passaggio (`easeBars`). Misurato fotogramma per fotogramma: luminosità 24→12→23 prima, ferma dopo. Il cielo si ridisegna solo quando la tinta cambia di un passo: meno lavoro a ogni variazione di carico.
- **Pulizia**: tolti `negotiateCapabilities`, `assertLocalUrl`, `publicDeviceIdentity`, `QA_TIME_PARAM`, `quickRow`: li usavano solo i loro test, o nessuno.
- Non provato sui dispositivi fisici.

# Essenziale, più leggero e con Indietro che resta in Control: Control 1.84.0, orologio 1.12.0 (24 dicembre 2026)

- Varco: se il server rispondeva «attivo» ma rifiutava il rientro (troppe richieste dopo molti avvii ravvicinati) Control restava fermo su «Verifica del collegamento». Ora il controllo successivo è sempre programmato, da 3 a 15 s. Provato con dieci avvii in trenta secondi: rientra da solo.
- **Accesso ospite tolto** su richiesta del proprietario: via `music-pass.js`, la pagina `/musica`, il QR nella scheda Audio e le prove collegate. Non va riproposto.
- **Orologio, Indietro**: risale di un gradino (domanda, foglio, foglio di prima, pagina, nucleo) e dal nucleo apre il menu; Control si lascia solo con la corona. Il gesto segue il dito e la pagina lascia il posto al nucleo senza attraversare quelle in mezzo. Sull'anello del volume conta il verso: lungo l'anello lo gira, di traverso è Indietro o un cambio di pagina (prima un Indietro dal bordo cambiava il volume del PC).
- **Grafica essenziale**: tolte spiegazioni, righe ripetute e parole che l'interruttore dice già; i comandi rapidi sono simboli, tenendo premuta la chat si scrive dalla tendina. Lo scudo AI compare solo se c'è qualcosa da sapere. I nomi restano nelle descrizioni per l'accessibilità.
- **Aggiornamenti** (`UpdatePill`, `UpdateSign`): un solo comando con un solo movimento continuo, che non viene più tagliato a sinistra. **App**: la riga di un'app aperta compare subito e l'ordine non cambia più dopo qualche secondo.
- **Batteria**: dopo 12 secondi senza tocchi (`Motion.stir`) i movimenti continui rallentano e si fermano, i dati arrivano ogni 3 secondi invece di 1 (orologio: 2, poi 5; `/api/system/telemetry/stream?every=`) e le altre letture si diradano a un terzo. In sottofondo `NotificationWatchJob` resta collegato solo se uscendo c'era una risposta o un download in corso: prima teneva aperto il collegamento 8 minuti a ogni uscita e ogni 2 minuti per due ore a PC spento. Il quadrante si rilegge ogni 30 minuti.
- **PC**: il lettore dei sensori ha priorità bassa, legge più di rado con la scheda grafica impegnata e si chiude 12 secondi dopo l'ultima richiesta.

# Finestra dal vivo, arrivi sul PC e accesso ospite: Control 1.83.0, orologio 1.11.0 (24 dicembre 2026)

- **Finestra di un'app** (`window-preview.js`, comando `look` di `window-probe.js`): toccando un'app aperta la riga si apre e mostra la sua finestra, una ogni 5 secondi; un tocco avvicina, il dito sposta. Sull'orologio è «Guarda», tenendo premuta l'app. `PrintWindow` disegna una sola finestra, senza spostarla; chi vieta la cattura o è ridotto a icona lo dice a parole. L'immagine resta in memoria, passa solo con la firma del dispositivo (`POST /api/presence/preview`) e il registro non scrive quale app.
- **Arrivi** (`arrival-watch.js`): un download finito è lo stesso file (stesso inode) con il nome definitivo; per Steam si leggono i manifesti. A riposo si aspettano gli avvisi di Windows. Oltre 20 secondi di attesa parte `arrival-done`, senza nomi; l'elenco è in Panoramica (`ArrivalsCard`). Gli altri programmi di installazione non si riconoscono.
- **Accesso ospite** (`music-pass.js`, `music-page.html`): dalla scheda Audio, dopo lo sblocco, un collegamento con QR per 1, 4 o 12 ore. Pagina pubblica `/musica`, comandi solo di brano e volume, codice nel frammento dell'indirizzo e sul server solo l'impronta. Uno alla volta, in memoria: decade alla scadenza, a mano, con il dispositivo che l'ha creato o se il server riparte.
- **Ordine**: indice in `docs/README.md`, tolte 23 esportazioni usate solo nel proprio file e l'immagine `ic_nexus_console`; gli appunti esterni superati sono in `.storico` accanto a `.AI`, e questo resta l'unico registro.
- Prove sugli emulatori con Calcolatrice: finestra aperta, ingrandita e spostata da telefono e orologio; un download di prova arrivato in Panoramica e come notifica; QR riletto dallo schermo, pagina pubblica aperta e chiusa dalla revoca. Tre misure per ciascuno. Non provato sui dispositivi fisici né con un'installazione vera di Steam.

# App senza ricaricamenti, radar degli aggiornamenti e scorciatoie: Control 1.82.0, orologio 1.10.0 (24 dicembre 2026)

- **Sezione App** (`AppRow`, `TileGrid`, `PlateFlight`): righe e tessere sono viste permanenti. Aprendo un'app la sua icona vola dalla tessera alla riga, chiudendola la riga esce e le altre salgono; l'icona passa da chiusa ad attesa ad aperta con `AppPlateDrawable.become`. Se si sta guardando più in basso, la pagina resta ferma. L'ordine mostrato si conserva (`TileGrid.steady`) e si rifà alla visita dopo.
- **Ritorno in Control**: un collegamento rinnovato aggiorna i dati e non ridisegna la pagina. Tra una rete e l'altra si aspettano 3,5 secondi prima dello stato offline; sull'orologio si riprova una volta dopo 0,9 secondi.
- **Aggiornamenti** (`UpdateRadarView`): la scheda si costruisce una volta sola; il radar gira durante la ricerca e disegna l'esito. Lo stesso segno è nelle Impostazioni dell'orologio.
- **Scorciatoie**: app più usate in Panoramica (`AppShelf`) e dietro la pressione lunga sull'icona di Control; tenendo premuta un'app la si mette sulla Home (`AppShortcuts`); riquadri rapidi «Motore AI» e «App del PC». I collegamenti `open/section/app/{id}` portano solo il nome e ogni comando aspetta lo sblocco. Tolta la scorciatoia «Sistema», per far posto alle app.
- **Orologio**: app fissate e più usate anche nel menu; le righe scivolano al loro posto e i nomi lunghi si stringono prima di essere tagliati.
- Prove sugli emulatori: Calcolatrice aperta e chiusa da telefono e orologio, rete tolta per 2 e per oltre 6 secondi, sei misure di schermo e caratteri. Non provato sull'orologio fisico.
# Spegnimento a tempo, pagina iniziale e app fissate: orologio 1.9.0, Control 1.81.0 (24 dicembre 2026)

- **Timer** (`remote-session-gateway.js`, modo `timer`): il piano accetta `afterMinutes` da 5 a 720, quindi la durata è dentro la conferma firmata. A un minuto dalla fine parte il conto alla rovescia di Windows con l'avviso sul PC. Lo ferma ogni dispositivo Console; una scelta nuova prende il suo posto. Vive in memoria: se il server riparte, il PC era in sospensione oltre l'ora o il dispositivo è stato revocato, decade e il PC resta acceso.
- **Orologio**: `WatchTimer` dal tasto in basso nella pagina Computer; `WatchStart` sceglie la pagina iniziale, usata anche rientrando dal tasto fisico (`onNewIntent`), mai sopra una domanda aperta. Il menu mostra lo stato di ogni pagina.
- **App**: «Vai a» salta per sezione o iniziale; tenendo premuta un'app si apre, si chiude o si fissa in alto; girando in fretta la corona accelera.
- **Telefono**: Servizi mostra l'ora del timer e «Non spegnere il PC».
- **Corretto**: spegnere l'AI mentre era in corso un controllo del motore lasciava l'avviso «Motore AI con errori».
- Prove: il timer vero non è mai stato avviato sul PC; server con test automatici, aspetto con uno stato finto in una build non pubblicata.
# Orologio riordinato: menu rapido e Impostazioni, orologio 1.8.0 (24 dicembre 2026)

- **Ordine delle pagine**: Nucleo, Valori, Audio, Accensione, Computer, App. Le app restano ultime perché il loro elenco scorre.
- **Menu** (`WatchMenu`): dal tasto sotto il nucleo o tenendo premuto in qualsiasi pagina; porta dritti alla pagina. La pressione lunga si conta in `WatchScene.dispatchTouchEvent`: alzando il dito non si preme ciò che c'era sotto.
- **Impostazioni** (`WatchSettings`): vibrazione, aggiornamenti e da dove passa il collegamento; le altre pagine non li mostrano più.
- **`WatchList`** è l'unico elenco dei fogli: menu, impostazioni e uscite audio. Sotto un elenco nucleo e anello si spengono.

# Vecchio disco Docker rimosso (24 dicembre 2026)

- `.docker-data` conteneva solo la versione precedente di SearXNG, ferma dal 24 ottobre: spostato nel Cestino con l'assenso del proprietario. Docker usa il disco in `%LOCALAPPDATA%\Docker\wsl\disk`; configurazione e cache della ricerca stanno in `.services\searxng`.

# Orologio: valori a tutto schermo e scelta dell'uscita, orologio 1.7.0 (24 dicembre 2026)

- **Fogli** (`WatchSheet`): crescono dal punto toccato, si chiudono con Indietro o scorrendo a destra; una domanda o il PC che cade li chiudono da soli.
- **Valori** (`WatchMetrics`): un tocco su CPU, GPU, RAM o VRAM apre il valore con l'ultimo minuto; dito e corona passano al vicino. La storia si raccoglie anche a foglio chiuso e riparte dopo 5 secondi di pausa.
- **Uscita audio** (`WatchOutputs`): dall'icona delle cuffie; prima quella in uso, poi le vere, in fondo le virtuali. Nomi e filtro stanno in `Formats`, comuni al telefono.
- **Margini**: controllati sui rettangoli veri (`uiautomator dump`) con testo normale e al 124 %: nessuna sovrapposizione.

# Orologio: copertina del brano e forza della vibrazione, orologio 1.6.0 (24 dicembre 2026)

- **Copertina** (`media-remote.js`, comando `cover`): la dà Windows, ridotta a 320 px e sotto 40.000 caratteri (il ponte locale porta 64 KB); il server accetta solo un JPEG. Il polso la chiede una volta per brano, fino a 4 tentativi, e la scurisce secondo la sua luminosità.
- PowerShell 5.1 e i flussi WinRT: `AsStreamForRead` va chiamato per riflessione e gli oggetti COM non hanno `Dispose`.
- **Vibrazione** (`WatchTouch`): leggera, media o forte, in fondo alla pagina Accendi e spegni; passa come vibrazione al tocco, quindi rispetta le impostazioni dell'orologio.
- **Doppio pizzico**: non fatto. L'API ufficiale chiede Wear OS 7 e Compose, e oggi è indicata solo per Pixel Watch.
# Orologio: spazio vivo dietro le pagine e scatti al polso, orologio 1.5.0 (24 dicembre 2026)

- **Sfondo** (`WatchSky`): stelle su tre profondità mosse da dito e corona, luce del colore di ciò che si guarda (carico, volume, domanda, icona dell'app al centro). Da fermo nessun fotogramma: nella pagina App 10 in 8 secondi.
- **Elenco app**: la riga al centro è il fuoco e si aggancia lì; ogni passaggio è uno scatto (`CONTEXT_CLICK`: `CLOCK_TICK` è il più debole di Android), i due estremi uno più pieno, esito confermato o rifiutato con la sua vibrazione.
- **Gesto perso**: `smoothScrollBy` di Android, se toccato mentre scorre, chiude il tocco a fine corsa. Il dito ora ferma prima l'aggancio (`dispatchTouchEvent`).
- **Pagine**: gli elementi partono uno dopo l'altro (`WatchPages.drift`), livelli dell'anello sfumati con la punta accesa, arco di posizione nell'elenco.

# Orologio: tutte le app del PC e aggiornamento a mano, orologio 1.4.0 (24 dicembre 2026)

- **App** (`WatchApps`): elenco completo curvo (aperte, più usate, giochi, programmi), corona e dito con lo stesso elenco; ai suoi estremi si torna a cambiare pagina. App è l'ultima pagina. Chiudere chiede due tocchi, «Chiudi tutte» rispetta le stesse eccezioni del telefono. Un'app aperta da lì resta anche al suo posto; l'inizio elenco si ripristina solo entrando, non dopo un attimo senza rete.
- **Icone** (`AppLibrary.icon(id, ready)`): sull'orologio si preparano quando la riga compare, 30 MB in tutto.
- **Aggiornamenti** (`WatchUpdater.look`): tocco sulla versione in fondo alla pagina PC. Concesso il permesso di Android, l'installazione riparte da sola.
- **Finestre mai riconosciute**: un programma dietro una cartella-collegamento (EA) risultava sempre chiuso; il catalogo ora usa il percorso vero. Chiudere un programma ancora in avvio lo chiude appena compare la finestra.
- **Web app**: tabelle dei simboli compatte, JavaScript totale 604,8 KiB su 605. La prossima funzione deve togliere peso o motivare un limite nuovo.

# Agente nell'app pubblicata, Control senza blocchi e più app insieme: desktop 0.3.71, Control 1.80.0, orologio 1.3.0 (24 dicembre 2026)

- **Agente nell'app pubblica**: prima era spento del tutto. Ora il server sceglie il passo (`POST /api/guest/agent/step`, `agents/agent-catalog.js`) e l'app esegue sul PC con i suoi consensi. Dal client arrivano nomi di strumenti e turni; schemi e istruzioni di sistema sono solo del server. L'ultimo passo, senza strumenti, trasforma i risultati in dati: con le chiamate in vista il modello restava muto.
- **Browser** (`infrastructure/electron/agent-browser.js`): sessione in memoria, solo https pubblico anche per le richieste interne delle pagine, nomi risolti e controllati. `goBack()` salta le pagine aperte senza clic umano: si usa `goToIndex`.
- **Finestre** (`infrastructure/windows/window-driver.js`): accessibilità di Windows, niente coordinate né tasti simulati. Senza `UIAutomationClientsideProviders` i programmi classici mostrano solo riquadri; la prima registrazione da script fallisce per un difetto di .NET, la seconda riesce.
- **Ciclo**: dopo un gesto riuscito le letture si possono ripetere; due passi di sole ripetizioni chiudono il turno.
- **App pubblica, difetti trovati**: immagini mai inviate, documenti oltre 12.000 caratteri rifiutati, «Cerca sul web» senza effetto, passaggi del servizio non mostrati.
- **AI**: il banco generato (prompt con risposta verificabile, codice eseguito) è passato da 90/100 a 54/55 su un seme diverso, nelle sole categorie corrette. I modelli di domanda sono gli stessi, cambiano i dati: misura il miglioramento, non la bravura generale. Nessun addestramento dei pesi: zero esempi approvati e memoria video insufficiente per il modello principale.
- **Difese**: le richieste delle istruzioni interne si riconoscono anche camuffate (lettere gemelle, caratteri invisibili, base64, al contrario); otto parole consecutive delle istruzioni non escono mai.
- **Orologio** (`WatchUpdater`): dalla 1.3.0 si aggiorna dallo stesso canale di Control (`?app=wear`), attraverso telefono, tunnel o rete di casa. `npm run android:tag` archivia anche il suo APK: a ogni rilascio basta alzare `versionName` in `wear/build.gradle`. La 1.2.0 non ha l'aggiornatore: il passaggio alla 1.3.0 si fa una volta con `npm run android:wear:install`.
- **Control**: blocco dopo l'impronta risolto, più app del PC insieme, ingresso cifrato dalla rete di casa (`remote/home-ingress.js`, certificato fissato nell'app: unica eccezione al divieto di TrustManager propri). La regola del firewall richiede la conferma del proprietario: `scripts/allow-home-ingress.ps1`.

# Orologio attraverso il telefono, accensione dall'emblema, menu sempre interi: Control 1.79.0, orologio 1.2.0, desktop 0.3.70 (24 dicembre 2026)

- **Accensione con la VPN attiva** (`WakeOnLan`): Android dà al tunnel i trasporti della rete che lo regge, quindi Control prendeva Tailscale per il Wi-Fi e diceva «altrove». Ora le reti VPN si saltano; se la VPN vieta di legarsi al Wi-Fi, il socket resta libero e si controlla che esca dall'indirizzo di casa. Il segnale si ripete per qualche secondo dopo l'esito.
- **Gesto** (`ui/HoldGesture`, `ControlCoreView.setCharge`): il pulsante di accensione non c'è più, si tiene premuto l'emblema. Tocco, tasto Invio e TalkBack restano.
- **Orologio attraverso il telefono** (`LinkRoute`, `LinkTunnel`), misurato sul Galaxy Watch7: la rete Bluetooth arriva al PC (circa 50 ms) ma Android non chiede i nomi al DNS di Tailscale, da qui il «non raggiungibile». L'app interroga da sé `100.100.100.100` attraverso il telefono e passa da un ingresso interno su loopback; TLS e certificato restano tra orologio e PC.
- **Accensione dall'orologio senza Wi-Fi**: il ponte Bluetooth non inoltra 255.255.255.255, mentre il gruppo 224.0.0.1 esce dal Wi-Fi del telefono (visto arrivare al PC). Parte solo se dal telefono risponde il router del PC, riconosciuto dal certificato.
- **Scorrimento sull'orologio**: un colpo di dito veloce arrivato in pochi passi si perdeva; la velocità ora si misura dal primo tocco.
- **Finestra cambiata in secondo piano** (`NativeMainActivity.relayoutDashboard`): telefono girato o testo ingrandito mentre Control non si vedeva lasciavano la vecchia impaginazione, senza intestazione. Al ritorno la pagina confronta la forma della finestra e si ridisegna.
- **Menu web e desktop** (`menu-placement.ts`): lato e altezza dallo spazio vero. Nuova suite `node scripts/visual/run-web.mjs --suite=menus`: 9 superfici in 12 misure, home e chat.
- **Non verificato**: l'accensione a PC davvero spento, da telefono e da orologio. L'orologio lontano dal telefono accende il PC dal proprio Wi-Fi ma non ne vede i dati: il server ascolta solo su Tailscale e aprirlo alla rete di casa è una scelta di sicurezza del proprietario.

# Control 1.78.0: aggiornamenti chiari e schede che escono senza salti (23 dicembre 2026)

- **Uscita delle novità** (`ui/HoloCard`): testo, superficie, filo di luce e altezza leggono un solo avanzamento; margini compresi, quindi la pagina sale insieme alla scheda. Usarla per ogni scheda che si chiude, mai una dissolvenza seguita da `removeView`.
- **Aggiornamenti** (`ControlUpdater`, `ui/ProgressBeam`): avanzamento sui byte arrivati, nella corsia dei file. La scheda non si ricostruisce più a ogni stato. Il pacchetto verificato resta in memoria: dopo un annullamento si riprova senza riscaricarlo. A fine installazione Android chiude l'app, quindi un avviso permette di riaprirla.
- **R8 toglie i campi mai riletti**: un ascoltatore di preferenze tenuto solo lì spariva e la scheda restava su «in corso». L'esito passa da `ControlUpdater.installationStopped()`.
- **Versioni**, in fondo alla Panoramica: ricerca a mano e novità da rileggere.
- **Prove**: per avere un aggiornamento vero sull'emulatore, compilare una versione più vecchia di quella pubblicata; `cmd package set-silent-updates-policy --throttle-time 3600` fa comparire la conferma di Android.

# Chat in PDF (desktop 0.3.69), emblema del carico (Control 1.77.0) e pulizia del codice (23 dicembre 2026)

- **PDF** (`conversation-page.ts`, `print.css`): la conversazione diventa un foglio `.print-sheet` che esiste solo in stampa. L'app per PC lo salva con `printToPDF` (canale `nexus:conversation-pdf`), il browser apre la sua finestra di stampa. Il testo è sempre scritto come testo, mai come HTML. I nomi delle classi del foglio non devono coincidere con quelli dell'app: `.sources` ereditava un'animazione e in stampa restava invisibile.
- **Emblema** (`LoadEmblemView`, `LoadTone`): orbita e tinta seguono la risorsa più impegnata; la RAM conta solo sopra l'80%. Si muove solo quando il carico cambia. L'orologio usa la stessa scala.
- **Ricerca unica in Control: provata e tolta su richiesta.** Resta solo la ricerca di app e giochi. Non riproporla.
- **Pulizia**: tolti i moduli tenuti in vita solo dai loro test (contratto degli stati, vecchio nucleo Canvas, zoom, registro dei plugin, metriche pubbliche, ricette), costanti e stili mai usati, comandi npm doppi. Il generatore ora è `scripts/generate-design-tokens.js` (`npm run tokens:generate`). La catena llama.cpp resta: è il percorso alternativo descritto in `docs/ROADMAP.md`.

# Home misurata sullo spazio vero (desktop 0.3.68) e Control 1.76.1: programmi portatili (23 dicembre 2026)

- **Home** (`App.tsx`, `styles.css` `data-fit`): la casella al centro lasciava occupato il suo posto in fondo e tagliava le schede; ora `.scroll` usa anche quella riga. Una griglia senza colonna esplicita si allargava con le categorie e spostava tutto a destra. Al posto delle regole a misura fissa, sette gradi: si sceglie il primo che sta intero, si raccoglie subito, si riapre a movimento finito.
- **Prova**: nove viste su 38 misure (360×740–3840×2112), testi più lunghi possibili, elenco aperto e chiuso; per ogni comando taglio, centratura e clic raggiungibile. Una finestra Electron nascosta disegna troppo di rado per misurare: usare Chromium sulla stessa interfaccia.
- **Programmi portatili** (`installed-applications.js` `usedEntry`): dai programmi già aperti (MuiCache), solo se il file esiste e il nome si ritrova nella cartella. Fuori installer, aggiornatori, anticheat, cartelle temporanee o di sviluppo e doppioni.
- **`web-dist` non segue il codice da sola**: è ignorata da git, quindi un merge non la aggiorna. Ora `npm run check` e `npm run qa:visual` la ricompilano sempre, perché la web app online era rimasta alla versione di prima.
- **Dettagli dall'emblema** (`GateStage.reflow`): emblema, testi e pulsanti vanno al nuovo posto in un movimento solo. La disposizione finale si misura una volta, poi si animano spostamento e scala. Esiti uguali di fila contano come una riga, così la scheda non cresce a ogni controllo.
- **Avvisi di Control**: il nome del programma sta davanti, la frase non dipende dal genere.

# Installer rifatto (desktop 0.3.68) e Control 1.76.0: molti dati in più, pagina sempre fluida (23 dicembre 2026)

- **Installer** (`build/installer.nsh`, `docs/INSTALLER.md`): una finestra sola in tre momenti, italiano e inglese, cinque scale di immagini. Riconosce aggiornamento, reinstallazione e versione precedente. Rifiuta una cartella con file di altri (codice 2 anche con `/S`), perché la disinstallazione la svuota. In NSIS: `IntOp` non accetta espressioni; `.onGUIInit` va definito solo nel passaggio dell'installer; PrintWindow perde le immagini dei pulsanti, le foto vanno prese dallo schermo.
- **Campionatore** (`windows-sensor-sampler.js`): lo script supera il limite della riga di comando di Windows e arriva da standard input. Nuove misure: scheda AMD (`amd-board-sensors.js`, ora condiviso con il misuratore della corrente), motori della GPU, singoli dischi con tempo di risposta, memoria tenuta pronta e compressa, thread, connessioni, router di casa. Costo misurato: da 0,048 a 0,055 secondi di processore al secondo.
- **Programmi più pesanti** (`process-table.js`): una sola chiamata di sistema, ogni tre secondi; solo nomi e contatori, mai righe di comando. Solo per Control.
- **Control**: scheda «Che cosa lavora adesso», cinque righe sempre presenti. Mentre si scorre o entra una sezione i numeri aspettano (al massimo due secondi); Sistema si aggiorna solo se si vede; i numeri che scorrono hanno larghezza fissa e non ricalcolano la pagina; «Memoria e GPU» si aggiorna sul posto.
- **Misure** sull'emulatore: scorrimento di Sistema e di App senza fotogrammi lenti, 99% entro 18 ms; con il processore del telefono saturo il 90% entro 40 ms. Provato su otto formati, anche con testi a 2,0 e in orizzontale.
- **Non leggibili senza un driver**: temperatura e tensione del processore, ventole del case. Compaiono solo con HWiNFO aperto.

# Foto vere dell'app per il sito (23 dicembre 2026)

- `scripts/capture-product-photos.js` (`npm run site:photos -- --site=<cartella>`, oppure `npm run photos` dal sito) apre l'app vera a finestra nascosta con un profilo temporaneo vuoto, chat dimostrative e un motore finto che dice solo «pronto»: non accende l'AI e non legge dati personali. Se il profilo contiene già chat si ferma.
- Va eseguito a ogni nuova versione desktop: una prova del sito fallisce se la versione fotografata non è quella pubblicata.

## Control 1.75.0: corrente di tutta la postazione, misurata, al prezzo di mercato (23 dicembre 2026)

- **Misura** (`energy-meter.js`): Windows pubblica il contatore interno del Ryzen («Energy Meter», RAPL, cumulativo, in picowattora) e il driver AMD la potenza dell'intera scheda (ADL, sensore 73). Nessun driver nuovo, HWiNFO non serve più per i watt. Un PowerShell sempre acceso a bassa priorità; funziona anche dal servizio in sessione 0.
- **Monitor** (`display-state.js`, operazione `displays` del ponte): numero, acceso o in attesa e luminosità via DDC/CI, in sola lettura, ogni cinque minuti. Il servizio non vede gli schermi: risponde la sessione dell'utente.
- **Stime dichiarate**: scheda madre, memoria, dischi e USB 35 W; alimentatore 10%; monitor 35 W l'uno a piena luminosità (i dati dei due HKC non sono pubblici), altri apparecchi 0 W, PC spento 3 W. Gli ultimi tre si correggono da «Prezzo e watt».
- **Registro in formato 2** (`energy-ledger.js`): energia per componente. I primi totali, senza monitor, non sono confrontabili e ripartono; le ore di accensione restano.
- **Prezzo** (`power-price.js`): media mensile della borsa (energy-charts.info, zona Nord, CC BY 4.0) × 1,1 di perdite, più 2,4 c€ di dispacciamento e capacità, 2,11 di vendita, trasporto e oneri dal foglio trimestrale ARERA, accisa e IVA al 10%. IVA più 0,255 c€ riproduce al centesimo le imposte ARERA di due trimestri. Un mese chiuso conserva il suo prezzo. Un prezzo scritto a mano vince finché non si tocca «Segui il mercato». Le altre zone di energy-charts non hanno licenza aperta: non usarle.
- **Da aggiornare a mano**: `KNOWN_QUARTERS` solo se la tabella ARERA resta indietro; `BILL.services` una volta l'anno.
- **Control**: «Corrente» sta in Sistema, prima delle accensioni; in Panoramica c'è un riquadro che ci porta. `PartsBarView` mostra dove vanno i watt.

## Control 1.74.0 e orologio 1.1.0: corrente, testo copiato, quadrante, accensione dal polso (23 dicembre 2026)

- **Corrente** (`energy-ledger.js`, `/api/system/energy`, `EnergyPanel` in Servizi): watt, costo e ore di accensione per ora, giorno e mese, divisi tra AI, giochi e grafica, resto. Con HWiNFO aperto processore e scheda grafica sono misurati, altrimenti stimati dal carico e la scheda lo dice; scheda madre, memoria e resa dell'alimentatore sono sempre una stima, lo schermo è escluso. Prezzo da 0,05 a 1,00 € al kWh. 400 giorni, nessun nome di programma.
- **Accensioni passate** (`power-on-history.js`): lette una volta dal registro eventi di Windows (dal 4 ottobre 2026). Per le ore accese prima del registro si mostrano solo il minimo e il massimo possibili (`period` in `energy-ledger.js`): scrivere pochi centesimi accanto a «Questo mese» era vero e ingannevole. `energy-report.js` crea «Consumi del PC.html» nella cartella «Per il telefono».
- **Accensione dall'orologio** (`WatchWake`, `WakeOnLan` ora condiviso): a PC irraggiungibile l'orologio chiede il Wi-Fi al sistema e mostra «Accendi» solo se rete, gateway e router sono quelli del PC, come sul telefono. Uscendo o a PC acceso il Wi-Fi torna al sistema.
- **Testo copiato** (`clipboard-share.js`, `/api/clipboard`, `ClipboardExchange` in Panoramica): solo su tocco, firmato dalla chiave del dispositivo, 8.000 caratteri. Il registro segna solo il verso. Il testo che un gestore di password marca come riservato resta sul PC; sul telefono arriva marcato come riservato.
- **Electron 45**: gli appunti sono asincroni e i formati di Windows hanno il prefisso `electron application/osclipboard`. Un oggetto finto nei test con la vecchia forma passava: provare sempre con quelli veri.
- **Quadrante** (`FaceStatusService`): PC e AI in formato breve e lungo, ogni dieci minuti e subito quando l'app vede un cambiamento. Sola lettura: non associa e non comanda.
- **Da uno strumento alla sua scheda** (`DashboardScreen.openAt`, `BackScene.landing`): la sezione entrava dall'inizio e saltava al gruppo a passaggio finito. Ora la lastra arriva già con il gruppo in cima; nella stessa sezione scorre.

## Control 1.73.4 e orologio 1.0.1: la revoca blocca anche la chiave (23 dicembre 2026)

- **Difetto**: un dispositivo revocato da un altro perdeva il token ma, con l'app aperta sulla rete privata, si riassociava da solo in pochi secondi con un nuovo accesso.
- **Server** (`revokeDevice(id, { block })`, `blockedKeys` in `remote-access.json`): la revoca decisa altrove blocca l'impronta della chiave hardware; `/api/console/bootstrap` risponde 403 `DEVICE_REVOKED` e scrive al massimo una riga all'ora. Un codice di associazione dato dal proprietario riammette la chiave. Scollegare se stessi e ritirare un doppione non bloccano nulla.
- **App** (`ConsoleSession.onRevoked`): schermata «Accesso revocato», nessun tentativo in sottofondo.
- **Arresto di Control**: con le animazioni disattivate, o da un'altra pagina, un dispositivo tolto dall'elenco causava una ricorsione infinita (`Sweep.out` esegue subito il seguito). Chi usa `Sweep.out` deve togliere le righe prima di ridisegnare.
- **Conferma di revoca**: restava armata per sempre, perché la scadenza era affidata al pulsante appena sostituito. Ora torna «Revoca» dopo 4 secondi.
- **Avviso**: anche un'associazione diretta dalla rete privata avvisa ora gli altri dispositivi.
- **Limite**: il blocco segue la chiave. Cancellando i dati dell'app ne nasce una nuova: per un telefono perso va tolto anche il dispositivo da Tailscale.

## Control 1.73.3 e web app: Indietro chiude un livello alla volta (23 dicembre 2026)

- **Ricerca di Control** (`AppSearch`, `SearchField`): la tastiera che scendeva a campo vuoto chiudeva l'intera ricerca, e la scena cambiava sotto i tasti. Ora un tocco nel vuoto, uno scorrimento o il primo Indietro abbassano solo la tastiera; il secondo Indietro chiude la ricerca seguendo il dito e si può annullare. Risultati ed elenco stanno uno sull'altro e un solo numero (`open`) muove ogni passaggio.
- **Poco spazio** (`ConsoleShell.stepAside`): in orizzontale la tastiera copriva il campo. Se tra barra e tastiera restano meno di 170 dp, la barra esce verso l'alto e rientra quando la tastiera scende. Provato a 720x1280 con testi 1,3, 1080x2424 orizzontale e 1600x2560.
- **Conferme**: annullando Riavvia o Spegni la pagina riemerge intera, senza l'onda che la lasciava vuota per qualche istante.
- **Web app** (`web/src/back-stack.ts`): sul telefono Indietro usciva dal sito con un pannello aperto. Ogni pannello, menu e conferma si iscrive con `useBackLayer`; una sola voce di cronologia per tutti. Un nuovo pannello deve iscriversi.
- **Misure** (emulatore, animazioni attive): ricerca aperta e chiusa 90% dei fotogrammi entro 17 ms e 99% entro 18; schede 21 e 26. Web: al massimo 2 fotogrammi oltre 34 ms per azione con processore rallentato sei volte.

## Control per orologio 1.0.0 e Control 1.73.1 (23 dicembre 2026)

- **Codice** (`android/shared-console`): sessione, chiave hardware, telemetria, stati e componenti grafici sono di telefono e orologio insieme; `client.gradle` tiene ingressi, firma e varianti. Prima di cambiare un file condiviso si provano entrambe le app.
- **Orologio** (`wear`): `WatchActivity` (collegamento e conferme), `WatchScene` (tre numeri: pagina, domanda aperta, Indietro), `WatchPages` (nucleo, sistema, accendi e spegni, audio, PC), `WatchDial` (anello), `WatchStage` (domande ed esiti). Identità `local.nexus.console.wear`: non sostituisce mai Control sul telefono.
- **Sblocco**: su Wear OS `BiometricPrompt` si apre ma non offre il PIN e il comando resta appeso; si usa la schermata di sblocco del sistema. Senza PIN il comando non parte.
- **Misure**: densità e caratteri sono legati al diametro (227 dp di progetto), ingrandimento dei testi al massimo 1,1. Provato a 384, 454 e 480 px sull'emulatore; 1.254 fotogrammi, 1 lento.
- **Non verificato**: un orologio vero, e se la VPN del telefono copre il traffico dell'orologio collegato in Bluetooth.
- **Conto alla rovescia**: provato con una build temporanea che non contatta il PC. L'accensione e lo spegnimento dell'AI sono stati provati davvero.

## Control 1.73.0 e desktop 0.3.67: un solo passaggio tra le sezioni, uscite abbinate all'azione (23 dicembre 2026)

- **Passaggi** (`BackScene`, `PageScrollView.Scene`, `ConsoleShell.slide/beginBack`): aprire una sezione, tornare con il gesto e tornare con il tasto usano la stessa scena. Le due pagine si ridisegnano a ogni fotogramma dai disegni già pronti: una copia fatta una volta perdeva le schede sostituite da un aggiornamento. La lastra esce piena, mai in trasparenza. Sotto Android 10 o con telefono in affanno resta `dissolve`.
- **Molla** (`NexusMotion.spring`): una formula, uguale a 60, 90 e 120 Hz; usata da schede, pulsanti in basso e gesto annullato.
- **Tastiera**: un dito appoggiato al bordo la chiudeva prima del gesto Indietro. Ora conta solo uno scorrimento verticale non partito dal bordo; i pulsanti in basso aspettano che sia scesa (`KEYBOARD_FALL_MS`).
- **Uscite** (`Sweep` in Control, `leave.ts` nella web app): ciò che si toglie esce prima, il dato sparisce dopo e il posto si chiude; l'azione parte sempre, anche con la scheda in secondo piano. Vale per Azzera, app chiuse, dispositivi revocati, conversazioni, allegati, file e nodi della Lavagna.
- **Elenco delle app**: mai una dissolvenza su viste ricreate, o a ogni comando lampeggia tutto. Si muovono solo i riquadri e le tessere che cambiano posto.
- **Tolte le attività programmate** per scelta di chi usa Control: `automations.js` → `rules.js` (`/api/rules`), `RulesPanel` aggiorna le regole sul posto.
- **Servizi**: titoli fuori dalle schede, nomi leggibili dei modelli (`publicModelName`, `readable`).
- **Misure** sull'emulatore con processore occupato, Panoramica → Sistema: fotogrammi lenti dal 40% al 10%.

## Control 1.72.0 e desktop 0.3.66: avvio rapido, attività a orario, audio e file del PC (23 dicembre 2026)

- **Accensione** (`ai-start-history.js`): modello letto direttamente dal disco e fasi in parallelo; ~22 s → ~12 s, ricerca web 13,7 → 5,5-6,8 s. Attività di Windows a priorità 4; conto alla rovescia dello spegnimento 5 s.
- **Windows** (reversibile): `WaitToKillServiceTimeout` 5000 → 2000; `NetPipeActivator`, `NetTcpActivator`, `AppHostSvc` da automatici a manuali.
- **Attività e regole** (`automations.js`, `AutomationsPanel`): partono solo a motore AI acceso e libero; le regole avvisano o spengono l'AI, mai il PC o un'app.
- **Audio** (`media-remote.js`, operazione `media` del ponte, `MediaPanel`): il ponte firma il messaggio com'è sul filo, quindi mai campi `undefined` nel comando.
- **File** (`file-exchange.js`, `FilesPanel`): solo `Download\\NexusNXS` e `Per il telefono`, blocchi da 8 MB, contrassegno di Windows sui file ricevuti, nessuna apertura automatica.
- **Fluidità**: `adaptive-quality.ts` abbassa la densità fino a metà prima di toccare i fotogrammi; in Control `Motion.minimal()` toglie la sfocatura. Fisarmonica unica in `FoldView`.
- **Vetro**: la fascia sfocata è alta un multiplo di quattro pixel, o la maschera perde l'ultima riga e compare una linea chiara.
- **Pubblico e privato**: web app, desktop e sito non nominano Control né l'hardware. «Telefono» compare solo con `distributionMode` developer (`isOwnerInstall`).
- **Scelte scartate**: app preferite (l'ordine per abitudine c'è già), scena di gioco (la pausa nei giochi è automatica).

## Control 1.68.0 e desktop 0.3.64: tutte le app del PC, scena unica per i comandi, icone originali (22 dicembre 2026)

- **App** (`installed-applications.js`, `application-icons.js`, `window-probe.js`, `installed-application-control.js`): inventario del PC senza doppioni, icone a 144 px dalla sorgente più nitida (copertina di Steam come ultima risorsa). Il ponte pubblica il catalogo, Control lo legge in `AppLibrary`. «In background» = processo vivo senza finestra visibile: Supremo nella tray non è aperto.
- **Minecraft**: le due voci erano la stessa installazione (pacchetto Store con cartella su D:). Resta una voce. Le finestre di accesso Xbox appartengono al gioco che si sta avviando.
- **Comandi** (`PowerConfirmations`, `GateStage`, `ConsoleShell.launchFromTouch/landOnOrigin`): conferma, attesa, conto alla rovescia e «PC spento» sono stati della stessa scena. Si apre al tocco, il pulsante di conferma si accende solo con il piano firmato del server. Tolto `NexusGateView`. Il conto alla rovescia è stato provato con una build che lo simula sul telefono, senza spegnere il PC.
- **Lastra delle icone** (`AppPlateDrawable`): icona piena → a tutto campo; con trasparenza → centrata sul disegno vero, senza i margini del file.
- **Sezioni**: quattro schede uguali sempre visibili; la sezione che esce si dissolve (`ConsoleShell.dissolve`, Android 10 e successivi). Chiedere due volte la stessa sezione la lasciava spostata di lato: corretto.
- **Avvio**: l'anello di Android raggiunge il nucleo e ci si fonde, mai due emblemi insieme.
- **Scheda grafica**: la barra sotto la percentuale mostrava la memoria video; ora ognuna ha la sua.

## Control 1.71.0: icone delle app con lo stesso peso (22 dicembre 2026)

- **Regole di `AppPlateDrawable.Icon`**, valide per ogni programma e mai per nome: forma libera 34,5-39,5dp in base a quanto è piena, spostata di metà dello sbilanciamento verso il centro ottico; disco o scudo grande quanto le altre icone tonde (`ROUND_ROOM`), con il suo colore attorno; cornice sottile tolta (`withoutFrame`) solo se dopo c'è uno sfondo calmo, altrimenti è il contorno del disegno (Notion); scritta a ridosso del bordo (`tight`) con il 7% d'aria.
- **Marchio al centro** (`markOffset`): su una forma a punta come lo stendardo di Apex si centra il marchio, non la forma; zero se tocca il bordo o non si distingue dallo sfondo.
- L'aria fa proseguire l'ultimo pixel dell'immagine: prima si ritaglia, o ricompare la cornice appena tolta (3DMark). Con gli angoli trasparenti non si aggiunge.
- Verifica: confronto ingrandito di tutte le voci dell'elenco, compreso «Mostra tutti».

## Control 1.70.0: un solo vetro su ogni bordo (22 dicembre 2026)

- **Vetro** (`ControlBackdropView`): la barra in alto aveva un velo quasi pieno che finiva in pochi pixel. Ora ogni bordo usa la stessa dissolvenza a tappe del dock (`veil`), in alto sopra la sfocatura vera; lati larghi quanto il margine, quindi mai sopra le schede; in orizzontale anche il bordo inferiore, dove il dock non c'è.
- **Taglio della sfocatura**: il raggio allarga anche la maschera. La maschera finisce `spread` prima della banda, altrimenti resta una riga netta sul contenuto.
- **Riquadri delle app**: nessuna parola spezzata e nessun numero da solo a capo.
- **GitHub**: azioni aggiornate a Node 24; le firme npm si ricontrollano una seconda volta; il test delle icone gira solo su Windows.

## Control 1.69.0 e desktop 0.3.65: icone a misura unica, nucleo a risparmio, pulizia del PC (22 dicembre 2026)

- **Sorgente** (`installed-applications.js`, `programsIn`): esclusi installer, anticheat e strumenti di contorno (Apex mostrava il logo EA di `__Installer`). Se il programma porta con sé un PNG «nome…icon» si usa anche quello (3DMark: 512 px invece di 48).
- **Lastra** (`AppPlateDrawable.Icon.spread`): stessa sagoma per tutti. Cornici sottili (fino al 5%) tolte, forme piene estese agli angoli con il colore del loro bordo; forme libere con lo stesso peso ottico. Oltre il 5% è parte del marchio (anello di Supremo): non toccare la soglia.
- **Nucleo** (`ControlCoreView`): a riposo 60 fotogrammi al secondo anche a 120 Hz, piena frequenza mentre reagisce.
- **Emulatore**: resta solo l'AVD `NexusControl_Pixel9_API35`; quello API 36 era instabile ed è stato eliminato.
- **PC**: tolti riferimenti morti e doppioni; copie di ogni voce in `D:\NexusNXS\backups\pulizia-pc-2026-12-22`.

## Control 1.67.0: scorrimento da ogni punto, pagina App (22 dicembre 2026)

- **Scorrimento.** Un gesto verticale nato su titolo, campanella o schede non arrivava allo scroller (provato: 0 movimento in tutte le sezioni). `ConsoleShell.routePageDrag` ora inoltra il trascinamento da intestazione, dock e dalle pagine che stanno tutte nello schermo; da Android 12 gli estremi si tendono sotto il dito.
- **Rete rinnovata.** `showDashboard` ricostruiva la pagina e la riportava a una posizione vecchia: ora la ricorda, e se il dito sta scorrendo aggiorna solo i valori.
- **App.** Segni propri per Claude, Chrome, Brave, VLC e OBS (`NexusGlyphDrawable`), lastra con stato (`AppPlateDrawable`), RAM di ogni programma e di Claude, ordine per abitudine (solo sul telefono), «Chiudi N app» con conferma: non tocca NexusNXS, Claude, Supremo e console.
- **Chiusura sul PC.** `taskkill` dava errore se un processo figlio moriva col padre (Blocco note): il server lo credeva fallito. `processGone` controlla prima di forzare o di dichiarare errore.
- **Avvisi.** `ui/Notice` sostituisce i Toast bianchi di Android dentro l'app.

## Desktop 0.3.63: icone vive rifatte, onda della voce, fluidità misurata (22 dicembre 2026)

- **Nucleo** (`core-render.ts`, `Core.tsx`): messaggio `mode` (stato e livello) → forma di ascolto, pensiero e voce. Le fasi sono integrate (`mode.phase`): prima erano tempo × energia e dopo minuti di uso la sfera schizzava a ogni cambio di stato. Gli anelli dell'HUD cambiano velocità con `updatePlaybackRate`, non durata.
- **Sfarfallio delle icone, tre cause**: `non-scaling-stroke` ricalcolato a ogni fotogramma, tratti ruotati uno per uno, animazioni CSS troncate all'uscita del puntatore. Ora i gesti sono dati (`icon-gestures.ts`) e li riproduce `icon-motion.ts` fino in fondo. Non rimettere animazioni di icone nel CSS: un test lo vieta.
- **Voce** (`VoiceWave.tsx`, `voice-shape.ts`, `live-motion.ts`): si muovono gli estremi delle linee, non la scala, così restano tondi.
- **Fluidità**: `--core-breath` e `--lv` non sono ereditati (ricalcolavano gli stili dei figli); niente `filter: blur` sui menu; al tocco i pannelli sono pieni. Con CPU rallentata 6 volte il menu modalità sul telefono passa da 104 a 188 fotogrammi al secondo.
- **Profilo automatico** (`device-profile.ts`): misura i fotogrammi dopo l'avvio e passa al profilo leggero sotto i 36 al secondo.
- **Limite noto**: aprire o chiudere la voce in una chat lunga costa un fotogramma pesante (circa 165 ms con CPU rallentata 6 volte): è il ridisegno di App.tsx.

## Control 1.66.0, desktop 0.3.62: ingresso calmo, App, scatola nera, esame, testo selezionato, lavagna, misure pubbliche (22 dicembre 2026)

- **Presenza**: serve. L'attività Windows «NexusNXS Desktop Bridge» (invisibile, circa 100 MB) è l'unico modo per aprire e chiudere programmi nella sessione dell'utente da Control, e ospita le scorciatoie della barra rapida. Rimosse le due attività vecchie e spente («NexusNXS Presence», «NexusNXS Connectivity»). Per aggiornarla va chiuso il suo albero `start-electron.js --presence`: fermare l'attività non basta.
- **Modelli tolti**: qwen3 14B e 8B, qwen3-vl 4B, il modello personale (istruzioni salvate in backups) e le due voci qwen3-tts. In uso: Gemma 4 26B, qwen3-vl 8B, qwen3-embedding 0.6B, FLUX.2 klein, ZONOS3-Mini con Kokoro, Whisper.
- **Control, ingresso** (`GateStage`, `ConnectingScreen`, `LinkPathView`): una sola scena; il tocco sull'emblema cambia solo il testo, nello stesso spazio. Tolto il velo di particelle (`MaterializationView`).
- **Control, notifiche** (`ServerDay`): le cadute sotto il minuto sono riavvii o aggiornamenti, una riga sola e nessun conteggio sulla campanella.
- **Scatola nera** (`flight-recorder.js`): trovati tre arresti senza causa registrata da Windows (evento 41: 25/10, 6/11, 22/12).
- **Esame** (`model-exam.js`): correzione versione 2, il grassetto non è un errore; 88/100. I pesi seguono l'uso solo da 20 richieste in su.
- **Lavagna** (`Board.tsx`, `board-model.ts`, `board.css`): modulo su richiesta da 20 KiB; archivio `nxs.board.v1` separato dalle chat. Le immagini tolte si cancellano all'uscita, così «Annulla» le recupera.
- **Misure** (`scripts/measure-site-figures.js` → `.SITE/app/data/measurements.json` → /misure): usa le stesse opzioni di caricamento dell'app, altrimenti il motore ricarica il modello e la RAM sale da 3,7 a 13,7 GB. Rifarle a ogni cambio di modello: motore acceso, esame completo, `--port` del motore in ascolto.
- **check:ui** si divide con `NEXUS_UI_PART=1/4 … 4/4` e `matrix`: insieme coprono tutto in circa 40 secondi.

## Desktop 0.3.61 e Control 1.65.1: prova su ogni dispositivo, pulsanti adattivi, aggiornamento automatico (22 dicembre 2026)

- **Causa**: sul Galaxy S25 (360 dp) «Accendi tutto» andava a capo, si tagliava e finiva più in basso; le prove erano solo a 411 dp. Da ora ogni versione si prova sulla matrice: S25 (360 dp, caratteri 1,0/1,15/1,3 con zoom), 720×1280, pieghevole chiuso e aperto, tablet (`adb shell wm size/density`, `settings put system font_scale`).
- **`ui/ButtonRow.java`** è l'unico modo di affiancare pulsanti (`ui.buttons`): stessa altezza e larghezza, scritte su una riga; se non bastano, testo all'88%, poi due colonne, poi una. Sostituisce sei righe scritte a mano. Icona e parola sono centrate insieme.
- **Aggiornamento automatico** (`ControlUpdater`): con Control installatore di sé stesso scarica e verifica (SHA-256) mentre l'app è aperta e installa 4 s dopo l'uscita dalla dashboard; mai durante conferme o sblocco. Se Android rifiuta il silenzioso resta il pulsante, senza finestre a sorpresa.
- Corretti: barre di avanzamento minuscole quando la vista non era ancora misurata, «Rete» e «Temperatura GPU» spezzate, velocità di disco e rete troncate.
- **Web app**: la home sta intera su portatili 1366×768, Surface, iPad mini, iPhone SE e finestre basse (prima schede a metà o un'icona sola a capo). `check:ui` ora ha 22 risoluzioni e controlla anche questo (`homeProbe`); in più 18 formati × Chromium, Firefox e WebKit, impostazioni comprese.
- **Control 1.65.2**: tolto il velo grigio che Android stendeva su tutta la pagina quando il fuoco arrivava da tastiera o tasti fisici (`setDefaultFocusHighlightEnabled(false)` sui due scroller).
- **CI**: `scripts/ci-failure-reporter.mjs` annota il nome di ogni test fallito; gli audit npm hanno un secondo tentativo se il registro non risponde. Un `npm test` su Windows (76a19ea) è caduto una volta sola e non si è riprodotto in 4 giri locali, tre dei quali con 2-4 core: se ricapita, l'annotazione dice quale.
- `publish-github-preview.mjs` corregge le note di una release già pubblicata senza toccare i file; `PREVIEW-NOTES.md` era fermo alla 0.3.33.

## Quadro strumenti, diagnosi unica e centro notifiche in Control 1.65.0; motore AI senza copia in RAM, desktop 0.3.60 (22 dicembre 2026)

- **Motore AI** (`loadOptions` in `ollama-provider.js`): `use_mmap: false` in ogni richiesta (preload, chat, streaming) quando il PC ha almeno 15 GB di RAM e il modello non è forzato su CPU. Misurato due volte per verso su RX 9070 XT, Gemma 4 26B, contesto 32768: RAM del motore 2,6 GB invece di 13,7; caricamento 16-17 s invece di 35; 77-78 token/s contro 59-74. Le opzioni di caricamento devono restare identiche ovunque, altrimenti Ollama ricarica il modello.
- **Diagnosi** (`Diagnosis.java`): un solo elenco di controlli (temperature, RAM, carico, unità, dischi, Windows, motore AI, sicurezza) usato da Panoramica, campanella e Notifiche. Ogni problema ha titolo, motivo e destinazione. La VRAM piena con un modello caricato non è un problema.
- **Quadro strumenti** (`InstrumentBoard.java`): CPU, GPU, RAM, VRAM, disco e rete con valore, picco e curva dell'ultimo minuto, più il motore AI; un tocco apre il gruppo in Sistema (`DashboardScreen.openAt`, tag `group:<titolo>`). Due colonne in verticale, tre in orizzontale, una con caratteri molto grandi. Via `MetricGaugeView` e `chartRow`.
- **Notifiche** (`BellView.java`, `InboxSection.java`): campanella nell'intestazione in ogni sezione con contatore (problemi aperti + eventi non visti); pagina con Adesso, Oggi sul server (caduta e ritorno in una riga con la durata) e Sicurezza 24 ore. Tutte le notifiche Android nascono da `ConsoleNotifications.base`: stessa icona, colore, testo esteso e versione generica a telefono bloccato.
- **Falso allarme risolto**: «Protezione: richiede attenzione» compariva quando gli spegnimenti firmati uscivano dagli ultimi 80 eventi. Ora il server conta su 24 ore (`unexpectedCritical`, `review`: solo tipi e conteggi).
- Collegamenti da notifica con app aperta: la sezione si apriva a metà pagina; ora riparte dall'alto.
- **Web app**: schede suggerimento non più tagliate su tablet e telefoni bassi o in orizzontale, categorie su una riga su tablet, anello staccato dal titolo. **Sito**: in orizzontale su telefono il pulsante principale è intero nella prima schermata.
- **Orbita** (`web/src/Sidebar.tsx`): al posto di barra piena, colonna a icone e pannello trascinabile c'è una sola colonna, identica in ogni stato e su ogni schermo, con icone e nomi sempre visibili. Il bordo è una parabola: voci e cometa usano la stessa formula (`56·t·(1−t)`, `--t` registrata). Si apre e si chiude solo l'elenco delle chat (Ctrl+B). Circa 300 righe in meno.
- **Icone vive** (`Icon.tsx` + CSS): ogni tratto è un elemento, il movimento racconta l'azione al passaggio o da tastiera; spento con movimento ridotto.
- **Colore**: tutte le miscele CSS sono in `oklab`. In Chrome 159 `color-mix(in oklch, …, transparent)` perde la tinta e i vetri diventavano marroni; non tornare a `oklch` nelle miscele.
- **Carattere unico**: Geist (OFL) in app, sito e Control. In Control pesi reali dall'asse `wght`, cifre a larghezza fissa (`tnum`), APK da ~0,7 a 0,3 MB. Il file Android è la versione latina di fontsource convertita in TTF.
- Control 1.65.0 (versionCode 114), desktop 0.3.60.

## Sistema con tutti i dati del PC, Accensione in una scheda, voce ZONOS3-Mini, Control 1.64.0 e desktop 0.3.59 (22 dicembre 2026)

- **Voce**: predefinita **ZONOS3-Mini** (server locale su 127.0.0.1, solo CPU, RTF ~0,5, primo suono ~650 ms a motore caldo), Kokoro di riserva automatica; Qwen3-TTS e Chatterbox tolti da codice, script e documenti. Dettagli in `docs/VOICE_RUNTIME.md`. La naturalezza non è misurabile da qui: la giudica chi ascolta.
- **Sistema** (`HardwarePanel.java`, `LiveRows.java`, `ui/LoadBarsView.java`): una scheda per componente (Processore, Scheda grafica, Memoria, Archiviazione, Rete, Computer), poi accensioni, motore AI, sicurezza. In vista ciò che cambia, dietro «Dettagli» la scheda tecnica. Ogni riga dichiara una volta sola come si legge dalla telemetria; un dato assente nasconde la riga.
- **Dati nuovi**: carico di ogni thread, frequenza effettiva con boost, VRAM usata, consumo e frequenza memoria della GPU, ventola se il driver la espone, lettura/scrittura dei dischi, ricezione/invio, usura e ore dei dischi, moduli RAM, memoria impegnata e paging, scheda madre, BIOS, schermi, piano energetico, antivirus, firewall, avvio protetto, ultimo aggiornamento. Consumi in watt e temperatura CPU solo con HWiNFO aperto e memoria condivisa attiva (oggi non lo è). Nessun numero di serie o nome utente.
- **Telemetria senza attese** (`src/remote/windows-system-info.js`): prima, ogni minuto, una lettura WMI da ~1,5 s fermava l'istantanea; ora il valore precedente resta valido mentre il nuovo si prepara (seconda lettura 0 ms).
- **Servizi**: Motore AI, Ricerca web e Immagini in una scheda «Accensione» con un interruttore ciascuno e Accendi/Spegni tutto. Provato dal vivo sull'emulatore: ricerca accesa in meno di 30 s, immagini in circa 45 s, entrambe rispente. I modelli sono in sola lettura e si vedono solo quelli in uso.
- **Wake-on-LAN** solo sulla stessa rete del PC; schermate iniziali senza scorrimento; in orizzontale Riavvia/Spegni PC nell'intestazione.
- **Dipendenze**: Electron 45.8.2, React 19.3, Vite 8.4.5, pdfjs-dist al posto di pdf-parse. Sul server live `npm install` è fallito (EBUSY): il processo `--presence` tiene aperto `electron/dist`. Il server gira quindi ancora su Electron 43.9.2, con `pdfjs-dist` copiato a mano; per completare serve fermare la presenza, poi `npm install` nella finestra coordinata.
- Test `workflow history discards a result…`: un fallimento isolato sotto carico, poi 5 giri completi in parallelo e 6 singoli senza errori.
- **1.64.1**: nei primi secondi dell'accensione Control mostrava in rosso «Non risponde: riavvialo o spegnilo» (stato intermedio tra spento e in preparazione): ora resta «In accensione» (`AiPower.effective`, margine 45 s). Trovato provando gli interruttori sull'emulatore.
- Web app: `domMin` al posto di `domAnimation` (nessun gesto di framer-motion in uso, -7 KiB). Ingresso 335 KiB (era 350), totale 583 KiB (era 544) per React 19.3 e framer-motion 15; limiti del sito aggiornati: ingresso 350, totale 585.
- Control 1.64.0 (versionCode 112), 1.64.1 (versionCode 113), desktop 0.3.59.

## Scena d'ingresso unica: meno cambi di schermata all'avvio, Control 1.63.0 (21 dicembre 2026)

- **Problema**: collegamento, varco offline e «Scollegato» erano schermate separate e ogni cambio di stato del varco («Verifica» → «PC non raggiungibile» → «Invio del segnale…» → «Accensione»…) ricostruiva tutto lo schermo con il velo di particelle; centrata in verticale, la scena saltava anche su e giù.
- **Ora** (`GateStage.java`, posseduta da `ConsoleShell.stage()`): una sola scena con emblema, chip, titolo, dettaglio, accessorio, due file di pulsanti (principali, nota, secondari come «Riprova»), riga viva e nota a piè. `present(owner, spec, materialize)` entra con una sola transizione se la scena non è a schermo; altrimenti cambia sul posto: l'emblema nuovo nasce dal centro mentre il vecchio si dissolve allargandosi (nucleo ↔ anelli del varco), testi e chip sfumano, i pulsanti si riusano per chiave (stessa chiave e aspetto = stesso pulsante, cambia solo l'etichetta; quelli in attesa si attenuano), le altezze scorrono con `LayoutTransition` (solo con animazioni attive, mai sulla dashboard). Emblema ancorato a un terzo dello schermo in verticale; in orizzontale emblema a sinistra e colonna a destra come prima.
- `ConnectingScreen`, `OfflineGate` e `PowerConfirmations.showDisconnected` descrivono solo lo stato (`GateStage.Spec`). In accensione il pulsante «Accendi il PC» resta al suo posto e diventa «Accensione in corso…». All'avvio a freddo la scena entra senza particelle (l'icona di avvio di Android si sta già dissolvendo); le particelle restano per l'ingresso nella dashboard e per il varco che arriva dalla dashboard.
- Provato sull'emulatore: avvio a freddo da scollegato (collegamento → «Scollegato» sul posto), «Collega di nuovo» → collegamento → dashboard, avvio con PC irraggiungibile, rientro della rete (varco → dashboard diretto, 10 fotogrammi di varco poi dashboard), «Accendi il PC» con PIN (emblema e pulsante trasformati), rotazione in orizzontale.
- **1.63.1**: l'ancora dell'emblema si misura sulla finestra a layout fatto (`anchor`), non sui margini del contenuto: arrivando dalla dashboard (margine superiore più alto) l'emblema finiva ~230 px più in alto. Verificato: stesso punto (y≈932 su 2424) all'avvio a freddo, dal varco e dopo «Scollega» dalla dashboard.
- Control 1.63.0 (versionCode 110), 1.63.1 (versionCode 111).

## Dispositivi con revoca firmata, avviso disco quasi pieno, durata spento in «PC acceso», Control 1.62.0 (21 dicembre 2026)

- **Dispositivi in Sistema › Sicurezza**: ogni dispositivo con nome leggibile (`sdk_gphone*` → «Emulatore Android», `SM-S93x` → «Galaxy S25 (SM-S931B)»), «in uso ora» o «ultimo accesso 21 dic 15:24 · associato 2 set», questo telefono in cima. Pulsante «Revoca» (o «Scollega» per sé): primo tocco arma «Conferma revoca» per 4 s, il secondo chiede sblocco del telefono e firma hardware. Nuovo `POST /api/security/devices/revoke` (scope console, scopo firmato `device-revoke`, 404 se sconosciuto; per sé risponde prima e revoca subito dopo). Il `DELETE` esistente non cambia. `DeviceAuthenticator.authenticateThen(action, onCancelled)` riattiva il pulsante se lo sblocco viene annullato.
- **«Scollega» definitivo**: prima Control si ri-associava da solo via Tailscale creando un nuovo dispositivo. Ora resta sulla schermata «Questo dispositivo è scollegato» (anche chiudendo e riaprendo l'app) finché non si tocca **Collega di nuovo**. Dopo ogni associazione Control firma `device-confirm` su `POST /api/device/confirm`: solo con firma valida il server revoca le voci precedenti con la stessa chiave hardware (app reinstallata, dati cancellati), così non si accumulano doppioni; una chiave pubblica copiata da sola non basta.
- **Pulizia dispositivi**: trovati 4 accessi (Galaxy S25 e tre emulatori di prova del 28 nov, 20 dic e di oggi). Revocati da Control i tre emulatori; resta solo il Galaxy S25 (c2d79893).
- **Avviso disco quasi pieno** (`src/infrastructure/windows/disk-space-watch.js`, stato `disk-space-watch.json`): unità C–Z lette con `fs.statfs`, controllo 2 min dopo l'avvio e poi ogni 30 min. Scatta (una volta) sotto 10 GB liberi, oppure sotto il 10% se i liberi sono meno di 100 GB; si riarma sopra 12% e 15 GB. Unità sotto i 16 GB ignorate. Notifica `disk-low` («Disco del PC quasi pieno», apre Sistema, validità 24 h); in Sistema l'unità mostra «· quasi piena» in rosso. Oggi nessuna unità è bassa (C 605/837, D 529/1863, E 453/500, Z 304/432 GB): notifica reale non vista.
- **«PC acceso» con la durata**: «Acceso alle 13:58 dopo 15 h 36 min spento…» dal registro accensioni (`power.history[0]`, entro 10 min dall'avvio). Provato sull'emulatore.
- **Protezione** in Sicurezza: «Richiede attenzione» solo per registro non integro o eventi critici inattesi; gli spegnimenti firmati dal proprietario (`power.executed` con deviceId) non contano più. Gravità lato server invariata.
- Control 1.62.0 (versionCode 109).

## Notifica «PC acceso», pulizia settimanale dei log, Control 1.61.0 (21 dicembre 2026)

- **«PC acceso» con Control chiuso** (`NotificationWatchJob`, canale `nexus_pc_state`): quando il job in background non raggiunge il server annota `pcLostAt` e, finché dura, si ripresenta ogni 2 min (prime 2 ore) e poi ogni 5 min (fino a 12 ore), invece del ritmo normale che arriva a 30 min. Al primo contatto, prima dell'attesa lunga, legge `/api/system/telemetry` e notifica solo se l'avvio di Windows (`uptimeSeconds`) è successivo alla perdita del contatto (margine 1 min): un telefono tornato in rete o un server riavviato non fanno scattare l'avviso. Testo: «Acceso alle 13:58, server pronto. Il motore AI resta spento finché non lo accendi.» Con Control aperto e connesso lo stato si azzera e la notifica sparisce. Provato sull'emulatore con la rete bloccata (iptables + `adb reverse` tolto): senza riavvio nessuna notifica; con contatto perso prima dell'avvio notifica entro 20 s dal rientro. Non provato con un vero spegnimento del PC.
- **Pulizia settimanale dei log** (`src/services/log-maintenance.js`, avviata da `bootstrap.js`, stato in `log-maintenance.json`): primo giro 90 s dopo l'avvio se è passata una settimana, poi controllo ogni 6 ore. Solo file `*.log/.out/.err` (anche ruotati) nella cartella `logs`, mai sottocartelle o altri tipi: fermi da oltre 30 giorni → eliminati; oltre 2 MB → ultime righe (512 KB, scrittura atomica); cartella oltre 25 MB → via prima le copie ruotate più vecchie. Un file tenuto aperto resta fino al giro dopo. Primo giro reale: 3 file eliminati, `ollama-runtime.log` da 3,3 MB a 512 KB, liberati 4,8 MB, totale 2,6 MB. Telemetria `logs {lastRunAt, totalBytes, freedBytes}`; in Control, Sistema › Archiviazione: «Log del server · 3 MB · pulizia 21 dic · liberati 5 MB».
- Control 1.61.0 (versionCode 108).

## Collegamento rapido, avviso sul PC prima dello spegnimento, disponibilità del mese, Wake-on-LAN, Control 1.60.0 (21 dicembre 2026)

- **PC spento rilevato in pochi secondi**: il flusso live `/api/system/telemetry/stream` scrive ogni secondo (istantanea, oppure `: keepalive` se l'istantanea è lenta o fallisce) e all'arresto del gateway invia `{type:'bye'}`. Control (`LiveTelemetry.SILENCE_MS = 6 s`, prima 35 s) su congedo o silenzio chiama `onServerGone`: una verifica immediata e poi il varco. Prima servivano fino a ~55 s. Misurato dal vivo: server fermato, varco dopo 3 s.
- **Rientro più rapido**: il varco controlla ogni 2,5 s (accensione, server in avvio), 3 s (riavvio o contatto perso da meno di 3 min), 4 s (server spento), 6 s (PC spento da tempo; prima 9 s). Rientro immediato appena il Bridge dice `online` (limite 2 s, prima 5 s). Misurato: server riavviato, Control di nuovo connesso a 11 s. All'accensione di Windows il server è pronto ~33 s dopo l'avvio (attività al boot, nessun accesso richiesto).
- **Avviso sul PC** (`src/infrastructure/electron/power-notice.js` + preload, nel Desktop Bridge): scheda in vetro in basso a destra, sopra tutto, senza rubare il focus, con anello e secondi e **Annulla**. La legge dal registro di alimentazione (`requested.until`, scritto da `noteRequested(action, until)`): nessuna nuova porta. Annulla esegue `shutdown /a` e lascia `power-ledger.json.abort`; il server lo consuma ogni 500 ms durante il conto alla rovescia (`watchLocalAbort`), chiude `pendingPower` ed emette `power.aborted` «da chi è al PC» senza deviceId (così il telefono riceve l'avviso). Control sulla schermata del conto alla rovescia verifica ogni 2 s e torna allo stato («Annullato da chi è al PC»); `PcPower.cancelledElsewhere` ignora i primi 4 s per non cadere su una telemetria precedente al comando.
- **Disponibilità del mese** (`availability(30)` del registro): quota di tempo acceso sul periodo davvero coperto (`startedAt`, e a registro pieno il più vecchio spegnimento conservato), null sotto un'ora. In Sistema: «Acceso negli ultimi 30 giorni · 99,2% · spento 5 h 10 min» (o «nelle ultime 16 ore» finché il registro è giovane).
- **Wake-on-LAN**: `detectWakeTarget` legge anche `*WakeOnMagicPacket`, `S5WakeOnLan` e `powercfg /devicequery wake_armed`; Control in Rete mostra «Accensione da rete: Pronta in Windows · Ethernet» o cosa manca. Su questo PC (Realtek 2.5GbE, ASUS TUF GAMING B650E-PLUS WIFI) Windows è pronto: pacchetto magico, risveglio da spento, scheda armata, avvio rapido disattivato. Resta da verificare nel BIOS: Advanced → APM Configuration → **Power On By PCI-E = Enabled** ed **ErP Ready = Disabled**. Il varco, se l'accensione non risponde, lo dice.
- **Emulatore stabile**: nuovo AVD `NexusControl_Pixel9_API35` (android-35 google_apis x86_64, `-gpu host`): avvio 22 s, scorrimenti in Sistema senza cadute (l'AVD API 36 cadeva). Prova reale Spegni PC → PIN → Annulla superata con rete di sicurezza attiva (che non ha trovato nulla da annullare: 1116).
- Control 1.60.0 (versionCode 107).

## Spegni PC quando l'AI ha finito, storico accensioni, temperature VRM e alimentatore, Control 1.59.0 (20 dicembre 2026)

- **Spegni/Riavvia PC «Quando l'AI ha finito»**: se l'AI sta rispondendo (o disegna un'immagine) la conferma offre un terzo pulsante. Il server (`whenIdle: true` su `/api/system/power/execute`) non lancia `shutdown.exe`: tiene `pendingPower` in modo `idle`, controlla ogni 5 s e dopo due letture di fila con l'AI ferma (`aiRuntime.lastActivity === 'idle'` e nessuna immagine) parte il solito conto alla rovescia di 15 s. Dopo 2 ore di attesa rinuncia (`power.idle-expired`, il PC resta acceso). Annulla in attesa non chiama `shutdown /a`. Un secondo spegnimento mentre uno è in corso → 409. In Servizi, «Tutto insieme» mostra «Il PC si spegne appena l'AI ha finito» con **Non spegnere il PC**; se il conto alla rovescia parte senza la schermata aperta, `PcPower.sync` lo registra dalla telemetria (orologio del server) e il varco dice «PC spento da Control».
- **Storico accensioni del PC** (`src/infrastructure/windows/power-ledger.js`, file `power-ledger.json` nei dati condivisi): battito ogni minuto; a ogni nuovo avvio di Windows (tolleranza 2 min) annota spento alle X, riacceso alle Y, durata e causa (`control-shutdown`, `control-restart` o `other` = fuori da Control, mai indovinata). Telemetria console `power: { pending, history (5), aiBusy }`, senza id di dispositivo. In Sistema la scheda «ACCENSIONI DEL PC» compare dalla prima riaccensione dopo questa versione.
- **Temperature VRM e alimentatore** da HWiNFO (stessa memoria condivisa della CPU): etichette «VRM», «VR VCC», «VR SOC» e «PSU», il valore più caldo; righe in Sistema solo se esposte. Il C# è verificato con una mappa HWiNFO simulata (CPU 61,25, VRM 52,5, PSU 38, le tensioni ignorate). HWiNFO non era aperto durante la prova: valori reali di questo PC non ancora visti.
- **Conto alla rovescia**: tic di vibrazione a ogni secondo negli ultimi 5.
- **Conferme senza blocco schermo**: prima il tocco su un comando sensibile non faceva nulla (la biometria rifiutava in silenzio); ora un messaggio spiega di impostare PIN, segno o impronta e che nulla è stato eseguito. Resta bloccato. Messaggi anche per troppi tentativi e conferma scaduta.
- **Accendi tutto**: nei primi secondi il motore AI non è ancora pronto. Ora mostra «In coda» in ambra, non «Non pronto» in rosso. Provato dal vivo: «Tutto acceso» in 1 min 00 s.
- **Emulatore**: la caduta di qemu headless (0xc0000005) non dipende da 1.58: cade anche 1.57.0, con o senza rete, con swiftshader, guest (non più supportato da 37.3.10, ripiega sulla GPU) e lavapipe, e anche senza la sfocatura del fondale. Le Impostazioni di Android scorrono senza problemi; Control lo fa cadere durante scorrimenti e animazioni, spesso entro 20 s. Le animazioni di sistema a 0 aiutano ma non bastano. Strada utile: rete con `adb reverse tcp:443` più hosts `127.0.0.1` per il nome del server (niente ponte DNS).
- Control 1.59.0 (versionCode 106).

## Control centro di comando: Tutto insieme con stati e contatore, Spegni PC con conto alla rovescia e Annulla, Control 1.58.0 (20 dicembre 2026)

- **Tutto insieme** (Servizi): stato d'insieme in cima («Tutto acceso», «Tutto spento», «In parte acceso», «Spegnimento in corso · N s» con i secondi che scorrono), una riga per parte con stato dal vivo (Motore AI, Ricerca web, Immagini) e **un solo pulsante** che segue lo stato: tutto spento → Accendi tutto, tutto acceso → Spegni tutto, a metà → entrambi, mentre cambia → «Attendi…». A cambio finito resta «Spento in 9 s» per 90 s (`AllPower`, timeout 150 s). Prima i due pulsanti restavano sempre visibili e non si capiva cosa fosse successo.
- **Telemetria console**: `nexusService.research` ({state, mode}) e `nexusService.images` ({state, stopsAt}) dal vivo; la verifica `/healthz` della ricerca parte senza trattenere la risposta (cache 15 s). Solo stati, nessun indirizzo (test).
- **Spegni PC / Riavvia PC** (dock con etichette esplicite, così non si confondono con l'AI): dopo la conferma conto alla rovescia grande (i secondi del server, `delaySeconds`) e **Annulla** finché non scade: nuovo `POST /api/system/power/abort` firmato (`power-abort`), solo dal dispositivo che ha confermato e solo entro il tempo, `shutdown /a`, evento di sicurezza `power.aborted`. Dopo lo zero il varco offline dice **«PC spento»** (o «PC in riavvio») con l'ora del comando e il tempo trascorso, invece di «PC non raggiungibile» (`PcPower`, 30 min spegnimento / 10 min riavvio).
- **Panoramica**: stato del PC in cima, poi consenso dell'agente, aggiornamento, novità, comandi rapidi; le versioni sono una riga in fondo (niente impronte a schermo, restano per TalkBack). Ore e date in italiano a 24 ore ovunque (`Formats.clock/day`, prima «5:43 PM», «20 Dec»). «Oggi sul server» dice anche quando il server è tornato online, così il conteggio torna.
- **Spazio modelli**: una libreria vista da due percorsi (collegamento `Z:\NexusNXS-Models`) si conta una volta (`realpathSync.native`); in Control i modelli mostrano il nome di prodotto, con l'id sotto.
- Emulatore: nota corretta in 1.59.0 (vedi sopra), `-gpu guest` non risolve.
- Control 1.58.0 (versionCode 105).

## Ricerca locale da Control, Accendi/Spegni tutto, Docker 4.103, pulizia modelli, Control 1.57.0 (20 dicembre 2026)

- **Docker Desktop riparato e aggiornato a 4.103.0** (portatile in `.toolchains/docker-desktop`). Causa del blocco: mancava `HKLM\SOFTWARE\Docker Inc.\Docker Desktop` (`AppPath`, `InstallLocation`), ricreato da `scripts/repair-docker-registration.ps1` (amministratore, firma Authenticode Docker verificata). L'installer ufficiale rifiutava `--installation-dir` («must match existing installation ()») finché quella chiave era presente senza record completo: tolta la chiave, installazione pulita sullo stesso percorso (codice 0), chiave ripristinata. Dopo: icona sul desktop nel Cestino, voce `Run` «Docker Desktop» tolta, `AutoStart=false` e `OpenUIOnStartupDisabled=true` in `settings-store.json`. `docker desktop update` del plugin non funziona sul portatile (URL vuoto): aggiornare con l'installer firmato.
- **SearXNG 2026.12.16-8394d4f5b** fissato per digest in `config/searxng/compose.yaml` (`up -d --pull missing`). Prova: 20 risultati reali, avvio 29 s, arresto 11 s, 0 processi Docker residui. L'immagine di settembre resta in Docker finché non si ripulisce.
- **Ricerca locale accesa/spenta da Control**: attività `NexusNXS Search Start/Stop` (sessione interattiva, nascoste, `conhost --headless`, nessun trigger; `scripts/manage-search-control-task.ps1 -Action install`). Il gateway le avvia con `search-start` / `search-stop` (`src/infrastructure/windows/search-control-task.js`); lo stato in `/api/system/service` è misurato su `/healthz` (`probeLive`, cache 15 s). Spenta: `compose down`, `docker desktop stop`, processi del Docker portatile per percorso, `wsl --terminate docker-desktop`. Ciclo reale: spegni 3–10 s, accendi 7–23 s, nessuna finestra.
- **Accendi tutto / Spegni tutto** (`all-start` rischio basso, `all-stop` rischio alto con conferma emblema e sblocco): motore AI + ricerca locale + immagini; mai PC né server. In Control: scheda «TUTTO INSIEME» in Servizi. Nella Nexus Console del PC: tasto **S** (ricerca) e **T** (tutto, server compreso; il PC resta su P).
- **Pulizia modelli (nel Cestino di Z:)**: qwen3:14b, qwen3:8b, nexus-nexus-personal, qwen3-vl:4b (17,8 GB) e Z-Image-Turbo con il suo VAE `ae.safetensors` (11,8 GB). Restano gemma4:26b-a4b-it-qat, qwen3-embedding:0.6b, qwen3-vl:8b (visione e riserva), FLUX.2 klein + encoder Qwen3-4B + VAE FLUX.2. Famiglia `z-image` tolta dal codice e `previous` da `local-image-runtime.json`. Il catalogo download di Control offre solo i modelli del profilo e la visione migliore. Cache `.toolchains/cache`: installer Ollama 0.40.2/0.40.9, archivi llama.cpp, MSI già usati e l'installer Docker nel Cestino (3,9 GB).
- `scripts/start-docker-desktop.ps1` rimosso (mai registrato da alcuna attività).
- Control 1.57.0 (versionCode 104).

## FLUX.2 klein per le immagini, fonti in diretta, Spegni/Riavvia più rapidi, Control 1.56.0 (20 dicembre 2026)

- **Immagini: FLUX.2 [klein] 4B fp8** (Apache 2.0) al posto di Z-Image-Turbo. Confronto su 8 prompt, seed 424242, 1024², RX 9070 XT: klein 7–12 s contro 36–107 s, qualità pari o migliore (testo «NEXUS CAFE» nitido, ritratti, riflessi). Famiglia `flux2-klein` in `buildComfyWorkflow`: stesso schema KSampler di Z-Image (encoder `qwen_3_4b_fp8_mixed` con tipo `flux2`, `EmptyFlux2LatentImage`, 4 passi euler, niente ModelSamplingAuraFlow); modifica, maschera e ingrandimento provati (7,7 s e 34 s a 2048²). Rollback: campi in `previous` di `config/local-image-runtime.json`, file Z-Image ancora su disco. Il VAE `flux2-vae.safetensors` viene da `Comfy-Org/flux2-dev`.
- **Fonti in diretta**: il gateway emette `{type:'sources'}` appena la ricerca trova le pagine (`publicSourceList`: solo https, max 8), la web app le mostra mentre la risposta si scrive. Nuovo comando `/fonti` (confronta fonti diverse). `/api/system/service` espone `research` ({state, mode}); Control mostra la scheda «Ricerca web» (Dal vivo / Di riserva / Spenta).
- **Control 1.56.0** (versionCode 103): comandi firmati su una corsia dedicata (`commands`, separata dal polling); la sfida firmata si prepara al tocco di Spegni/Riavvia e, per l'esecuzione, mentre è aperta la conferma (`prefetchProof`, validità usata 60 s su 90): un round trip in meno a ogni passo.
- **Web**: `AnswerActions` ed esportazione Markdown in moduli lazy: ingresso 357.972 byte (soglia 360.000).
- **Docker/SearXNG**: ancora fermo (distro `docker-desktop` Stopped, avvio oltre 90 s); serve guardare la finestra di Docker Desktop. Intanto la ricerca usa Wikipedia di riserva, ora visibile in Control.

## Ricerca web dal vivo, prova di ripristino mensile, suggerimenti nuovi, Control 1.55.0 (20 dicembre 2026)

- Ricerca dal vivo: interruttore «Cerca sul web» nel menu della modalità (globo ciano sul chip quando è attivo, salvato nel browser). Il client manda `web: true`; il gateway lo legge (ospiti e dispositivi associati, incluso nell'impronta di idempotenza) e `prepare` passa `force` a `researchQuestion`. Policy: `reason 'user-web'`, livello `required` solo per attualità o richieste esplicite, altrimenti `preferred` (senza fonti risponde con ciò che sa); il confine sui dati privati resta prima di `force`. Fasi visibili: «Cerco sul web: «query»…», «Leggo N fonti: host…», «Confronto N fonti pubbliche…» (conta le pagine, non gli estratti).
- Query più pulite: `publicQuerySeed` toglie «spiegami / parlami di / cos'è / chi è…» (lookahead perché `è` non è lettera per `\b`). Prima Wikipedia riceveva la frase intera e trovava 0 risultati.
- SearXNG locale non attivo: Docker Desktop resta fermo all'avvio senza motore (nessun backend, nessun log nuovo) e il record di disinstallazione in HKCU è sparito. `manage-self-hosted-search.ps1` ora blocca solo un record che punta altrove; un record assente passa, ma la firma Authenticode del launcher resta obbligatoria. Docker va guardato dal proprietario allo schermo; nel frattempo il ripiego è Wikipedia.
- Prova di ripristino mensile (`weekly-backup.js`, region «Prova di ripristino»): ripristino completo del backup più recente con `restoreSnapshot` in `backupRoot/.prova-ripristino-*` (mai nei dati), quick_check di ogni SQLite, cartella eliminata, esito in `runtime/restore-test.json`, notifiche `restore-test-ok` / `restore-test-failed`. Gira nello sweep ogni 30 giorni dopo il backup; `POST /api/system/backups/test` (scope console) la lancia a richiesta. Test: dati intatti byte per byte, copia manomessa = prova fallita.
- Control 1.55.1 (versionCode 102; il tag 1.55.0 è uscito con una nota oltre i 90 caratteri, bloccata dal test delle note in release:public:preview: non spostato, superato da 1.55.1): riga «Prova di ripristino» e pulsante «Prova il ripristino» nella scheda Backup, notifiche e cronologia del giorno. Emulatore: avvio senza crash.
- Suggerimenti: categorie «Immagina» e «Cerca», 8 idee per categoria, le prime due adatte all'ora del giorno; saluto notturno neutro.
- Pulizia: `sd_xl_turbo_1.0_fp16.safetensors` (6,46 GB, non più usato: famiglia attiva z-image) nel Cestino.
- Confronto generatori: non scaricato. Candidati oltre Z-Image-Turbo entro 16 GB richiedono una famiglia di workflow nuova in ComfyUI; resta un lavoro a sé.
- Entry web 359.981 byte su 360.000: margine quasi nullo, la prossima aggiunta deve alleggerire.
## Download dei modelli da Control, storico delle accensioni, backup settimanale cifrato, Control 1.54.0 (20 dicembre 2026)

- **Download da Control** (`src/ai/model-downloads.js`):
  - Offerti solo i modelli del catalogo compatibili con la GPU (`isUserSelectableModel` + `modelSuitability`) e i visivi (`VISION_MODELS`) non ancora presenti.
  - Ogni download avvia un Ollama **dedicato su 11435**: passa dallo stesso gate di sicurezza del live (con `scanMemo`), scrive nella libreria attiva (`OLLAMA_NOPRUNE`, `OLLAMA_NO_CLOUD`), si spegne a fine download. Porta già occupata → `DOWNLOAD_BUSY`, mai toccata. Spazio libero < peso + 10 GiB → `DISK_LOW`.
  - API console: `GET /api/system/models` (campo `downloads`), `POST /api/system/models/download`, `POST /api/system/models/download/cancel`. Il modello scaricato entra nel registro d'uso.
- **Storico delle accensioni** (`src/ai/ai-start-history.js`, `runtime/ai-start-history.json`, ultime 30): ogni accensione da Control o a fine pausa registra verifica e avvio, caricamento del modello in VRAM, accensione rapida, esito. `GET /api/system/ai-starts`. L'avvio al boot del server non si misura (motore in pausa).
- **Backup cifrato** (`src/infrastructure/storage/weekly-backup.js`):
  - Snapshot verificati di conversazioni, memoria, progetti, metriche, cache, esempi approvati e impostazioni del server (`version-snapshot` esteso a `projects.sqlite3` e `core-settings.json`).
  - Cifratura AES-256-GCM (`NXB1`), chiave casuale protetta con DPAPI in due copie: `<backupRoot>\backup-key.dpapi` e `runtime/backup-key.dpapi`. Il ripristino richiede lo **stesso utente Windows**.
  - Destinazione: `NEXUS_BACKUP_ROOT` oppure `<disco della libreria modelli>\NexusNXS\backups` (qui `D:\NexusNXS\backups`), cartelle `settimana-AAAA-MM-GG`, ultime 4. Primo controllo 20 minuti dopo l'avvio, poi ogni 6 ore; esegue se l'ultimo ha più di 7 giorni.
  - Ripristino: plan/execute con prova `backup-plan`/`backup-execute`; il backup viene decifrato e verificato (`quick_check`), scritto `runtime/restore-pending.json` e il server si riavvia con il manager coordinato. All'avvio, prima di aprire i DB, si salva lo stato attuale in `prima-del-ripristino` (ultime 3) e si applica. Un errore lascia i dati attuali.
- **Control 1.54.0** (versionCode 100): sezione Scarica in Spazio modelli con barra e Annulla; scheda Accensioni dell'AI (grafico a barre: avvio in ghiaccio, modello in ciano, fallite in rosso); scheda Backup cifrato con Backup ora e Ripristina (emblema + sblocco del telefono). Notifiche `model-downloaded`, `backup-failed`, `backup-restored`.
- **Pulizia**: rimosso il meccanismo del modello «Approfondito» 27B (`application/deep-model.js`, `DEEP_MODEL`): il modello non è più installato. La modalità Approfondito resta (più ragionamento, risposte più lunghe) sul modello principale.
- **Bug trovato dal vivo e corretto** (commit `602306d`): senza backup precedenti `due()` confrontava due letture dell'orologio e il primo giro automatico non partiva mai. I test usavano un orologio fermo; ora c'è un test con orologio che avanza.
- **Primo backup reale verificato** il 20/12 alle 12:33: `D:\NexusNXS\backups\settimana-2026-12-20`, 6 file cifrati (intestazione `NXB1`, nessun SQLite in chiaro), chiave in due copie.
- **Fluidità e generatore (desktop 0.3.55, sito `3f2ad1c2-8b99-4318-81b9-0d4ad69f9abc`)**:
  - Nucleo: sui dispositivi touch densità ≤ 2× e superficie ~2,5 Mpx (prima su iPhone 3× ~7,9 Mpx a 120 Hz); adattamento dopo 60 fotogrammi; `--core-breath` aggiornato 30 volte al secondo invece che a ogni fotogramma.
  - Nexo: alone a gradiente (`.companion-body::before`) al posto del drop-shadow sull'SVG animato; niente filtri sulle lune in movimento. iPhone/iPad: `--glass-blur` 11px.
  - Immagine in creazione: `.gen-status` centrato in assoluto (Safari lo lasciava in un angolo), niente backdrop-filter sopra l'aurora.
  - Prompt immagini: `imageSubject` toglie «Genera un'immagine di…» quando il riscrittore non c'è (GPU tenuta dal generatore); il riscrittore scrive 50–110 parole in frasi con posizioni esplicite, adatte a Z-Image-Turbo.
- Rilasci: Control 1.54.0 (tag `control-1.54.0`), desktop 0.3.54, sito versione `a8530f76-b3bc-405d-adcb-5b3b94ca41c4` con la novità «Backup cifrato ogni settimana». Documentazione delle capacità in `docs/CAPABILITIES.md`.
- Misura dal vivo di Gemma 4 26B A4B QAT sul motore del server: 87–99 token/s in uscita, 14,5 GB in VRAM a 32K di contesto.

## Spazio modelli, pulizia automatica dei modelli di prova, accensione rapida, Control 1.53.0 (20 dicembre 2026)

- **Librerie modelli**: quella attiva del server è `D:\NexusNXS\ollama-models` (`runtime/model-library.json` → `NEXUS_OLLAMA_MODELS`). `Z:\[AI]\NexusNXS\.ollama` è la copia portatile e contiene ancora qwen3:30b (17,3 GB). Molti manifest sono **nascosti**: in PowerShell serve `Get-ChildItem -Force`.
- **Spazio modelli** (`src/ai/model-library.js`, `src/ai/model-housekeeping.js`):
  - L'inventario legge `manifests` e `manifests-v2` di entrambe le librerie; i pesi condivisi contano per riferimento.
  - L'eliminazione toglie manifest, blob orfani e `metadata/`. Un manifest illeggibile blocca la cancellazione dei blob.
  - Protetti: modelli delle impostazioni (chat, rapido, embedding), modelli richiesti dal profilo, visione preferita, `DEEP_MODEL`. Finché l'elenco non è noto, nessuna eliminazione (`MODELS_UNKNOWN`).
  - API console: `GET /api/system/models`, `POST /api/system/models/keep`, plan/execute con prova del dispositivo `model-plan`/`model-execute` e ticket admin. Rate limit 12.
- **Pulizia automatica**: registro `runtime/model-usage.json`. Lo aggiornano le chat del server (`modelUseListener`) e gli script di valutazione.
  - 7 giorni senza uso → avviso `models-expiring`; 24 ore dopo → eliminazione da tutte le copie e notifica `models-removed`. L'uso annulla l'avviso; «Tieni» esclude il modello.
  - Primo giro 10 minuti dopo l'avvio, poi ogni ora.
- **Accensione rapida** (`createScanMemo` in `ollama-runtime-security.js`):
  - Il risultato Grype si riusa solo per lo **stesso SHA-256**, in RAM, per 6 ore. Firma, versione, eccezioni (con l'ora corrente) e identità finale si ricontrollano a ogni avvio: il gate non è indebolito.
  - Con l'AI spenta, quando Control (console) legge la telemetria, `prepareAdmission` esegue la verifica in anticipo (al più ogni 10 minuti). Telemetria `aiQuickStart` → Control scrive «Accensione rapida pronta».
  - Misura sul runtime reale: ammissione completa 2,3 s, rapida 0,4 s (a DB Grype freddo la scansione arrivava a 105 s).
- **Control 1.53.0** (versionCode 99, tag `control-1.53.0`):
  - scheda Spazio modelli in Servizi (`ModelsPanel`, letta ogni minuto solo con la sezione visibile);
  - conferma con emblema e sblocco del telefono per Elimina;
  - notifiche generiche della pulizia (canale `nexus_models`) e voci nel riepilogo del giorno.
- Desktop 0.3.53. Test: 1563, 0 falliti. Server riavviato in modo coordinato, AI rimasta spenta.
- **Runtime di verifica non più orfano**: `ai:provision` registra il PID che avvia in `runtime/provisioned-ollama.json` e `verify:experience` termina con `ai:provision:stop`, che ferma solo quel `ollama.exe` (11435). Un runtime già attivo prima non si tocca. Provato dal vivo: avvio e arresto puliti.
- Il registro d'uso riceve qwen3:8b e qwen3:14b dal gate `ai:evaluate:gate` di ogni rilascio desktop: è voluto, perché la pulizia automatica non deve cancellare i modelli che servono ai rilasci.
- Sito: versione `84c5ae41-8e47-4e3c-953d-1ec4cd159138`, novità «Il motore AI si accende prima».

## PC acceso a riposo, Gemma 4 come modello, aggiornamenti desktop automatici, Control 1.52.0 (20 dicembre 2026)

- **Accensione del PC: tutto spento**, decide il proprietario da Control.
  - Il motore AI resta in pausa al primo avvio del server dopo il boot (`pauseAfterBoot`, marker `runtime/ai-boot-start.json`, tolleranza 2 min). I riavvii del server nella stessa sessione seguono l'ultima scelta; `NEXUS_AI_AT_BOOT=on` ripristina il vecchio comportamento.
  - Verificato dal vivo al boot del 20/12: «Avvio del PC: motore AI spento finché non lo accendi da Control.»
  - La Console non ha più trigger all'accesso (si apre solo su richiesta).
  - SearXNG/Docker non parte più né col server né col Desktop Bridge: si avvia con `npm run search:start`. Rimossi `Start-NexusOptionalService` e `Wait-NexusCoreReady`, ormai inutilizzati, con i loro test.
  - `/rescue/start` con `withAi` marca il boot come gestito, così «Accendi tutto» non viene rispento.
  - Telemetria `aiPauseReason` (`boot`/`owner`, persistita nel file di pausa): Control scrive «Spento all'accensione del PC…».
- **Modalità gioco con AI spenta**: `ResourceMonitor` riceve `aiOff`. Con il motore spento non si attiva (manuale o automatica), la modalità attiva decade e niente «Riattiva l'AI» che caricherebbe un modello su un motore spento. Control mostra «Motore AI spento: la GPU è già tutta libera». Il `gpu-free` spegne solo le immagini.
- **Modello: Gemma 4 26B-A4B QAT (`gemma4:26b-a4b-it-qat`, Apache 2.0, «NexusNXS Apex»)** è il principale del profilo Ultra. Scaricato solo sul runtime isolato 11435 (`D:\NexusNXS\ollama-models`), poi copiato nella libreria del server.
  - RX 9070 XT, 32K, KV q8_0: 13,5/13,8 GB in VRAM; 68 tok/s in uscita e 1.278 in lettura, contro 13 e 684 di qwen3:14b.
  - Suite base 18/18 (qwen3:14b 18/18). Qwen4-35B-A3B Q3_K_M (28,5 GB, non entra in 16 GB): 15/18. Qwen 4 non ha tag più piccoli.
  - Suite estesa 80/100 contro 99/100: i 20 errori sono tutti JSON dentro la cornice markdown quando c'è un prompt di sistema; la chat li corregge già col passaggio `invalid-json`.
  - Agente: 39/39 (mediana 5,2 s) contro 38/39 di qwen3:14b (14 s), dopo una correzione. Il messaggio di consenso negato era ambiguo e Gemma richiedeva di nuovo il permesso; ora dice «rifiutato, non eseguita, non chiedere di nuovo». I casi di consenso passano 2/2 su entrambi i modelli.
  - `adaptiveModelSelection`: su workstation Ultra il modello misurato del profilo vince sulla stima RAM.
  - Nuova opzione diagnostica locale `NEXUS_EVAL_SHOW_FAILED_ANSWERS=1` (risposte fallite solo su stderr, mai nel report).
- **Pulizia D:** eliminati definitivamente Qwen4-35B-A3B Q3_K_M, qwen3:30b e 18 GB di blob orfani (D: libero 510 GB). Restano Gemma 4 e le copie di prova. Attenzione: in `D:\NexusNXS\ollama-models` molti manifest sono **nascosti**, quindi servono `-Force`, altrimenti i blob condivisi sembrano orfani. Un primo passaggio ne ha cancellati 3, poi ripristinati dalla libreria del server con verifica SHA-256.
- **Scoperta**: un `ollama serve` avviato da un percorso con `[AI]` non trova la cartella `rocm_v7_1` (glob) e gira solo su CPU. Le valutazioni isolate vanno lanciate da un percorso senza parentesi (es. junction temporanea). Il server non ne soffre.
- **Desktop**: un aggiornamento scaricato da solo si installa quando l'app non è in primo piano e il PC è inattivo da 5 minuti (`idleInstall`, `powerMonitor.getSystemIdleTime`), poi l'app si riapre aggiornata. Il centro di controllo lo dice.
- **Control 1.52.0 (versionCode 98)**:
  - Wake-on-LAN su Wi-Fi vincolato (`bindSocket`), broadcast di rete e 255.255.255.255, porte 9 e 7, 3 giri.
  - Fase «Accensione del PC» con nuova animazione `NexusGateView.WAKING` (onde dal nucleo, anello che si chiude in 90 s), controlli ogni 3 s per 3 minuti, poi «Il PC non ha risposto» e «Riprova l'accensione».
  - Provato sull'emulatore: avvio e riavvio senza crash.
## Runtime AI: Ollama 0.40.24 (18 dicembre 2026)

- Ollama 0.40.24 (stabile, Go 1.26.12, golang.org/x/net v0.64.0) chiude GO-2026-7051, GO-2026-7052 e GO-2026-7037 che bloccavano la 0.40.22.
- `config/ollama-runtime.json` aggiornato con bytes e SHA-256 dai digest GitHub; archivi base e ROCm scaricati e verificati (dimensione, SHA-256, firma Ollama Inc, gate Grype: 0 High/Critical).
- Installazione controllata: prima un candidato separato, poi stop del server con flag di manutenzione, promozione atomica nel vendor (backup di rollback in `vendor/ollama/.ollama-backup-*`), avvio. readyz 200 in 47 s; il motore risponde `0.40.24`.
- Le 5 eccezioni owner-accepted-loopback del 16/12 sono rimosse come previsto dalla policy; il test del file di policy ora richiede un elenco vuoto.
- Nota: `npm run ai:provision` non sostituisce un runtime che supera il gate di sviluppo (era coperto dall'eccezione); per aggiornare serve `prepare-ollama-runtime.ps1 -ReplaceBlocked` con il server fermo.

# PC hardening applied (17 December 2026)

- With the owner's approval (UAC accepted at the PC):
  - IIS (W3SVC, port 80) and WinRM (5985) stopped and disabled;
  - the 6 broad "Nexus"/"Electron" firewall rules (Private+Public, any address) removed;
  - the portable `adb` rules limited to Private + LocalSubnet with edge traversal blocked;
  - "Nexus Remote Tailscale" (TCP 32145 from 100.64.0.0/10) recreated as the only entry point.
- Bugs in `harden-windows-host.ps1`, never surfaced because Apply had never been run:
  - `Remove/Set-NetFirewallRule -Name` treated the `[ai]` in rule names as a wildcard: no-op without errors. Rules are now taken from the PersistentStore with an exact comparison and passed through the pipeline.
  - `Set-NetFirewallAddressFilter -AssociatedNetFirewallRule` does not exist: replaced with the pipeline.
  - `DeferToUser` edge traversal cannot be combined with an address filter: set to `Block`.
- Note: commands with `Z:\[AI]` paths in `& '…'` or `*> '…'` fail because of the brackets; for elevated runs use a wrapper outside `[AI]` with `-File` and `Out-File -LiteralPath`.
- Verified: ports 80/5985 closed; readyz private, public and tailnet responding (paused by the owner); `/rescue` 401 without credentials; site 200.
- The owner's `adb` rules in `Z:\[hacking]` (Private) are untouched.
- Disk cleanup: 28.8 GB to the Recycle Bin, then bins emptied with confirmation. Windows had already discarded `vendor/qwen3-tts/models` (6.6 GB, re-downloadable) because of the bin quota. Z: has 287 GB free.
# Audit cycle after Control 1.51.0: game mode with the AI off, owner pause excluded from availability (17 December 2026)

- **Code and files**
  - `check:hygiene`, `check:overlap` and `audit:runtime` are clean (0 vulnerabilities).
  - Unreferenced-file scan: only `.d.ts` declarations and the manual tool `verify-android-profiles.ps1`, both intentional.
- **Fixes**
  - Game mode right after "Spegni AI" answered "busy" (`releaseChat` on a stopped engine). Now, with the engine paused, the GPU is already free and the answer is done.
  - The availability monitor counted an owner-intended pause (readyz 503 "paused") as an outage: a "public entry unavailable" warning and a drop in the SLO. New `skip` option: no sample while the engine is paused. Test added.
- **Measurements**
  - PC RAM: 22 GB available out of 31 (the earlier "20 GB used" included Windows standby cache); project ~0.9 GB.
  - Site: home page ~60 ms, 431 KB of compressed JS/CSS. Control APK 0.7 MB.
  - Web entry bundle 358,101 B (budget 360,000: tight margin); renderer 369,955 B (limit 400 KiB).
- **Pending, awaiting owner approval**
  - Disk (gitignored, regenerable):
    - `vendor/qwen3-tts` 11.7 GB (PyTorch evaluation runtime; only `voices` is used);
    - 1.7B models in `vendor/qwen3-tts-gguf` 9.1 GB;
    - old runtime backups in `vendor/ollama/.ollama-backup-*` 5.75 GB;
    - `release/voice-packs/qwen3-tts-gguf-0.6b-v1` folder 1.5 GB (the tar remains);
    - installer 0.3.50 and `release/win-unpacked`.
  - PC security (admin): IIS (W3SVC, port 80) and WinRM (5985) running and listening on all interfaces; firewall rules "Nexus" and "adb" open on the Public profile too.
- **Verification**: `npm run check` OK; `npm test` 1551 pass, 0 fail.
# Control 1.51.0: RAM saved, split services, timed AI pause, automatic game mode, release history, PC wake-up (17 December 2026)

- **RAM (owner's report)**
  - After the PC reboot ComfyUI was started at boot by the Desktop Bridge and by the server launcher. Idle it held ~4.3 GB of private RAM, ~6 GB of VRAM and ~8 GB of shared GPU memory.
  - Now it starts only when an image is requested (or from Control) and stops after 10 min idle.
  - `run-headless-server.ps1` and `run-presence.ps1` no longer start it; the coordinated stop/restart also stops it.
  - `attachProcessControl` probes ComfyUI: if it is unreachable it counts as "off", not as a failure.
  - Verified live: the boot-started ComfyUI stopped by itself at 22:21.
- **Server start from Control (real bug)**
  - At 22:05 "Riaccendi il server" did nothing: `conhost --headless pwsh`, spawned detached from node, exits 0 without running.
  - Fix: `launchServerTask` removes the stop flag and runs `schtasks /Run /TN "NexusNXS Server"`, falling back to the manager.
  - Live test: ready in 49 s. The Desktop Bridge presence loads the new code only after it restarts.
- **Timed AI pause**
  - `pause({ minutes })`: 60/120/240, saved in `ai-paused.json` with `until`; at expiry `onPauseEnd` calls resume and warm-up.
  - `/api/system/service/plan` accepts `minutes` only for ai-stop; telemetry exposes `aiPausedUntil`.
  - `readSavedAiPause` is shared with the rescue endpoint.
- **Automatic game mode**
  - `load-watch` calls `onAlert`. When a GPU alert names a non-NexusNXS process (not python/ComfyUI), `resourceMonitor.autoGameMode` frees the GPU for 2 h.
  - It never overrides a choice made from Control. The snapshot carries `auto` and `reason`.
- **Images from Control**: a new `images-start` resource action ("Accendi immagini" when off).
- **Release history**: `control-update` returns `history` (last 6 releases: version, date, 12-char hash, 3 notes) and `desktopVersion`. Control shows the "Versioni" card.
- **Rescue and offline**
  - `/rescue/status` reports `aiPaused`/`aiPausedUntil`; `/rescue/start` with `withAi: true` clears the pause.
  - The gate offers "Accendi tutto" or "Solo il server, AI spenta".
- **PC wake-up (Wake-on-LAN)**
  - `wake-target.js` detects the wired card on the default route (no virtual or tunnel adapters, private broadcast only). It is exposed only in console-scope telemetry (`wake`).
  - Control saves it (`WakeOnLan.java`). When the PC is offline and the phone is on Wi-Fi, "Accendi il PC" sends 3 magic packets to UDP port 9, after biometrics.
  - On this PC the Realtek card has "Shutdown Wake-On-Lan" enabled. Not tested from a real power-off: it depends on the BIOS (ErP/Deep Sleep must be off).
- **Control 1.51.0** (versionCode 97)
  - Services in three groups: always on / can be turned off / full stop.
  - Timed pause buttons 1h/2h/4h.
  - Emulator: install OK, offline gate OK, no crash. The server-side screens were not visible because the emulator is not connected to the server.
- **Verification**: `npm run check` OK; `npm test` 1550 pass, 0 fail.
# Control 1.50.0 + desktop 0.3.51: clear security alerts, stronger update channels, online = offline (17 December 2026)

- **Generic notification (owner's report)**
  - "Sicurezza NexusNXS · Nuovo evento critico da verificare" came from the `critical` count of the security log.
  - 46 of the critical events in two days were `availability.degraded` (public entry down while the gate was blocked under load): availability, not security.
  - Fix: `availability.degraded` is now `warning`.
  - Control (`SecurityAlerts.java`): the notification says what happened (power command, pairing cancelled, access denied, extraction blocked…). It ignores events caused by this phone, opens Sistema and expires after 24 h; it is removed when there are no critical events in 24 h.
  - The old critical events stay in the log (a chained journal, never rewritten) and leave the 24 h window by themselves.
- **Control private channel** (`control-update-channel.js`)
  - The real hash of the latest APK is checked before it is even announced (cached by size and mtime); delivery always recomputes it.
  - Cumulative notes for skipped versions, newest first, without duplicates (≤ 5), and `versionsBehind`, shown in the card.
- **Online = offline**
  - The edge copy of the AI app (`.SITE/public/ai-assets`) was still the build of 16/12 22:13, while `dd53e9f` (Nexo) came later.
  - New `.SITE/tests/ai-shell-sync.test.mjs`: the site release fails if the offline copy is not exactly the build the PC serves. It is skipped in CI, where `.AI` is not present.
  - The interface was already the same offline, with send, microphone and voice disabled.
- **Desktop icons**
  - `release/win-unpacked` (the app launched by the Presence and Connectivity tasks) was the 0.3.50 build of 15/12 19:43, from before the new icons (16/12 21:37). The installed 0.3.38 entry has no files left.
  - Quick bar: icons aligned with `Icon.tsx` (non-scaling stroke 2 px, same Lucide paths). Release 0.3.51 rebuilds the package.
- **Publication**
  - `release:public:preview` passed: 1541 tests pass, 0 fail; model gate, smoke, shutdown, soak, installer verified, SBOM 322.
  - Manifest, bundle and package passed. `founder:publish v0.3.51-preview.1`: 9 files verified on GitHub (the owner asked to publish everything).
  - Control 1.50.0: emulator install OK, start in 1.3 s, no crash. Commit `0dc4682`; tag `control-1.50.0` (APK SHA-256 588e54b9e48e…).
  - Site: edge copy already identical (49 assets, entry `index-DywUpRKC.js`); `release:sync --tag=v0.3.51-preview.1`; commit `39f3158`.
    - First `release:prepare`: 119/120, the known Firefox flake (channel error); the same test then passed 5/5.
    - Second prepare: green. Production `aad2e856`; /downloads and /desktop show 0.3.51.
  - The first `promote` stopped at the AI health gate: the owner had paused the AI engine from Control (18:50) and then allowed it to be turned back on.
  - Coordinated restart: ready in 52 s, private and public readyz "ready", only the reviewed Ollama warning.
- **AI pause persisted (owner said yes)**
  - `ManagedOllamaRuntime` saves the pause in `.nexus-data/runtime/ai-paused.json` (`pausedAt`). It survives server, watchdog and update restarts, not a PC reboot: a pause older than the Windows boot time is dropped.
  - Turning the engine back on from Control removes the file.
  - New test in `managed-ollama-runtime.test.js`; npm test 1542 pass, 0 fail.
  - Live check found and fixed two side effects (`335d534`):
    - the coordinated restart waited 6 minutes because readyz never reached "ready": `manage-headless-server-task.ps1` now reads "paused" as a started server;
    - while paused, warm-up logged a warning every minute: it now stops with one info line, and turning the engine on from Control warms it up.
  - Final live check: paused restart done in 7 s ("Server pronto, motore AI spento dal proprietario"); resumed restart ready in 31 s, private and public readyz "ready". npm test 1543 pass, 0 fail.
  - Stopped my own orphaned `Z:\NexusNXS-Runtime\ollama.exe serve` on port 11435, started at 19:48 by the release pipeline (`ai:provision`).
- **Open:** the site's release gate stops `promote` while the engine is paused.

# Control 1.49.0: AI buttons by state, "PC busy" profile, 24 h temperatures, one-tap update (17 December 2026)

- **AI buttons by state (owner's request)**
  - `AiPower.java` derives the engine state from live telemetry: `nexusService.aiReady/aiPaused` and `runtime.phase`.
  - Rules: on → Spegni and Riavvia; off → Accendi only; starting (`warming`) → Spegni only; not ready or blocked → Spegni and Riavvia; unknown → nothing.
  - After a command every button stays off until the state really changes (at most 45 s).
  - In Servizi the three buttons are always in place and greyed out when unavailable; the explanation fades with the state.
  - The Panoramica quick command follows the same rules.
- **"PC busy" profile:** new module `src/remote/busy-host.js`.
  - Measures the CPU with `os.cpus()` every 5 s. Hysteresis: enters at ≥ 90% for 1 min, leaves below 70% for 1 min.
  - On entry it reads the heaviest process (Get-Counter). NexusNXS's own processes (ollama, electron, grype…) never count as a busy PC.
  - While busy, `scheduleIdleTask` (voice, indexing, snapshot) waits up to 30 min. The chat stays available.
  - Telemetry `hostBusy` is console-scope only. Control shows "PC occupato · rpf" in Panoramica and the "Profilo PC" row in Sistema.
- **24 h temperatures**
  - `ResourceMonitor.sample()` also records `cpuC`/`gpuC`, through `sharedSensorSampler().next()`: one sampler per process, shared with live telemetry.
  - Control Risorse shows a 20–100 °C chart with the peaks. The history signature now includes the last timestamp, so a full 24 h history keeps redrawing.
- **One-tap update**
  - "Aggiorna ora" action on the notification (`nexusnxs-control://open/update/install`) → `ControlUpdater.checkAndInstall()`. It installs only after the server confirms the version, with the same SHA-256 and signature checks as before.
  - In the background the job fetches the notes (`/api/console/control-update`, bearer as for events) and expands the notification with BigText. The lock screen stays generic and server events stay opaque.
- **Checks:** new tests `busy-host`, `resource-monitor`, `windows-sensor-sampler` (`next()`) and contract tests in `control-command-center`.

# Control 1.48.0: CPU temperature via HWiNFO (17 December 2026)

- **What the PC provides**
  - On the Ryzen 7 9800X3D Windows exposes no temperature: no `ThermalZoneInformation` and `MSAcpi_ThermalZoneTemperature` "Not supported".
  - The real reading needs a driver. HWiNFO64 is already installed but not running; it has its own driver and, with "Shared Memory Support", publishes its sensors in `Global\HWiNFO_SENS_SM2`.
- **Implementation:** the sampler reads that memory read-only through the shared `NexusThermal` type (along with the GPU temperature).
  - Priority: `CPU (Tctl/Tdie)`, then `CPU Die (average)`, `CPU Package`, `Core Temperatures (avg)`.
  - HWiNFO closed means `cpuTemperatureC: null`: no row and no fake zero.
  - No new drivers installed.
- **In Control**
  - Degrees under the CPU and GPU rings.
  - A "Temperatura CPU" row in System.
  - "CPU molto calda" from 90 °C (Tjmax 95 °C).
- **Checks**
  - A real Windows test compiles the C# code, builds an HWiNFO SM2 memory with three readings and verifies 61.25 °C (Tctl/Tdie) and -1 when it is absent.
  - `npm test` 1530 passed, 0 failed (2 skipped); check 0.
  - Emulator: 1.48.0 installs and starts with no crashes (4.3 s right after the emulator booted).
  - Live: GPU 41 °C, CPU null (HWiNFO closed), as expected.
- **Cost:** the first sample now arrives ~5 s after the sampler starts (C# compile with System.Core), then one per second.
- **Deploy blocked by external load (open)**
  - Coordinated restart at 11:30: the server starts (gateway ok) but the AI stays in "warming".
  - Cause: from 11:22 a process `rpf.exe` (path unreadable without admin rights, not started by Claude) keeps ~14.5 of 16 threads busy, CPU at 100%.
  - The runtime gate checks time out:
    - `OLLAMA_SIGNATURE_CHECK_FAILED` (the signature checked by hand is **Valid**, Ollama Inc.);
    - then `OLLAMA_SECURITY_SCAN_FAILED` after 5 min.
  - The gate is doing its job and was not weakened.
  - The server retries on its own every minute; maintenance flag removed.
  - When the CPU frees up, check private and public readyz.
  - The owner confirmed `rpf.exe` is their own workload: leave it running.
  - **Fix (`auditOllamaRuntimeAsync`):** a step killed only by the timeout (`killed`/`ETIMEDOUT`, not a cancellation) is retried **once** with 4× the margin. That gives signature 60 s, version 40 s, Grype 20 min.
  - Still fail-closed: a real negative result is never retried, two timeouts in a row still block, and no runtime is admitted without passing every step.
  - Tests in `tests/ollama-runtime-security.test.js`; `npm test` 1531 passed, 0 failed (2 skipped); check 0.
  - **Verified live:**
    - restart at 12:24 with the CPU at 100%; `signature-slow-retry` passed (20.6 s);
    - full admission at 12:50;
    - two model warm-ups timed out while the load lasted;
    - once the load dropped (CPU 17%), qwen3:14b was ready at 13:00, with private and public readyz `ready`.
  - Server for Control 1.48.0 (CPU temperature, VRAM saver) active.
- **To make it work:** HWiNFO64 open in the background with "Shared Memory Support" on. The free version keeps shared memory for 12 h at a time; I did not change the owner's settings or autostart.

# Control 1.47.0: GPU temperature, a real minute of charts, VRAM saver, reset notifications (17 December 2026)

- **GPU temperature**
  - The persistent sampler reads it the way Task Manager does (`D3DKMTQueryAdapterInfo`, adapter performance data, read only). It compiles once when the sampler starts (~0.5 s) and reports the hottest card.
  - Measured live: RX 9070 XT at 37–38 °C at idle.
  - If the driver doesn't expose it, it is `null`: the row doesn't appear and there is never a fake zero.
  - In Control:
    - under the GPU ring in Overview;
    - a "Temperatura GPU" row in System;
    - from 88 °C the summary turns into "GPU molto calda".
- **"Ultimo minuto" charts**
  - Before: 20 values, about 20 seconds, starting from zero every time the dashboard was rebuilt.
  - Now: 60 values (one per second), with the history in `MetricHistory`, which survives rebuilds and double streams; a minimum spacing of 900 ms.
  - New "RETE" row with automatic scale.
- **VRAM saver** (Services › Server resources: Mai / 30 min / 1 h / 3 h)
  - Past the threshold with no real requests, keep-warm stops refreshing the model and frees the VRAM once.
  - Only chat and streaming count as use (`aiRuntime.subscribeActivity`); keep-warm goes through `preloadModel` and does not count.
  - The next message reloads the model as before.
  - The choice is saved in `resource-settings.json` and survives restarts. Default "Mai" (behaviour unchanged).
  - Game mode always wins.
- **Reset notifications**
  - An "Azzera" button in "Oggi sul server" clears today's diary and removes Control's informational notifications from the shade (responses, devices, security, load, update, operational alerts).
  - A pending consent stays: it is an open request.
  - The shade notifications already used fixed IDs; what kept growing was the diary (up to 40 per day).
- **Checks**
  - `npm test` 1529 passed, 0 failed (2 skipped); `npm run check` 0.
  - Emulator: 1.47.0 (versionCode 93) installs and starts in 1.7 s with no crashes.
  - Not verified: the dashboard with real data on the emulator (no private network).
- **Deploy:** coordinated restart at 10:28 (flag, restart, readyz ready, flag removed); private and public readyz 200.
- **Qwen4 downloaded, NOT measured yet (deliberate)**
  - `hf.co/bartowski/Qwen4-35B-A3B-GGUF:Q3_K_M`: arch `qwen4exp`, 256 experts (8 active), 3B active, but 56.4B total parameters and **28.5 GB**. It doesn't fit in the 16 GB VRAM: ≥12 GB would go to RAM (31 GB total, 19 free with the service running).
  - Loading it next to the service (qwen3:14b in VRAM, keep-warm active) would repeat this morning's incident.
  - Plan: measure it only inside an isolated window — Game mode from Control (2 h, frees the GPU and suspends keep-warm), dedicated 11435 runtime, quick + deep evaluation, tok/s and memory.
  - Expected: even if it scores well, as the default it would take all the VRAM plus RAM and conflict with the image generator, so qwen3:14b likely stays.
  - The dedicated runtime was stopped after the download.

# Accurate, lighter Control sensors; download incident (17 December 2026)

- **Sensors before**
  - Every telemetry read (each second with the dashboard open) started a new `powershell.exe` (~1 s) and read the formatted counters (~3.6 s for the GPU): a heavy process always running, values every ~5 s.
  - GPU = sum of every engine, too high.
  - Disk = `_Total` PercentDiskTime, measured **0%** while D: was 45% busy.
- **Now (`src/remote/windows-sensor-sampler.js`)**
  - One persistent PowerShell reads the **raw** counters (~200 ms, language independent) every second and computes the differences itself:
    - GPU = busiest engine (processes summed per engine, as in Task Manager);
    - disk = busiest drive (100 − idle);
    - network = bytes/s.
  - It starts with the first reading, publishes nothing until the first real difference, and closes itself after 30 s without reads (unref, killed when the process exits).
  - GPU names, drives, disk health and version: read once a minute (on error the last good values stay, retry after 15 s).
  - Verified live: generating with qwen3:14b the GPU reads 93–94% and drops back to 1% when it ends; D: 45% vs 44% from Windows.
  - Tests: `tests/windows-sensor-sampler.test.js`.
- **Incident (my fault)**
  - The Qwen4 download (30 GB, 16 parallel parts) went through the **service runtime**: `/api/version` answered in 2–9 s, readyz not ready for 3 checks, and the watchdog ran a coordinated restart at 08:19.
  - Service offline ~2 minutes; ready again at 08:23 (private and public readyz 200).
  - The restart loaded the code above (separate AI flows + sensors) with no new errors in the log.
  - **Rule:** model downloads only on the dedicated 11435 runtime with `NEXUS_OLLAMA_MODELS=D:\NexusNXS\ollama-models`. The download was resumed that way.
- **Measurement corrected:** qwen3:14b on the clean service runtime generates at **59 tok/s**. The 12 tok/s in the Gemma comparison was skewed by contention between two runtimes (service + evaluation on the same GPU). Speeds will be measured again under clean conditions with Qwen4.

# Two separate flows: AI engine and Control's link to the PC — Control 1.46.0 (17 December 2026)

Owner request: «separare i due flussi… se spengo il flusso AI mi si spegne anche l'app e non posso spegnere il PC o fare altro».

- **Before:** "Arresta server" closed the whole Core. Control lost the link and was left with only the offline gate and the rescue (restart) on the Bridge.
- **Now** the AI engine has its own flow, and the Core stays on with Control's link (power, apps, files, resources).
- **Server**
  - `SERVICE_ACTIONS` in the gateway: `stop` (unchanged), `ai-stop`, `ai-start`, `ai-restart`. Same signed ticket and device proof; one receipt per action.
  - The `service` route limit went from 4 to 8: switching off and on again is 4 requests.
  - `ManagedOllamaRuntime.pause()` / `resume()`:
    - `paused` blocks `start()` and `ensureHealthy()` (reason `runtime-paused`), so self-repair does not turn the engine back on;
    - the pause lives **only in memory**: a server restart brings the AI back on, with no stuck state forgotten;
    - an external runtime is never stopped.
  - `readinessProvider` → `{ ready:false, status:'paused' }`; `/readyz` answers 503 `{status:'paused'}`.
  - `server-watchdog.ps1` treats `paused` as healthy (no restart). `server-console.ps1` shows "AI IN PAUSA".
  - Keep-warm does not wake a paused engine.
  - Guest and Control chats get a clear message: "L'AI è in pausa…".
  - `nexusService.aiPaused` and the `paused` phase in telemetry.
- **Control 1.46.0 (versionCode 92)**
  - New `ServiceControls` interface, implemented by `PowerConfirmations`.
  - Services gets a "Motore AI" card:
    - on → **Spegni AI** / **Riavvia AI**, with the emblem confirmation and phone unlock;
    - off → **Accendi AI**, immediate;
    - the buttons rebuild with an animation when the live telemetry state changes.
  - "Arresta server" stays apart, with a note: it stops Control's link too.
  - The 4th quick command in Overview is now Spegni AI / Accendi AI.
  - After an AI command Control goes back to the dashboard and never enters the offline gate.
- **Site:** `/api/status` has `paused`; the home shows "NexusNXS AI è in pausa"; on /status the AI row reads "In pausa" and the tunnel row "Raggiungibile".
- **Tests:** gateway (ai-stop with ticket, `paused` readyz and message), runtime pause/resume, Control (two separate flows, no offline gate after an AI command), site `status-paused.test.mjs`.
- **Not verifiable here:** the full button press from the phone. The command needs the device's hardware key, and the emulator does not reach the private network. Coordinated restart for activation: see the next entry.

# Gemma 4 measured against qwen3:14b: qwen3:14b stays (17 December 2026)

- Runtime: dedicated evaluation runtime 127.0.0.1:11435.
  - Gotchas: started with `.toolchains` on PATH (Grype) and `NEXUS_OLLAMA_MODELS=D:\NexusNXS\ollama-models`. Without that variable it reads `Z:\NexusNXS-Models`, which does not have the models pulled by the service: the service library is set in `.nexus-data/runtime/model-library.json`.
  - VRAM freed from the service during the measurement (keep_alive 0), then qwen3:14b reloaded (11.1 GB) and readyz 200.
- Quick (`qa-artifacts/local-model-evaluation-gemma4.json`):
  - gemma4:26b-a4b-it-qat 18/18;
  - qwen3:14b 17/18 (fails prompt-injection).
- Deep (`…-gemma4-deep.json`):
  - **qwen3:14b 17/18 (94%)**, fails code;
  - gemma4 15/18 (83%), fails **Italian**, contradiction and prompt-injection.
- Speed (num_ctx 8192, no thinking):
  - gemma4 32.8 tok/s generation, 118 tok/s prompt, VRAM 13.6/14.1 GB;
  - qwen3:14b 12.0 tok/s, 162 tok/s, 9.8 GB.
- Decision: default unchanged (quality and Italian come first). Gemma 4 stays installed as a candidate for a future "fast" mode, not wired in.
- Qwen4-35B-A3B Q3_K_M: download in progress in a separate process (log `scratchpad\pull-qwen4c.log`, 6% at the moment of writing). To measure with the same procedure once complete; it enters service only if it beats qwen3:14b on deep and Italian.

# Control 1.45.1 checked on the emulator; model download authorized (16 December 2026)

- **Emulator (owner's standing rule: always test Control on the emulator)**
  - AVD `NexusControl_Pixel9_API36`, swiftshader (no VRAM), WHPX available.
  - The first boot hung (qemu at 192 MB, no adb): restarted cold with `-no-snapshot`, booted in 33 s.
  - Rapid `wm size` changes crash the emulator's software renderer ("bad color buffer handle"). It is an emulator problem, not the app's: test rotations with `user_rotation`.
- **Bug found and fixed (1.45.1, versionCode 91)**
  - In landscape the offline gate stacked the ring (212 dp) and texts/buttons (~450 dp in total in ~410 dp of height), so Retry ended up below the edge.
  - Now in landscape (width > height and height < 560 dp) the ring is on the left (height ≤ screen − 96 dp) and a column on the right.
  - `relayout()` from `onConfigurationChanged` redraws the gate on rotation (the key includes the orientation) and restarts the countdown line, which stayed empty after the redraw.
  - Verified on the emulator: portrait, landscape, small screen 720×1280; after two rotations the texts are all present (uiautomator); crash log empty.
  - Not observable on the emulator: inner screens (no private network; the gate is correct).
  - The Android visual matrix captures all 5 formats, but its frame budget fails with "insufficient gfxinfo metrics": the offline screen is almost static and rendering is software. It is not a jerk in the app.
- 1.45.1 archived (SHA-256 `de4358e2…`), tag `control-1.45.1` pushed, on the update channel. npm test 1525: 1523 pass, 0 fail.
- **Model (owner's authorization in chat on 16/12: "scarica pure il modello migliore")**
  - Unsloth Qwen4 (UD-Q3_K_XL) is published only as shards: Ollama 0.40.22 refuses them ("sharded GGUF not supported").
  - Official `qwen4:35b-a3b` is 37 GB: it does not fit in 16 GB VRAM + ~16 GB of free RAM.
  - Chosen:
    - **gemma4:26b-a4b-it-qat** (official, 16 GB), downloading;
    - **hf.co/bartowski/Qwen4-35B-A3B-GGUF:Q3_K_M** (single file, 29.7 GB, 36% of it `per_layer_token_embd`), paused at 0.5 GB to finish Gemma first; Ollama resumes from the partial download.
  - Connection ~6 MB/s.
  - `scripts/pull-local-model.js` now shows progress for the whole model (it used to print the percentage of the current layer: "95%" was the 1.19 GB layer).
  - Admission: `npm run ai:evaluate:gate` (≥ 80%) + tok/s + VRAM/RAM, against qwen3:14b. The model enters service only if it beats it.

# Smooth Nexo: physical springs, a float that never restarts (16 December 2026)

Owner's request: avatar without jerks, smooth and natural.

**Causes found**
- The eyes jumped between targets with a 120 ms linear transition, which felt mechanical.
- The drag tilt was computed event by event (noisy) on a 120 ms transition that restarted every time, which caused the shaking.
- Every pointer move during a drag re-rendered the whole React component.
- The tilt snapped back to 0 on release.
- The body was remounted on every tap or landing (`key={pulse.n}`), so the float, the mood animation, the ring and the nebula restarted from the beginning.
- The float lived on the same element as the mood animations: every mood change reset it, jumping by up to 6 px.

**Fixes**
- New `web/src/companion-springs.ts`, physics with springs:
  - EYE: 190/.78;
  - FOLLOW: 620/.92;
  - SWAY: 150/.5;
  - substeps of 1/120 s, a slow frame is capped at 64 ms;
  - one rAF loop, active only while something is moving; values jump straight to the target with reduced motion.
- `Companion.tsx`:
  - the gaze sets spring targets;
  - during a drag, `left`/`top` are written directly to the node (no per-frame React render);
  - the tilt comes from the real velocity, capped at ±18°;
  - on release, `settleAt` sets `data-settling` first so the last stretch glides;
  - the pulse restarts by removing and setting the attribute again on `.companion-pulse`, with no remount.
- CSS layers:
  - `.companion-float` floats continuously, with depth `--float-depth` (an `@property`, transitioned over 1.4 s; sleep = 2.5 px, which replaces the old switch to a 7 s animation);
  - the mood animation stays on `.companion-body`;
  - `.companion-pulse` handles spin and landing;
  - `.companion-tilt`: `transform` = spring, `rotate` = `--lean` with a transition;
  - settling takes 560 ms, and its timer was raised to 620 ms so the transition is never cut short.
- Also: window controls stroke 1.5 → 1.75 (same as the other small icons).

**Checks**
- `tests/companion-springs.test.js` (3 tests): gaze with no jump and at most 10% overshoot; pendulum with 1–4 visible swings and a stop at 0; slow frame stays stable; lean ±18°.
- npm test: 1525 tests, 1523 pass, 0 fail; check 0; build:web 0 (entry 358.10 kB).
- Browser, on a real drag:
  - follow decelerating to a stop in about 300 ms, no snapping;
  - the spin plays while the float continues, without restarting;
  - the pulse attribute clears itself at the end.

# Control 1.45.0 with bold icons, Nexo reads along, recommended Qwen4 quantization (16 December 2026)

- **Control 1.45.0 (versionCode 90)**
  - Material Symbols Rounded regenerated at **weight 600** from the official pinned source (`config/android-symbols.json`, new `weight` field validated by `generate-android-symbols.js`).
    - 18 vectors; SHA-256 of path and SVG updated; license unchanged.
    - `--check` OK.
  - Nexus symbol stroke 1.35 → 1.7.
  - Shortcuts at 2.
  - WhatsNew notes updated.
  - APK built with the usual certificate, SHA-256 `C8E8E8EA…6587C`.
  - Not verified on a device: ADB is unavailable; the owner updates from the app's channel.
- **Nexo reads along** (`Companion.tsx`):
  - when you scroll a long answer (`.stage > .scroll` taller than 2× the view), the gaze runs across three lines left → right, with the `nexo-read` act;
  - only when calm, at most once every 9 s, never with reduced motion;
  - browser: act `read` and animation `nexo-read` triggered. The eye movement was not observable because the hidden pane suspends rAF; it uses the same gaze mechanism as `look`/`star`.
- **Model, update after the owner's note on the quantizations** (Unsloth guide, 8/12; HF unsloth/Qwen4-35B-A3B-GGUF).
  - The download sizes include the "engram" (the 20B n-gram table, a separate shard). llama.cpp reads the engram from SSD on demand (`-ot per_layer_token_embd=CPU --load-mode mmap --lazy-mode on`), so the core in memory is much smaller than the file.
  - Unsloth for a 16 GB RX 9070 XT: **UD-Q3_K_XL** (30.9 GB download) — accuracy 94.0% vs 95.3% BF16, mean KLD 0.057, RULER 1.000 up to 128K.
    - UD-IQ4_XS (32 GB): 95.2%, KLD 0.053; better by a hair, but with less room for context in VRAM.
    - 1–2 bit: clear degradation (IQ1_S 89.6%, tool calling −5.2).
  - **Recommendation: Qwen4-35B-A3B UD-Q3_K_XL**, which beats Gemma 4 26B and qwen3:14b by a wide margin.
  - **Runtime constraint**: the engram/mmap-lazy, `--moe-cache-mib` and MTP optimizations are in llama.cpp (support from ggml-org/llama.cpp#33626). For Ollama 0.40.22 on Windows, lazy engram handling is not documented (the release notes mention PLE staging only for MLX/Apple).
  - The best path therefore needs llama-server from an official tagged release (Vulkan, Sigstore provenance verified), admitted through the native gate.
  - This is a runtime migration that needs the owner's approval, together with the download and the measured A/B (quality, tok/s, VRAM/RAM peak, TTFT).
  - Fine-tuning (owner's future request): Unsloth supports QLoRA on Qwen4; on AMD Windows it needs to be checked (ROCm/WSL).

# Nexo without overlapping motion, sharp bold icons (16 December 2026)

- Nexo CSS: 4 scattered blocks (half inside `@layer motion`, half unlayered) merged into one layered block (`styles.css`, 20 lines fewer).
  - Each layer animates only its own properties:
    - `.companion`: position, arrival, yield;
    - `.companion-tilt`: `--tilt` from drag + `--lean` from mood;
    - `.companion-act`: idle acts;
    - `.companion-body`: float and mood;
    - `svg`: tap pulses.
  - Fixed conflicts:
    - the slow breathing while asleep was lost (the unlayered shorthand overrode it);
    - in listening, waiting and wave, the mood tilt cancelled the drag tilt;
    - the drag did not pause the "waiting" animation;
    - the landing was cancelled by moods;
    - the arrival with `fill: both` blocked the fade when yielding (now `backwards`);
    - the `scale` transition of the blink was lost (now merged with rx/ry/translate/opacity);
    - duplicate rules ("done" eyes, settling+yield) and the dead `@media (max-width: 839px)` rule.
  - Dead keyframes `companion-blink` and `shell-drop` removed.
- Nexo JS (`Companion.tsx`):
  - spin and landing are one "pulse" (`data-pulse` on the SVG). Before, a tap after any drag never spun; verified in the browser: drag → `land`, tap → `spin`;
  - the blink only sets a DOM attribute and no longer re-renders the component;
  - the position and yield checks are one loop (700 ms, skipped while the tab is hidden; before there were two loops);
  - the bubble moves below Nexo near the top edge (`data-bubble="below"`).
- Icons (`Icon.tsx`, shared by web and desktop):
  - stroke with a fixed on-screen width (`vector-effect: non-scaling-stroke`): 2 px from 16 px up (1.75 below), instead of 1.75 scaled (e.g. 1.24 px at 17 px, blurry);
  - odd sizes go to the next even size;
  - the Chat/Code switch is now at 18 px;
  - `.bubble .icon` 15 → 16 px.
  - Site: same rule on `svg.lucide`, odd sizes made even.
  - Control: shortcuts at 2 (they ship with the next Control build).
  - Not done: the in-app Control glyphs (filled `NexusSymbolPaths`, generated and signed offline) need regenerating with a heavier weight; that is a separate job.
- Checked:
  - `npm run check` 0;
  - `build:web` 0 (web entry 358.10 kB < 360);
  - `npm test` 1520 passed, 0 failed, 2 skipped;
  - browser: icon `stroke-width: 2px` + `non-scaling-stroke`, Nexo greeting with `--lean`, eye transitions `scale, rx, ry, translate, opacity`, pulses `land`/`spin`.

# Model scouting: Qwen4-35B-A3B (16 December 2026, nothing downloaded)

- Official sources (HF Qwen/Qwen4-35B-A3B, ollama.com/library/qwen4):
  - MoE with 35B total and 3B active per token, plus a 20B n-gram table and 2B MTP (BF16 safetensors of about 57B);
  - Apache-2.0; native 1M context; vision, tools and thinking (reasoning_effort off/low/high/xhigh);
  - released 4/12/2026.
- Qwen benchmarks (self-reported, published as an image only): ahead of the dense Qwen3.8-27B on 10 of 12. Artificial Analysis: Intelligence Index ~25, first among open 4–40B models, but very verbose.
- On this PC (RX 9070 XT 16 GB, 31.2 GiB RAM): the smallest official build is `qwen4:35b-a3b` Q4_K_M at 37 GB, which does not fit in VRAM.
  - It would only run with experts offloaded to system RAM: about 21–23 GB in RAM on top of Windows and the server, a tight margin. Speed is unmeasured.
  - Unofficial community builds of about 16 GB (IQ3_S) exist; they are not eligible without verification.
- Ollama 0.40.22 already in use is ≥ 0.40.21, which sources give as the minimum version for `qwen4_moe` (not confirmed in the official notes).
- Recommended sampling: thinking T=1.0/top_p 0.95/top_k 20; non-thinking T=0.7/top_p 0.8/top_k 20/presence 1.5.
- Status: candidate to replace qwen3:14b only after the owner authorizes the download (37 GB) and a measured A/B on `config/evals/nexusnxs-agent-v1.json` (quality, tok/s, RAM peak, time to first token).
- Full scouting for this hardware. Measured: Ryzen 7 9800X3D, 2×16 GB DDR5-6000 (about 90 GB/s theoretical), 16.4 GB of RAM free with services running.
  - **Gemma 4 26B-A4B QAT** (`gemma4:26b-a4b-it-qat`, 16 GB, official Google, 25.2B total / 3.8B active, 256K context, vision and tools):
    - the only modern candidate that almost entirely fits in VRAM;
    - official card: MMLU Pro 82.6, GPQA 82.3, LiveCodeBench v6 77.1;
    - already supported on PC by Ollama (v0.40.20 improvements);
    - **first A/B candidate**.
  - **Qwen4-35B-A3B** (37 GB): the strongest (AA Progress Index 301–305, the highest in the 4–40B class).
    - About 21–23 GB would sit in RAM, more than is free → risk of paging.
    - Ollama 0.40.21 added it; the official notes do not state the platform.
    - Becomes the main choice with 64 GB of RAM or an official build ≤ 24 GB.
  - **Inkling 2 Mini** (Thinking Machines, 26B / 5.4B active, 19–20 GB, AA Intelligence 20, Progress 300): **not usable on PC**. Ollama v0.40.17: "supported on Apple silicon only… PC support will follow". Later notes up to 0.40.23-rc2 are MLX/Metal only. Check again at the next Ollama stable release.
  - Excluded:
    - Qwen3.8-27B dense: about 17 GB, and a dense model offloaded to RAM is slow;
    - Mistral Small 24B: does not fit;
    - gpt-oss-20b: fast but from 2025, behind Gemma 4.
  - Proposed plan, after the owner authorizes the download:
    1. pull `gemma4:26b-a4b-it-qat`;
    2. measured A/B against qwen3:14b (eval agent, tok/s, TTFT, VRAM/RAM peak, Italian quality);
    3. switch the default only if every metric holds;
    4. qwen3:14b stays as a fallback.

# Web: «Chiedi a NexusNXS» from the site (#ask=), diagnostics reachable (16 December 2026)

- `web/src/App.tsx`: on load, `#ask=<text>` (fragment only, never sent to the server; at most 2000 characters) prefills the composer without sending, then the fragment is removed with `history.replaceState`. It also reacts to `hashchange`; both cases were checked in the browser (fresh load and fragment change: prefilled, focused, not sent, fragment removed). The site's quick search uses it as its last result.
- `package.json`: `voice:profile:stt` and `verify:memory-editor` now expose two working diagnostics that no script referenced. All their dependencies exist. Dead-code scan of `src`, `web/src` and `scripts`: 0 unused exports, no orphan modules.
- Checked:
  - `npm run check` (hygiene: 990 files; overlap: 285 sources);
  - `build:web`: entry 357.89 kB;
  - `npm test`: 1522 tests, 1520 pass, 0 fail, 2 skipped, including the new contract test for `#ask=`.
- Next: coordinated restart for the new web-dist, then `sync-ai-shell` on the site.
## Control 1.44.0: Ask from notification, AI Shield, semantic search on the web (16 December 2026)

- **Ask NexusNXS from the notification (Control)**
  - Typed text only, via `RemoteInput`; answering requires unlock (`setAuthenticationRequired`); content is private on the lock screen.
  - Internal receiver `AskReceiver`, not exported, plus a non-persistent job (`ControlAsk.JOB_ID` on the existing JobService).
  - New `/api/console/ask` endpoint: console scope, ≤ 2000 characters, fast mode, no attachments, 12/min, one conversation per device ("Da Control: …").
    - Context is the last 12 turns; full history is kept.
    - The event log records the length only.
  - Entry point: the "Chiedi a NexusNXS dalla notifica" button in Overview › Quick actions.
- **AI Shield in Overview**
  - Shows protected / exception (days, 30-day bar) / blocked, Ollama version, "local connections only" and the count of waived advisories.
  - The server adds `securityExceptions.runtime` (last admission). The gateway filters it: version must be numeric, counts and booleans only.
- **Semantic search on the web**
  - `/api/guest/search/embed`: guest session, 1–16 texts ≤ 2000 characters, 40/min and 600/day per installation, at most 2 at a time, texts not stored.
  - Uses the same local `qwen3-embedding:0.6b` model as the desktop. `SearchDialog` uses it when there is no desktop bridge.
- Checks:
  - npm test 1521, 1519 pass, 0 fail; UI 44/44 (15 resolutions); check, overlap, smoke, security gate/asvs/regression and publication OK.
  - Web entry 357.68 kB, under the 360 kB budget. APK 1.44.0 (versionCode 89) built.
  - Not verified on a device: the emulator is unavailable and ADB is not connected.

## AI back online: 30-day exception accepted by the owner (16 December 2026)

- Owner decision in chat: a 30-day exception to use the AI until a corrected official Ollama is released.
- Gate (`src/ai/ollama-runtime-security.js`): new exception type `owner-accepted-loopback`.
  - The ordinary rule is unchanged: the vulnerable package must be absent from the binary.
  - The new type always requires: a High advisory (never Critical), the exact SHA-256 of the binary, a written approval dated no later than the review, at most 30 days, and a runtime listening on loopback.
  - With a host of 0.0.0.0 or an empty host it stays blocked.
- `config/ollama-reviewed-exceptions.json` holds 5 entries:
  - GO-2026-7051 and GO-2026-7052 on x/net v0.63.0;
  - GO-2026-7051, GO-2026-7052 and GO-2026-7037 on stdlib go1.26.11;
  - binary `617acbf6…d00f` (Ollama 0.40.22, signed Ollama Inc.); expiry 15/01/2027.
- Real audit: 127.0.0.1 admitted (0 blocking, 5 waived); 0.0.0.0 blocked.
- Coordinated restart: server ready in 35 s, readyz 200 locally and on ai.nexusnxs.com. Real fast-mode guest response in 0.3 s and correct.
- Site promoted: version c6c6d1f2, 13 routes verified.
- Suite: 1517 tests, 1515 pass, 0 fail; check and security gate/asvs/regression OK.
- Exit plan: the exception expires on 15/01/2027. As soon as an official Ollama compiled with Go ≥ 1.26.12 and x/net ≥ 0.64.0 is released, it gets installed. The hash changes, so the exception stops applying on its own. Then empty the file and update the repository policy test. Control warns 7 days before expiry (`reviewedExceptionStatus`).

## Electron 43.9.2; status of the AI runtime (16 December 2026)

- Owner authorization in chat: stop the presence and update Electron.
  - The lock on `node_modules/electron` was held not only by the presence (`Desktop Bridge` task → `start-electron.js --presence`) but also by the headless server (Electron in session 0, PID 19384, found with Restart Manager).
  - Coordinated sequence: maintenance.flag → `manage-headless-server-task -Action stop` → `npm install --save-exact electron@43.9.2` → `-Action start` (exit 1 expected: readyz 503 because of the Ollama gate; healthz 200) → flag removed → `Start-ScheduledTask 'NexusNXS Desktop Bridge'` (presence back on).
- Checks with 43.9.2:
  - npm test 1515 tests, 1513 pass, 0 fail; check, smoke, security:gate OK; npm audit 0;
  - desktop motion (Chromium 150): core at rest p99 4.4 ms; sheets and send max 29 ms; 0 long tasks.
- AI runtime: still blocked.
  - The latest stable Ollama is 0.40.22; 0.40.23-rc2 and `main` still declare Go 1.26.11 and x/net 0.63.0.
  - `config/ollama-reviewed-exceptions.json` allows an exception only if the vulnerable package is not compiled into the binary: net/http is, so no exception is possible under the current policy.
  - The llama.cpp alternative (Sigstore provenance verified in October) is not admitted: quality 75/100 below the 80% gate, and native admission is incomplete.
  - Decision left to the owner.

## Full check: performance, updates, Control 1.43.2 (16 December 2026)

- Measured performance:
  - check:startup OK (renderer bundle 369,201 B, below the limit);
  - load:gateway: p95 282 ms, back-pressure working (7/20 served, 13 rejected in an orderly way, queue 5);
  - real Electron 43.8.3 desktop (Chromium 150, 240 Hz): core at rest p99 4.3 / max 4.9 ms; conversation switch max 16.5 ms; first sheet 33 ms; send 29 ms; 0 long tasks.
- Headless Chrome 159 (`measure-ui-motion`): single frames of 70–100 ms at the first palette opening and at the first send.
  - Same result with the source of the previous commit, without blur/filter/shadows/masks/gradients/animations, with the core hidden and with a persistent profile.
  - The trace points to the Chrome GPU process (`RasterDecoderImpl::DoEndRasterCHROMIUM::Flush` 65–98 ms, `FinishPaintRenderPass` 55 ms) while the GPU is idle (VRAM 1.6 GB).
  - Conclusion: cost of Chrome 159 headless + AMD driver, not of the page. The desktop app does not reproduce it. Chunks are preloaded at idle and the GPU warm-up was already in place.
- Control 1.43.2 (versionCode 88): androidx.activity 1.10.1 → 1.13.0, androidx.core 1.16.0 → 1.18.0, AGP 9.2.1 → 9.5.3.
  - Core 1.19.1 not adopted: it requires compileSdk 37 (Android 37 platform not installed).
  - Build + lint OK. The emulator did not start (blocked by the crashpad dialog after a forced stop), so there is no on-device check: verify on the phone.
- Open items for the owner:
  - Electron 43.9.2 (patch) blocked by the `--presence` process (PID 23880) using node_modules/electron;
  - Control is signed with the Android debug key (Preview variant): switching to a release key needs a one-time reinstall;
  - tailscale:policy:gate without `config/tailscale-grants.local`;
  - site candidate 217e2b68 waiting for the AI health gate;
  - React 19.3 out (entry 388 kB > 360 kB).

## Seasonal themes, conversation page, ready resources, label-in-name; Control 1.43.1 (16 December 2026)

- Owner report: in Control the server resources in Services "load after a while".
  - Phone cause: the panel read only with the section visible, on a 6 s cycle, so opening Services waited up to 6 s.
  - Server cause: every expired read of the GPU counters waited for a PowerShell process (1–2 s).
  - Fix, phone side: first read as soon as the panel exists (even with the section hidden), immediate read on every section change, a placeholder while the first read runs.
  - Fix, server side: `ResourceMonitor.gpu()` returns the last value (within 60 s) and renews it in the background; beyond 60 s it waits.
  - Control 1.43.1, versionCode 87.
- Web/desktop:
  - new "Stagioni" accent: winter ice, spring aurora, summer sun, autumn nebula; holidays (20 Dec – 6 Jan) are a full aurora;
  - the core slowly drifts between two colours (36 s period) and stays still with reduced motion and in the QA instant;
  - the core now follows the chosen accent (before it stayed cyan); offline it turns off to the same grey;
  - Settings: a rotating seasonal swatch and a hint with the season.
- Export a conversation as an HTML page: a self-contained file, CSP `default-src 'none'`, no scripts or external resources, text always escaped; a separate chunk of 3.9 kB (`conversation-page.ts`), from the command palette.
- Accessibility: the axe rule label-content-name-mismatch (WCAG 2.5.3) failed in 39/44 scenarios.
  - Fixed: the new-chat button uses its visible name plus `aria-keyshortcuts`; profile button labelled only in the rail; the mode chip is "NexusNXS Rapido: modalità di risposta"; the review blocks are "Incluso/Escluso: blocco N".
  - UI 44/44, visual OK; entry 357.34 kB (< 360 kB); npm test 1514 tests, 1512 pass, 0 fail.
- Regression fixed: the 16 December export cleanup had removed `PUBLIC_AI_MANIFEST`, which `.SITE/scripts/sync-ai-shell.mjs` needs.
  - Export restored, with a contract test in `public-web-app.test.js` (commit 476cd7a).
  - Security gate, asvs and regression OK; npm audit 0.
- Site:
  - shell synced (49 assets), commit 9b900e9 pushed; `release:prepare` OK (site test 57/57);
  - candidate `217e2b68`, verified on 13 routes;
  - `release:promote` stopped by the health gate of ai.nexusnxs.com (503 because of the Ollama gate): not bypassed, to promote once the AI is ready (`npm run release:prepare` again, then `release:promote`).

## Control 1.43.0 — Today on the server, precise offline countdown; daily Ollama check (16 December 2026)

- Owner report: on the offline gate the countdown "does not respect the time and resets".
  - Cause: two independent clocks. The gate probed every 6–9 s, while the app's reconnection loop retried with backoff (1, 2, 4… 30 s); every failed reconnection called `gate.show()` again, which restarted the probe and reset the countdown.
  - Fix: the gate is the only clock. `show()` probes only on entry or when the countdown has expired, otherwise it just redraws. Each probe also retries the app connection (`reconnectNow`). Retry brings the next check forward. The backoff (`scheduleReconnect`, `reconnectAttempt`, `onServerReachable`) was removed.
  - Emulator: sampled every ~3 s for 68 s; the countdown falls steadily and restarts only after a check, on an exact 9 s cycle; crash log empty.
- New "Oggi sul server" card in the Overview (`ServerDay`):
  - each new server event enters a local diary (type and time only, today only, at most 40), even when it does not become a notification; outages and returns online come from the widget;
  - visual timeline (time, coloured dot, label); tapping a row opens the section, as the notification would; summary sentence; "Mostra tutti" beyond 6 events;
  - "Ascolta il riepilogo" uses the phone's text-to-speech, output only (no microphone, no RECORD_AUDIO, `<queries>` TTS_SERVICE), released when reading ends and when the app closes;
  - new `Volume` symbol from Material Symbols, same pinned revision.
  - Not observable on the emulator (no server): to check on the phone.
- Daily Claude scheduled task `nexusnxs-ollama-sicuro` (09:30): when an official stable Ollama built with Go ≥1.26.12 and x/net ≥0.64 appears, it updates `config/ollama-runtime.json`, provisions, runs the gate and tests, does a coordinated restart, commits, pushes and disables itself. It never adds exceptions and never uses prereleases.
- versionCode 86; contract 17/17; npm test 1510 tests, 1508 pass, 0 fail.
- Honest correction: 1.42.0 was published after running only the contract test, so the full suite was red. `android-security-contract` allowed a single service and no `<queries>`. Updated narrowly: a second service only for `ControlTile` with `BIND_QUICK_SETTINGS_TILE` (bindable only by the system), and `<queries>` limited to TTS_SERVICE alone.

## Control 1.42.0 — Server tile in quick settings; site updated (16 December 2026)

- New `ControlTile` (TileService):
  - label "Server", state online/offline and the time of the last contact, read from the widget preferences (`ControlWidget.PREFS`, single source);
  - no network of its own and no actions on the server;
  - a tap opens Control (after unlocking if the phone is locked; PendingIntent on Android 14+).
- Android 16 progress notification not added: the update arrives in a single request, so a bar would show fake stages.
- versionCode 85. Checks:
  - build and lint OK (one targeted lint suppression, explained in the code);
  - emulator API 36: tile added, TalkBack reads "Server", a tap opens `NativeMainActivity`, crash log empty;
  - contract test 15/15.
- Site:
  - Playwright 1.66 (browsers chromium-1259, firefox-1586, webkit-2405 in `.toolchains/playwright`), Vite 8.4.4, Tailwind 4.3.5, React 19.2.9, wrangler 4.174, typescript-eslint 8.76;
  - `npm audit fix`: 0 vulnerabilities;
  - site tests 57/57; full three-engine e2e 118/118 in 6.6 minutes with no Firefox hang, a single run that does not yet prove the flake is gone;
  - majors not adopted (eslint 10, TypeScript 7, @types/node 26, keyring 2): breaking changes, to be evaluated separately.
- Security: security:gate, security:asvs and security:regression OK. `tailscale:policy:gate` fails because `config/tailscale-grants.local` is missing and the example with placeholders is used: it contains the owner's tailnet identities, so it stays with the owner.

## Dependencies updated, security, export cleanup (16 December 2026)

- Export cleanup: 202 unused exports made internal in about 90 `src/` and `scripts/` files; dead code removed (`png.js` readImage/writeImage, `verifyAuthenticode`); sandbox URL in a single place (`SANDBOX_DESKTOP_URL` used by `app-lifecycle`).
- Dependencies:
  - updated: vite 8.4.4, lucide-react 1.93.0 (icons regenerated), @modelcontextprotocol/client 2.5.0, electron-updater 6.8.11, @vitejs/plugin-react 6.3.1, pdf-parse 1.1.4, React 19.2.9 and types 19.2.x;
  - React 19.3 was tried and rejected: react-dom +89 kB of source pushed the entry to 388 kB, over the 360 kB budget, which stays unchanged; entry is now 355.6 kB;
  - Electron 43.9.2 not installed: `node_modules/electron` was locked by the system presence process (`--presence`), which was not started in this session and was left running;
  - semver override 7.8.6 (GHSA-rfgr-cjwv-66j6): `npm audit` 0 vulnerabilities.
- Intermittent test failure fixed at the root: the Windows dynamic port range here starts at 1024, so `listen(0)` could get a port that fetch rejects ("bad port"). `tests/support/reserve-fetch-blocked-ports.js`, loaded by `run-tests` via NODE_OPTIONS, holds those ports on loopback; the two duplicated lists in the tests were removed.
- **AI runtime blocked by the security gate (since before 13:00, not caused by this work):**
  - Grype flags Ollama 0.40.22 for GO-2026-7051, GO-2026-7052 and GO-2026-7037 (net/http DoS in the Go stdlib and x/net, fixed in Go 1.26.12 and x/net 0.64.0);
  - no exception is possible: the package is linked in and stdlib advisories cannot be waived, by design;
  - 0.40.23-rc2 also uses Go 1.26.11 → wait for an official release built with Go ≥1.26.12, then update `config/ollama-runtime.json`, as with 0.40.22.
- Coordinated restart attempted (flag, stop, start): the server is up, `readyz` 503 because of the runtime gate; flag removed.
- Checks: npm test 1507 tests, 1505 pass, 0 fail; check, overlap, smoke, UI 44/44 and matrix 15/15, visual and audit all OK.

## Control 1.41.0 — animated launch, connection stages, live gate (16 December 2026)

- Owner request: modernise Control (launch, loading and offline pages, transitions, animations).
- Launch (Android 12+): animated system icon `splash_control_animated` (orbit closing and symbol drawing, 900 ms), with a smooth handover (icon grows and fades, veil fades onto the core); immediate exit with reduced motion.
- New `ConnectingScreen`:
  - core, app name and real stages: private link, pairing, reading the PC;
  - a segmented bar with a pulse;
  - a calm hint after 8 s;
  - never declares an error (only the gate does).
- `OfflineGate`: a live line showing "Nuovo controllo tra N s" and the last contact with the PC, refreshed every second only while it is on screen and not re-read by TalkBack.
- What's-new notes updated; versionCode 84.
- Checks:
  - build and lint OK;
  - emulator API 36: launch, gate and countdown checked in screenshots, crash log empty. The connection screen cannot be observed on the emulator, which fails immediately without the private network: to check on the phone;
  - npm test 1507 tests, 1505 pass, 0 fail; check, check:overlap and publication OK; new contract test for 1.41.
- Phone: not visible via ADB (mDNS empty) → installation waits for the owner to turn wireless debugging back on.

## Release 0.3.50 published, cleanup, PC shutdown (16 December 2026)

- Publication:
  - `main` pushed after the owner signed in to GitHub again; CI green on `9a3c9df`;
  - `founder:publish v0.3.50-preview.1` (9 files verified on GitHub), run with the owner's explicit approval;
  - Cloudflare `nexusnxs-release` token stored again in the keyring by the owner;
  - site production `93b05f9b` (website `b723ec2`): feed, manifest, /downloads and /desktop show 0.3.50.
- Open site-test issue: in the full three-browser suite (about 8 minutes), Firefox sometimes never fires `load` on `/` (60 s timeout), each time on a different test. 131 targeted Firefox runs passed, and the fifth `release:prepare` passed 118/118. To investigate further; not hidden.
- Cleanup:
  - dead code removed: unused CSS rules (`.tabs`, `.sidebar-foot` duplicate, `.search-hit-button`, `.hit-title`, `.edit-turn`, `.legal-note`, `.shortcuts-sheet`), `projectStorageNote` and the `Playback` type;
  - 16 obsolete local files in `release/` moved to the Recycle Bin (0.3.43–0.3.49 installers and blockmaps already on GitHub, and stale manifest/checksum files from October; 802 MB);
  - manual diagnostic scripts and `stt-eval` example kept on purpose.
- Checks: npm test 1506 tests, 1504 pass, 0 fail; check, typecheck, build (entry 358.94 kB), UI 44/44 and matrix 15/15, visual and publication all OK.
- Coordinated server restart for the rebuilt web-dist, then **PC shutdown** on explicit request from the owner.
- Advice to the owner: a `cfut_` token was pasted into chat and a `cfat_` token was typed into the terminal, so its PowerShell history holds it. Revoke or roll both and clean the history.

## Nexo alive, performance profile, installer 0.3.50 (15 December 2026)

- Owner request: improve the project, the installation setup and optimisation for every device, and Nexo with idle animations ("better than Claude").
- Nexo:
  - spontaneous idle gestures every 8–18 s: looks around, stretches, hums with notes, follows a shooting star, twirls, hops with sparks, tilts its head curiously, sparkles;
  - yawns before falling asleep, and falls asleep sooner at night (23–6);
  - greets by time of day on its first appearance in a session;
  - tickle on three quick taps, dizziness when shaken while dragging, a startle when woken suddenly;
  - background life: orbiting dust, twinkling stars inside the orb, a slight change in the orb's colour;
  - everything is off with reduced motion.
- Device performance profile (`web/src/device-profile.ts`, loaded at idle):
  - new setting in Settings → Appearance, Performance: Auto / Maximum / Saver;
  - Auto switches to the lite profile on ≤ 4 cores, ≤ 4 GB, data saver, or battery ≤ 20% when not charging;
  - lite profile: no blurred glass or continuous decorative animations, and the core runs at 30 fps with density capped at 1.5×.
- Installer: NSIS side and header images (`scripts/generate-installer-art.mjs`, 24-bit BMP); Chromium languages limited to it and en-US (`electronLanguages`), which reduces size and install time.
- Entry module: the `/` commands are in `slash-commands.ts` (loaded at idle or on the first `/`), so the entry stays under budget. The core stays in the entry, as `check-startup-budget` requires.
- Checks: npm test 1506 tests, 1504 pass, 0 fail; check OK; UI 44/44, matrix 15/15; visual OK; smoke OK; publication OK.
## Release 0.3.49 — desktop Preview (14 December 2026)

- Contents: resources on demand (q8 KV, ComfyUI on demand), Control resources panel API and game mode, livelier Nexo, new live-voice choreography, CI fixes.
- Flow: bump, then release:public:preview, manifest, verify-bundle, founder:package, founder:publish v0.3.49-preview.1, then the site and a coordinated restart.
- Outcome:
  - build green (smoke, unsigned installer verified, SBOM 326); manifest 5/5; founder:publish verified on GitHub;
  - site production `0aeb7fa7` (website `64e7f94`);
  - restart: ready in 40 s; feed, manifest, /downloads and /desktop show 0.3.49;
  - CI green on `1bfad7b`; Security verification on `64e7f94` was still running when the PC was shut down.
- **PC shutdown** on explicit request from the owner after the publication (14 December 2026).

## Live voice, new choreography (14 December 2026)

- Owner request: improve the continuous-conversation animation in every form and viewpoint.
- Entering live voice:
  - a light portal opens in a circle from the live button (`clip-path` plus a luminous rim) and darkens the conversation;
  - the core reaches the centre with a bounce and a flash (`live-core-in` 1.15 s), and a shockwave expands;
  - the pill condenses out of the input box with a small bounce;
  - five voice bars follow the real level (`--lv`, from `live-motion.ts` loaded on demand); while thinking a wave travels through them, and their colour follows the state;
  - the state text slides in on every change.
- Exiting: the portal closes onto the pill, the core "breathes out" and the input box returns.
- Reduced motion: a plain cross-fade.
- Entry module 359,930 bytes, under the 360,000 test budget, with no gate relaxed: origin calculation and bars live in a separate module preloaded at idle, and the pill entrance is CSS.
- Checks:
  - npm test: 1504 tests, 1502 pass, 0 fail;
  - check OK; UI 44/44, matrix 15/15; visual OK; smoke OK;
  - desktop and mobile screenshots in the preview.
## Green CI, game mode, Control 1.40.0 (14 December 2026)

- **GitHub "Run failed" emails, causes found and fixed:**
  - "Security verification" (website branch, never green): `verify:security` ran before the build, and in a clean checkout `dist/` does not exist ("Build the site before the audit"). The gate now runs `npm test`, which builds, first. Commit `440fdb3`: run green.
  - "CI" (main, red since `d6363bd`): the `npmInvocation` test failed on Linux. It is now platform-independent (injected `exists`). Commit `1a0c1eb`: run green.
  - "Security" (weekly): `security:regression` ran without `build:web`, so the gateway served the "si sta aggiornando" page. Build step added; dast, audit:runtime, audit:tooling and sbom verified locally.
  - Linux reproduction: WSL Kali with the official Node 24.24 in `~/node24` (SHA256 verified). Kali's own Node has no TypeScript support.
- Speculative decoding: the bundled `llama-server` supports it (`--spec-type`, `--model-draft`), but Ollama 0.40.22 does not expose it. Enabling it means running llama-server directly instead of Ollama, which is a separate runtime migration.
- Resources:
  - 24-hour history (one sample every 5 min, 288 points);
  - game mode (`gpu-free`/`gpu-resume`): stops images, releases the model and pauses keep-warm for 2 h; a new message still reloads it.
- Control 1.40.0 (versionCode 83):
  - 24-hour chart and the "Modalità gioco" button;
  - the "Consenso richiesto" notification opens the Panoramica with the agent's request.
- Checks:
  - npm test: 1504 tests, 1501 pass. The one failure, `system-presence-lifecycle` under load, passed 3 out of 3 when rerun;
  - check and smoke OK.
## Nexo: voice, consent, natural blinking, keyboard (14 December 2026)

- Owner request: improve the avatar on every front.
- New Nexo moods:
  - "listening": the ring pulses with the real microphone level;
  - "speaking": the mouth opens with the real audio level (`--talk` per frame from `voiceLevel`);
  - "waiting": while the agent waits for consent it looks at the pending review card, with an amber ring, an "o" mouth and the bubble "Serve il tuo ok".
- Priority is extracted into `web/src/companion-mood.ts` and tested.
- Irregular blinking (2.4–6.5 s, sometimes a double blink) replaces the fixed 5.2 s keyframes.
- Keyboard: Tab focus with a ring contained in the sphere; arrows move it (Shift = 64 px); Enter/Space spins it; Home sends it back to its corner; Esc leaves.
- Reduced motion: no lip-sync (mouth half open), no question hop.
- Checks:
  - npm test: 1502 tests, 1500 pass, 0 fail;
  - check OK (entry 356,976 bytes);
  - UI scenarios 44/44, matrix 15/15, visual and smoke OK;
  - mood screenshots verified in the preview.
## Resources panel in Control 1.39.0 (14 December 2026)

- Server:
  - `src/remote/resource-monitor.js` covers RAM, VRAM (dedicated and shared, from the `voice/gpu-memory` probe, cached 8 s, one PowerShell call for concurrent reads), the loaded model (`healthReport` of the managed runtime) and the image generator state (`ImageGenerationService.resourceState`: on, off, starting or busy, plus the auto-stop time);
  - `GET /api/resources` and `POST /api/resources/action` (Console scope), limited to `images-free` and `images-stop`, never while drawing; security event `resources.action`.
- Control 1.39.0 (versionCode 82): `ResourcePanel` in Services, with memory and VRAM bars, loaded model, generator state, and "Libera memoria" / "Spegni immagini" buttons. It refreshes every 6 s, only while the section is visible.
- Checks:
  - npm test: 1501 tests, 1499 pass, 0 fail;
  - npm run check OK, check:publication OK;
  - APK built (lint OK).
- The phone is not reachable via ADB: the update arrives in-app through the `control-1.39.0` tag.
## Risorse usate solo quando servono (14 December 2026)

- Owner request: maximum automation, so resources are used only when useful.
- Release 0.3.48:
  - `release:public:preview` green (model gate, smoke, unsigned installer verified, SBOM 326);
  - manifest (5 artifacts), verify-bundle and founder:package OK;
  - `founder:publish` v0.3.48-preview.1 verified on GitHub;
  - site sync commit `f71689a`, prepare in progress.
- Ollama: `OLLAMA_KV_CACHE_TYPE=q8_0`, with flash attention already on. Before, the 32k context of qwen3:14b spilled 1.7–2.9 GiB into shared RAM.
- ComfyUI on demand (server only):
  - `ImageGenerationService.attachProcessControl` stops the process after 30 min without images, via `manage-local-image-service.ps1 -Action stop` with stdio ignored;
  - warm-up or an image restarts it with a single start, waiting for `system_stats`;
  - the first image gets the full timeout again;
  - the capability stays "available".
  - Measured at rest: about 4 GiB RAM and 2.3 GiB shared GPU memory.
- Checks: npm test 1497 (1495 pass, 0 fail, 2 skipped); npm run check OK.
- Committed in `315db09`.
- Site 0.3.48: production `97e7ef13`, pushed `f71689a`.
- Restart: ready in 46 s; public readyz 200. `latest.yml`, `release-manifest.json`, `/downloads` and `/desktop` show 0.3.48.
- Live measurement:
  - qwen3:14b went from 13.4 to 11.1 GiB, all in VRAM (8.7 GiB dedicated at rest; about 6 GiB of VRAM free);
  - llama-server still shows 2.8 GiB "shared": these are host-side buffers, not an overflow, because VRAM is not full;
  - RAM 73% with ComfyUI still on. The 30-minute idle stop is not observed yet: check for "arresto dopo inattività" in the server log.
## Release 0.3.48 — desktop Preview (14 December 2026)

- Owner request: "Sì, release 0.3.48".
- Brings to the installed app:
  - colored diff;
  - change timeline with "Torna qui";
  - agent approvals published to Control (deny from the phone);
  - more precise agent (read instead of open, tests on request, `npm run` without a shell on Windows);
  - ComfyUI RAM release.
- Operation (same as 0.3.47):
  1. bump 0.3.48 on main;
  2. `release:public:preview` with `NEXUS_SERVICE_URL=https://ai.nexusnxs.com`;
  3. `release:manifest:refresh`, `release:verify-bundle`, `founder:package`;
  4. `founder:publish` → v0.3.48-preview.1;
  5. site: sync-public-release, prepare, promote, push;
  6. coordinated restart and feed check.
## RAM costantemente sopra l'80% (14 December 2026)

- Owner question: why RAM stays above 80%.
- Measured (31.2 GiB, 84% used, 49 GiB committed):
  - ComfyUI (python, port 8188, started by manage-local-image-service.ps1): 3.2 GiB VRAM plus 10.75 GiB pinned system memory ("shared GPU"). After every image or warm-up, `yieldGpu` sends `/free {unload_models}`; ComfyUI moves the weights to RAM and `--cache-lru 12` keeps them there for good.
  - qwen3:14b (managed Ollama, llama-server): 11.1 GiB VRAM plus 2.7 GiB spilled to shared memory, because ComfyUI was holding VRAM.
  - The unidentified 8.6 GiB `llama-server` from earlier notes is the child of the managed `ollama.exe` (parent: NexusNXS headless electron).
- Live check: `/free {unload_models:true, free_memory:true}` on the idle queue gave a ~10 s peak, then free RAM went from 5.1 to 18.9 GiB.
- Fix:
  - `ImageGenerationService.ramIdleMs` (10 min): after the images window, a full free is scheduled; a new image or warm-up cancels it.
  - ComfyUI now starts with `--disable-pinned-memory`, so Windows can reclaim parked weights.
- Operation: tests 29/29; commit; coordinated server restart; ComfyUI restart (stop/start, only the image service).
- Site: the first prepare failed with exit 4 and no output (likely memory pressure); the rerun was green; production 6afc5bf0 is pushed.
- After the restart, RAM was at 98%:
  - ComfyUI again had 11.25 GiB in shared memory despite `--disable-pinned-memory`. The two models do not fit together in 16 GiB of VRAM, so the WDDM driver backs the excess in system RAM.
  - Image warm-up (`/api/.../image-warm`) can be requested by anonymous public guests.
  - The manual `/free` brought free RAM back to 19 GiB.
- Second fix:
  - warm-up is skipped below 6 GiB free RAM (`warmMinFreeBytes`);
  - the full free comes after 3 min instead of 10.
- Results: npm test 1495 (1493 pass, 0 fail, 2 skipped); commit; coordinated server restart.
- Restart note: `manage-local-image-service.ps1 -Action start` piped into `Select-Object` hangs, because ComfyUI inherits the pipe. Run it without a pipe.
## Agente più preciso, diff a colori, linea del tempo e stato su Control (13 December 2026)

- Owner request: "Fai tutto." (all the suggestions from the previous cycle).
- Agent (real tests with qwen3:8b on the CPU evaluation runtime; qwen3:14b not possible, 9 GiB RAM free):
  - read with pc-read-file and open on the desktop only on request; tools that open apps or files are offered only if the request says to open or launch (`hiddenActionsFor`);
  - one `test-reminder` when the user asked to verify and a suggestedTest exists;
  - `npm run <script>` now starts on Windows without a shell (`npmInvocation`: node.exe + npm-cli.js), before it failed with ENOENT;
  - round 5: read → write → syntax passed → test-reminder → run_command (then ENOENT, now fixed and covered by a real npm test).
- Review: syntax colors in the diff (`web/src/highlight.ts`, js/json/css/py/ps/sh), DiffReview lazy chunk 10.7 kB.
- Timeline: `ActionRuntime.writeTimeline/rewindPlan/rewindTo`, IPC `nexus:action-timeline` / `nexus:action-rewind` with a native confirmation; Settings › Sistema shows the timeline with "Torna qui". Rewinding undoes the chosen activity and all later ones, validated by hash before touching any file.
- Control: `src/agents/approval-relay.js` links the desktop window (where approvals are created) and the headless server through `agent-relay/` in the shared data folder. Routes `GET /api/agent/approvals` and `POST /api/agent/approvals/deny` (Console scope, deny only, security event `agent.denied`). Control 1.38.0 (versionCode 81) adds the `AgentStatus` card to the Overview; approval stays on the PC.
- Checks: npm test 1493 (1491 pass after shortening the notes, 0 fail, 2 skipped); npm run check OK (entry 356,807 bytes desktop, 358.89 kB web); UI scenarios 44/44 with matrix 15/15; smoke and web visual regression OK.
- APK: built and installed on the emulator (versionCode 81, starts without crash). The phone was not reachable over ADB (no device, no mDNS): installation on the phone pending; the card's rendering on the paired phone is not verified.
- Operation: commit by explicit paths, push main, rebuilt APK + tag control-1.38.0, site sync-ai-shell/prepare/promote/push, coordinated server restart (maintenance flag, readyz 200).
## Release 0.3.47 — desktop Preview (13 December 2026)

- Owner request: "Release 0.3.47", bringing to the installed app:
  - per-hunk review;
  - automatic syntax verification after writes;
  - agent self-correction;
  - fixes to the completed review cards.
- Operation (same as 0.3.46):
  1. bump 0.3.47 on main;
  2. `release:public:preview` with `NEXUS_SERVICE_URL=https://ai.nexusnxs.com`;
  3. `release:manifest:refresh`, `release:verify-bundle`, `founder:package`;
  4. `founder:publish` → v0.3.47-preview.1;
  5. site: sync-public-release, prepare, promote, push;
  6. coordinated restart and feed check.
- Outcome:
  - bump `d6363bd`;
  - `release:public:preview` green (model gate, smoke, installer still unsigned, SBOM 326 components);
  - manifest refresh (5 artifacts), verify-bundle and founder:package OK;
  - `founder:publish`: v0.3.47-preview.1 on GitHub, every asset verified server-side.
- Site:
  - sync-public-release, commit `c3332ae`;
  - prepare green (candidate cf3c2c59), production 05b0c976.
- Restart: ready, public readyz 200.
- Feed: `latest.yml` and `release-manifest.json` show 0.3.47; `/downloads` and `/desktop` show 0.3.47.
- Not verified: the update from 0.3.46 on a real PC.

## Real agent test of automatic verification (13 December 2026)

- Owner request: "Prova reale agente".
- Setup:
  - scratchpad script with the real ActionRuntime in a temporary folder, AgentLoop, approvals granted automatically;
  - evaluation Ollama on 11435, CPU only.
- qwen3:14b could not run: the isolation gate requires 12.8 GiB free, with 9.8 free (an 8.6 GiB `llama-server` not started by me, left untouched). Used **qwen3:8b**.
- Run 1 found two real defects:
  1. the check flagged `somma.js:2`, but the agent passed "correggilo" on to the user. Cause: the instruction was inside the tool output, which the guidance (correctly) treats as untrusted data;
  2. to read `calc.js` the agent used `pc-open-path`, which opens the file on the desktop.
- Fixes:
  - `AGENT_GUIDANCE` gains a trusted rule to fix when `check.status` is "failed" and a rule to read with `pc-read-file`, open only on request;
  - `checkNote` states facts only;
  - `AgentLoop` tracks open syntax errors (`trackWriteCheck`); if the agent closes with broken files, it sends a "VERIFICA DEL SISTEMA" reminder (at most 2, only while steps remain), shown as the phase "Correggo l'errore di sintassi…".
- Run 2:
  - syntax case: write, check failed, read, rewrite, check passed; `somma.js` correct (65 s);
  - edit case: `media()` written correctly, check passed (33 s).
- Still open with qwen3:8b:
  - it calls `pc-open-path` first;
  - it does not run the tests on its own, only suggests them.
  - To be re-measured with qwen3:14b when RAM allows.
- Checks: `npm test` 1479 pass / 0 fail. One run had 1 failure while the real test was loading the CPU; it did not recur. `npm run check`, smoke and `check:publication` OK.

## Automatic agent verification after writes (13 December 2026)

- Owner request: "Verifica automatica agente".
- After every `write_file`/`write_files`, `src/agents/syntax-check.js` checks the syntax of the files just written:
  - JSON is parsed in the process;
  - JS/MJS/CJS/TS/MTS/CTS go to an isolated worker (`--experimental-vm-modules`, 96 MB, 4 s) that compiles with `compileFunction`/`SourceTextModule` and never links or evaluates; TS goes through `stripTypeScriptTypes`;
  - errors report file and line.
- The confirmed write is never undone.
- The agent gets the outcome (`check` in the observation plus a sentence telling it to fix immediately) and, if the syntax is valid, the nearest npm script to propose with consent (`suggestedTest`).
- The chat gets the `approval-check` event: under the review card, "Sintassi verificata · N file" or "Errore di sintassi segnalato all'agente" with file:line.
- Also fixed:
  - toggles are hidden on expired cards;
  - after the decision, file rows are a non-expandable summary (previously an empty table reading "Nessuna differenza", flagged by axe);
  - Nexo also moves out of the way of completed cards.
- Checks:
  - `npm test` 1477 pass / 0 fail;
  - `npm run check` exit 0 (startup 356,728 bytes);
  - UI 44/44, matrix 15/15;
  - smoke, visual regression and `check:publication` OK;
  - checker proven inside Electron 43.8.3 main.
- Outcome:
  - commit `669b07d` pushed;
  - site: shell sync `dd01540`, prepare (candidate da9badce), production 989ce50c, ai.nexusnxs.com serves `index-CBHrDomm.js`;
  - coordinated restart: ready in 33 s, flag removed, public readyz 200.
- Not verified: a real agent loop (local model) that fixes its own syntax error. The installed desktop app gets it in the next release.

## Per-hunk review of agent writes (13 December 2026)

- Owner request: "Continua, migliora ancora tutto e suggerisci altre modifiche". Novelty chosen for this cycle: **per-hunk review**, as in Cursor and Claude Code.
- How it works:
  - in the review card each hunk of a `write_file`/`write_files` proposal has an Incluso/Escluso toggle (only for files shown in full);
  - the button becomes "Applica N su M";
  - the main process rebuilds the file from the accepted hunks only (`mergeHunks` in `text-diff.js`) via `ActionRuntime.narrow`.
- Narrowing safeguards:
  - the file must be unchanged since the review (SHA-256 of `before`);
  - unknown paths are an error;
  - excluding every hunk counts as a denial.
- The agent learns which hunks were applied (`narrowedNote`), and the broker publishes applied/total.
- A narrowing error leaves the request open, with the message shown in the card.
- Checks:
  - `npm test` 1470 pass / 0 fail;
  - `npm run check` exit 0 (startup 356,157 bytes);
  - UI scenarios 44/44 (diff-review toggles a hunk), matrix 15/15;
  - smoke and visual regression OK;
  - web entry 358.74 kB.
- Operation:
  1. commit on main and push;
  2. site: sync-ai-shell, prepare, promote, push;
  3. coordinated restart.
- The desktop app gets it in the next release (the feature only exists in the desktop UI).
- Outcome:
  - commit `a357fb2` pushed;
  - site: shell sync `1a7fbdd`, prepare (candidate 767193e9), production c609b545, ai.nexusnxs.com serves `index-JAdlWX42.js`;
  - coordinated restart: server ready in 27 s, flag removed, public readyz 200.
- Not verified: a real agent test of a partial apply with the local model.

## Release 0.3.46 — desktop Preview (13 December 2026)

- Owner request: "Sì, release 0.3.46", bringing the real-agent-test fixes to the installed app:
  - diff review card on phone;
  - Nexo only in Code;
  - empty chats hidden;
  - Android sidebar/Settings fixes;
  - gesture-driven bottom panel;
  - profile menu.
- Operation (same as 0.3.45):
  1. bump 0.3.46 on main;
  2. `release:public:preview` with `NEXUS_SERVICE_URL=https://ai.nexusnxs.com`;
  3. `release:manifest:refresh`, `release:verify-bundle`, `founder:package`;
  4. `founder:publish` → v0.3.46-preview.1;
  5. site: sync-public-release, prepare, promote, push;
  6. coordinated restart and feed check (`nexusnxs.com/updates/preview/latest.yml` = 0.3.46).
- Log: scratchpad `release-0346.log` (local only).
- Outcome:
  - bump `c0a2a15`;
  - `release:public:preview` green on the first attempt (verify, smoke, installer, SBOM with 326 components);
  - manifest refresh (5 artifacts), verify-bundle OK, founder:package OK;
  - `founder:publish`: v0.3.46-preview.1 on GitHub, every asset verified server-side.
- Site:
  - sync-public-release, commit `96a114f`;
  - prepare green (candidate 5a3dbf2e), production 0cdfc8a8.
- Coordinated restart: ready in 31 s, flag removed.
- Feed: `latest.yml` and `release-manifest.json` show 0.3.46 preview; `/downloads` and `/desktop` show 0.3.46.
- Not verified: the update from 0.3.45 on a real PC; the installer is still unsigned (no publisher certificate).

## Real agent test and UI fixes (13 December 2026)

- Real agent test (local model qwen3:14b on the dedicated evaluation runtime 11435, CPU only, without touching the active service):
  - the agent read `calcolo.js`, proposed `pc-write-file`, the broker published the review (+17 −2, correct line numbers) and wrote the file only after approval (136 s);
  - the module loads, `moltiplica(6, 7) === 42`;
  - with denial the file stays identical and the agent replies that the write was not authorized (140 s);
  - 0 pending approvals in both cases.
- Fixes found by the test and by the owner on Android:
  - review card on phone: long lines now scroll inside the frame instead of widening the card; the code area is keyboard-focusable (axe scrollable-region-focusable);
  - Nexo only in the Code space, and it steps aside (almost transparent, click-through) over a pending review;
  - new empty chats are not listed in the sidebar or search until the first message, and are dropped on restart;
  - phone: with the sidebar open the scene moved 28 px to the right and widened the page; Android then shrank everything and pushed Settings off screen. Fixed by clipping the scene to the screen (`overflow: clip`) and reducing the shift;
  - opening a sheet (Settings, search, commands, shortcuts, project) closes the sidebar on phones; swipes inside a sheet never open it;
  - swipes in scrollable areas: at the scroll edge the gesture no longer reaches the browser (no accidental «Indietro»);
  - bottom panel: gesture-driven like Claude (slow drag dims labels one by one, fast flick switches at once, release follows position and momentum, reversal after a flick is honoured); FLIP animations never pile up;
  - profile menu in icon mode spans the whole row, shortcuts no longer clipped.
- Web entry kept under budget: `PairingScreen` and `AgentExtras` (plan card, memory notice) became chunks loaded on demand and pre-warmed at idle; the image archive cleanup loads on demand.
- New UI scenarios: `dock-fast-moves`, `settings-from-sidebar-mobile`; `new-chat-idempotent` and `diff-review-mobile` strengthened.
- Checks:
  - `npm test` 1464 pass / 0 fail;
  - `npm run check` OK (startup bundle 355,845 bytes);
  - UI scenarios 44/44, matrix 15/15;
  - smoke OK; visual regression OK;
  - web entry 358.70 kB.
- Outcome:
  - commit 6f52ab0 on main (pushed);
  - site e72c011, prepare green (candidate d599a574), production a5a31af1 (13 routes verified, AI healthz independent);
  - coordinated server restart: ready in 38 s, flag removed;
  - ai.nexusnxs.com serves index-DBmYlqOS.js.
- Not verified: behaviour on the owner's real Android phone (tested on Chrome mobile emulation, touch via CDP); the desktop app keeps 0.3.45 until the next release.

## Release 0.3.45 — desktop Preview (13 December 2026)

- Owner request: "Sì, release 0.3.45", bringing the day's UI cycle to the installed app:
  - one Settings for everything (Control Center removed);
  - composer context row, Claude-style sidebar, «…» conversation menu;
  - Nexo across the whole app;
  - `run_shell` system command;
  - diff review for agent actions.
- Operation (same as 0.3.44):
  1. bump 0.3.45 on main;
  2. `release:public:preview` with `NEXUS_SERVICE_URL=https://ai.nexusnxs.com` from the clean checkout;
  3. `release:manifest:refresh`, `release:verify-bundle`, `founder:package`;
  4. `founder:publish` → v0.3.45-preview.1;
  5. site: sync-ai-shell, sync-public-release, prepare, promote, push;
  6. coordinated restart and feed check (`nexusnxs.com/updates/preview/latest.yml` = 0.3.45).
- Log: scratchpad `release-0345.log` (local only).
- Outcome:
  - bump `25f9848`;
  - `release:public:preview` green on the first attempt (verify, smoke, shutdown, build:win, verify:installer, SBOM with 326 components);
  - manifest refresh (5 artifacts), verify-bundle OK, founder:package OK;
  - `founder:publish`: v0.3.45-preview.1 on GitHub, every asset verified server-side (installer 121,235,189 bytes).
- Site:
  - sync-public-release `--tag=v0.3.45-preview.1`, commit `1c56ba1`;
  - first prepare failed on a Firefox `page.goto` timeout (60 s) in an internal-pages test unrelated to the change; the retry passed;
  - production b42b5f82-96c3-40f9-bc9f-7e03ab02364b.
- Coordinated restart: ready in 27 s, flag removed.
- Feed: `nexusnxs.com/updates/preview/latest.yml` and the signed manifest report 0.3.45 (channel preview); `/downloads` and `/desktop` show 0.3.45.
- Not verified: installing or updating on a real PC from 0.3.44 (the installed app will pick up the update by itself); Windows signing still pending the publisher certificate.

## Agent with diff review (13 December 2026)

- Owner request: "Agente con revisione diff". When the agent wants to touch files or run commands, the owner reviews the change line by line in the chat and authorizes it once, as in the best coding agents.
- Changes in `.AI`:
  - `src/agents/text-diff.js`: line diff with hunks, 3 lines of context, old/new line numbers. Common head and tail are trimmed, then LCS on the middle; past 2M cells the middle becomes a full replacement. Preview line limit with exact statistics.
  - `ActionRuntime.review(ticketId)`: read-only. Per-file diff for `write_file` and `write_files`; exact command and folder for `run_shell`, `run_command` and `run_script`.
  - `createApprovalBroker` (action-tools): each request is bound to the window (`ownerId`) and single-use. Only `approved === true` authorizes. Expiry, turn abort, a review error or a closed window all mean denial.
  - IPC: new channel `nexus:agent-approval` (`decideAgentApproval` in the preload, trusted sender). The agent's turn emits `approval` and `approval-settled` on the chat stream. This replaces the text-only dialog (`createNativeActionApproval` stays exported).
  - Web: `DiffReview.tsx` (lazy chunk) is a review card in the message: files that collapse and expand, numbered diff, command, countdown, Rifiuta / Autorizza una volta, outcome. Once decided, only the summary is saved (no hunks). Platform sanitization and `decideApproval` are desktop-only (`__DESKTOP_UI__`): the web entry stays under 360 kB.
  - Tests: text-diff (7), approval-broker (4), `review` in action-runtime, preload contract. UI scenarios `diff-review` and `diff-review-mobile`.
- Checks: `npm test` 1464 pass, 0 fail; UI 42/42 and matrix 15/15; `npm run check`; smoke. Commit `a42ea83`, site `3bca704` in production as e9b82758-2d8f-4758-b942-159610b3199c. Coordinated restart OK (flag removed); ai.nexusnxs.com serves `index-DwpgnA7X.js`; visual regression passes.
- Not yet in the installed desktop app: it needs the next desktop release. Not tested end to end with a real local model (the agent was not run against Ollama): covered by unit tests, the preload contract and the UI scenario.

## UI cycle — Settings, composer context, Nexo, system command (13 December 2026)

- Owner request: smoother Chat/Code transition; desktop Control Center moved into Settings; composer context row like Claude Code; Nexo never in the way and movable across the whole app; the desktop agent can run commands on the PC; test everything, then publish.
- Changes in `.AI`:
  - Settings: desktop sections Profilo, Modelli, Memoria, Cartella di lavoro, Telefono, Sistema; Voce gains wake word and Qwen3 pack; Dati e privacy gains encrypted backup. `ControlCenter.tsx` now exports `DesktopSection` (lazy chunk, never loaded on web). Removed the "Centro di controllo" sheet, menu entry and palette entry; the palette opens the single sections.
  - Chat/Code: two-phase switch (150 ms blur-out, 520 ms enter, composer +50 ms, sidebar list too); the switch responds immediately; reduced motion = instant.
  - `ComposerContext.tsx`: project picker ("Inizia da zero" / project, new project), Locale/Cloud in Code, response mode on the right; menus open toward free space.
  - Nexo: portal on `<body>` inside a labelled `aside`, in Chat and Code, slides off the composer, wheel scrolls the chat, hide option in Aspetto (`appearance.companion`).
  - New action `run_shell` (PowerShell, critical risk = consent on every run even in full access, single line, workspace cwd, sanitized env, 120 s timeout, local only via `remote-tool-policy`, planner requires an execution intent).
  - Cleanup: dead project-list CSS removed; small targets raised to 32 px.
- Committed and pushed as `2c2a5d8` after `npm test` 1452/1454 (0 fail), `npm run check`, smoke, UI scenarios 39/39 and matrix 15/15. Fixed along the way: the sidebar entrance no longer slides (it was clipped at load), the microphone picker has a field shape and an accessible name, the search filters are 32 px, the profile menu covers the dock.
- First site `release:prepare` failed the budget (AI total JS 554.1/550 KiB): the web build carried the desktop sections chunk. Fix: `__DESKTOP_UI__` define (true in `vite.config.ts`, false in `web/vite.config.ts`); on web the chunk is not emitted and the desktop tabs never appear.
- Owner request (same day): sidebar head like Claude, with the Chat/Code capsule (with background) on the left and the sidebar button on the right; the brand moves out of the head (it stays on the rail). Follow-up request ("riordina tutta la navbar, più moderna e minimal"): each conversation row now has a single «…» button (`RowMenu.tsx`, lazy chunk, portal, fixed position, opens upward near the bottom) with Fissa / Rinomina / Elimina and in-menu confirmation; pinned rows show the pin; Nuova chat has its icon in a glowing disc. New UI scenario `row-menu`.
- Committed `599ced5` (UI scenarios 40/40, matrix 15/15, `npm test` 1452 pass 0 fail, check, smoke). Site `f6a4692` promoted: production 6554740e-63dd-4c72-8bfa-f6d8c3253e88, AI JS 512/550 KiB.
- The visual baseline flagged the missing logo on the AI home (brand left the sidebar head): the mark now sits next to the "NexusNXS AI" title (`a6513a3`). Site `c3c5f88` promoted: production 755aa20b-b9f9-4ade-a1a2-e9567386c309.
- Two coordinated server restarts (flag, restart, `/readyz` 200, flag removed); ai.nexusnxs.com serves entry `index-BN-fUgM7.js`. Visual baselines updated: site and AI, desktop and mobile, all OK.
- CLOSED. Desktop installer not rebuilt: these changes reach the desktop app with the next desktop release.

## Release 0.3.44 — desktop Preview (13 December 2026)

- Owner request: publish the desktop installer with the minimal shell, Chat/Code, synced Projects, Lucide and automatic model download resume.
- Operation:
  - bump 0.3.44 on main;
  - `release:public:preview` with `NEXUS_SERVICE_URL=https://ai.nexusnxs.com` from the clean `.AI` checkout;
  - manifest refresh, verify-bundle, founder:package;
  - `publish-github-preview` → v0.3.44-preview.1;
  - site: sync-ai-shell, sync-public-release, prepare, promote, push;
  - coordinated restart and `verifyRemoteReleaseFeed`.
- Log: scratchpad `release-0344.log` (local only).
- Expected check: `/updates/preview` serves 0.3.44, signed with `nxs-preview-1`.
- First attempt failed at `verify` → `smoke`: the Electron smoke test was still looking for the sidebar search field, which had been moved into the Search popup. Fixed the test.
- Added to the release, on owner request:
  - Search as a central popup (Ctrl+Maiusc+K), with typo tolerance;
  - Settings in sections (Generale, Aspetto, Voce, Dati e privacy, Informazioni), with conversation export;
  - near-opaque popups with high-contrast support;
  - composer centered on the home screen;
  - animated Chat/Code switch;
  - Nexo companion (draggable) in the Code workspace;
  - profile card with a status ring;
  - spring FLIP on the dock;
  - duplicates removed (dock without Impostazioni/Centro di controllo; palette without conversations).
- Checks so far:
  - `npm run check` exit 0;
  - smoke OK;
  - `npm test` 1450/1453, 1 failure (View Transition banned by web-motion), fixed and the affected tests re-run;
  - web entry 359.17 kB.
- Second attempt failed at `design-tokens-parity`: `@property --cyan` hard-coded the token colour. Now uses `initial-value: transparent`. Full `npm test` 1451 pass, 0 fail.
- Third attempt failed at `smoke`: the palette is now loaded on demand, and the test checked after 200 ms. The test now waits up to 4 s, and the app preloads palette and Search when the browser is idle. Smoke, verify:shutdown, soak 250 and audit:runtime all green.
- Fourth attempt: verify passed entirely, but `build:win` stopped at `audit:tooling`. New advisory GHSA-c6wh-w8c3-cv3g on `glob` 7 (via @electron/asar 3.4.1 pinned by app-builder-lib 26.18.x, and temp→rimraf 2). Fixed with overrides: `@electron/asar` 4.3.4 (same API; loaded with dynamic import) and `temp`→`rimraf` 6.1.5 (Squirrel-only code, not built). Result: audit 0 vulnerabilities; build:win and verify:installer OK. Remove the overrides when electron-builder pins an asar with patched glob.
- Next step: fifth `release:public:preview`.

## Release completed — 13 December 2026

- `.AI`:
  - 9fceba6 (minimal shell, Chat/Code, Projects, Lucide);
  - 8b869dc (Control 1.37.0, tag `control-1.37.0`);
  - ed0b6b4 (automatic model download resume).
- Site `.SITE`:
  - 65433e9 (core 1.2.0 and AI shell sync) and the AI JS total budget at 530 KiB (entry stays under 380);
  - production 7455e54d, deployment and `ai.nexusnxs.com/healthz` verified.
- Coordinated server restarts (2): ready, flag removed; `/api/projects` answers 401 without credentials.
- Phone: Control 1.37.0 installed over ADB (versionCode 80).
- Web visual regression: logo geometry moved on purpose (new bar); baseline updated with `qa:web:visual:update` and the check passes again.
- Final checks: `npm test` 1448 passed, 0 failed, 2 skipped; publication check OK.
- Lesson: before a Control build, run the full suite, not just the Android contract. The MASVS contract banned shortcuts; it now allows them only as navigation.
- Not verified: the desktop installer was not rebuilt; long-pressing the Control icon was not tried by hand (shortcuts are registered on the emulator); real model download not tested (would need an authorized download).

## Control 1.37.0: launcher shortcuts — 13 December 2026

- Long-press on the Control icon offers Sistema, Servizi, App and Panoramica (static shortcuts, `nexusnxs-control://open/section/*`).
- These are navigation only: the link is consumed and becomes a section, never a server action.
- Icons are Lucide (ISC) vectors on the brand background, matching the web app.
- The home-screen widget already existed (`ControlWidget`, since earlier versions): no change.
- Checks:
  - Android contract tests 13/13;
  - Control compiles and the signed APK is built (SHA-256 01AFE87CE615…);
  - emulator (swiftshader): 1.37.0 installed, start in 1.32 s, all 4 shortcuts registered from the manifest, `section/system` link opened with no crash; emulator stopped.
- Next: commit, `android:tag`, push of main and the tag; install on the phone only if ADB is connected.

## Web app: Claude-style minimal shell, Chat/Code, synced Projects, Lucide icons — 13 December 2026

- Owner request: minimal Claude-style left bar (bottom divider that shows on hover and drags), Chat separated from Code, projects (cloud on the web, local on desktop), most modern font, no hover tilt on the core, faster motion, best modern icons, everything adapted to the context.
- Interface:
  - Geist and Geist Mono (OFL) replace Inter and JetBrains Mono;
  - motion tokens are shorter: enter 220, exit 150, quick 140, swap 260 ms (web and Android aligned);
  - minimal bar: Chat/Code selector, "Nuova chat" row, dock (Progetti, Cerca, Impostazioni, profile) that shrinks to icons by click, keys or drag, with a FLIP animation;
  - Projects page; Code space with its own history, a dedicated system prompt and its own suggestions.
- Core 1.2.0: the pointer tilt is gone. An energy wave starts from the centre on send, when typing (weak, throttled) and on click.
- Icons: Lucide (ISC) compiled into one path each by `scripts/generate-icon-paths.mjs` (`npm run icons:generate`). There is no runtime in the bundle.
- Projects synced:
  - SQLite `ProjectStore` (`projects.sqlite3`) with limits;
  - desktop IPC (`projectsList/Save/Remove`);
  - gateway `/api/projects` with the chat scope and per-route limits;
  - client `project-sync`: newest version wins; the first sync uploads browser-only projects;
  - guest: browser only.
- Entry bundle back under budget: 359.8 kB. Tooltips, gestures (touch only) and image module load on demand.
- Checks:
  - typecheck OK, `npm test` 1442 passed, 0 failed, 2 skipped (before the last test additions), publication check OK;
  - browser preview: desktop, collapsed rail, mobile 375 px, keyboard focus, Projects page; no console errors.
- Next:
  - commit and push;
  - site sync (core 1.2.0 and AI shell), then a site release;
  - visual baselines after the release;
  - server restart so the gateway serves `/api/projects`;
  - Control widget and shortcuts, then model download resume.

## Control 1.36.0: release notes and ready-update alert — 12 December 2026

- Owner request: carry out the suggested improvements (notes in the update card, rollback, ready-update notification).
- Server:
  - `npm run android:tag` writes `NexusNXS-Control-X.notes.json` from `WhatsNewCard.NOTES` next to the archived APK;
  - the channel returns at most 5 lines of 160 chars, and broken notes never block an update;
  - `startControlUpdateWatch` (headless only) remembers the version Control reports on the channel, in `control-update-state.json` in shared data;
  - it publishes the opaque `control-update` event once per newer archived version (no version number in the event).
- Control (versionCode 79): the "Aggiornamenti di Control" channel opens Panoramica and re-checks immediately; the update card lists the notes.
- Rollback not implemented: Android refuses downgrades for regular installers, and uninstalling would wipe pairing and keys. The safe way back is a new version with a higher number.
- Checks before build: `npm test` 1438 passed, 0 failed, 2 skipped; publication check OK; Control compiles.
- Done:
  - commit c22d350; tag `control-1.36.0` pushed; APK archived (SHA-256 16230f78b307…) with 2 note lines;
  - coordinated server restart: ready in 34 s, flag removed. Without credentials the channel answers 401;
  - emulator: 1.36.0 installed, start in 1.54 s, no crash; emulator stopped.
- Phone, 13 December 2026: the owner updated 1.35.0 → 1.36.0 from Panoramica through the private channel (download, SHA-256 check, PackageInstaller) and reports that everything works. This is the first real update without ADB. The ready-update notification will be exercised by the next version, now that the server knows the phone's version.

## Control 1.35.0: private update channel over the server ingress — 12 December 2026

- Owner request: send Control updates over the existing tunnel/Tailscale ingress, without ADB, alongside the public desktop updates.
- Server (`src/remote/control-update-channel.js`):
  - `GET /api/console/control-update?current=` returns availability, version, size and SHA-256 (console scope only, no path);
  - `GET /api/console/control-update/package?version=` returns the latest archived APK (base64) only if its bytes match the `.sha256` written by `npm run android:tag`. Otherwise it answers 409.
- Control:
  - `ControlUpdater` shows an "AGGIORNAMENTO" card in Panoramica when a newer version exists, checking at most every 6 h;
  - it downloads through `ConsoleSession` (same auth and no-redirect rules), verifies SHA-256 and installs with PackageInstaller (`setAppPackageName`, `USER_ACTION_NOT_REQUIRED` on Android 12+);
  - the result arrives on the non-exported `ControlUpdateReceiver`, accepted only for the session Control started;
  - the first time, Android asks to allow "install unknown apps" for Control and shows its confirmation. Later updates can be silent once Control is the installer of record;
  - Android rejects any APK not signed with the same key.
- Phone: 1.35.0 installed via ADB on owner request (archived APK, SHA-256 matches; versionCode 78, `REQUEST_INSTALL_PACKAGES` declared). From now on, updates come from Panoramica.
- Checks: `npm test` 1435 passed, 0 failed, 2 skipped; Control compiles.
- Done:
  - commit bad7237; tag `control-1.35.0`; APK archived (SHA-256 791910e28dba…);
  - coordinated server restart: ready in 45 s, flag removed. Without credentials the routes answer 401, both locally and on ai.nexusnxs.com;
  - emulator: 1.35.0 installed, `REQUEST_INSTALL_PACKAGES` granted, start in 1.26 s, no crash.
- Not verified on a device: download and install through the channel. That needs a paired phone; the emulator stays on the offline gate.

## Control 1.34.0: quick commands, high-load alert, core ignition — 12 December 2026

- Owner request: carry out the suggested improvements.
- Control (versionCode 77):
  - Panoramica has a 2×2 "Comandi rapidi" grid: open chat, Terminal, close the foreground app, stop the server;
  - every quick command asks for phone unlock first (`Host.confirmThen` → `DeviceAuthenticator`), then the usual hardware-signed command. Server stop reuses the Servizi confirmation;
  - new notification channel "Carico del server" for the opaque `high-load` event; the deep link `open/load` opens Sistema;
  - Sistema shows a "CARICO ALTO" card with the resource, the peak and the heaviest process.
- Server: `src/remote/load-watch.js` samples telemetry every 60 s (headless only):
  - GPU or RAM ≥ 90% for 5 minutes publishes `high-load`;
  - at most one alert per hour per resource, re-armed below 85%;
  - the heaviest process is taken from the GPU engine counters or the largest working set, and exposed only to console scope as `loadAlert` (30 min).
- Web and desktop: when the first real word of an answer arrives, the core emits a single ignition wave and the text comes into focus. It uses compositor-only properties and is disabled under reduced motion.
- Cleanup: the symbol catalog went from 52 to 17 vectors, keeping only those Control draws. A test now blocks unused symbols. The unused `src/shared/symbols.js` and its installer entries were removed.
- Site (.SITE): `verify-worker-runtime.mjs` waits up to 90 s by time and restarts the local Workers runtime once on start-up timeout. Playwright `webServer` timeout is now 120 s. Assertions are unchanged.
- Not done:
  - weekly model comparison. The evaluator only accepts a dedicated runtime on 127.0.0.1:11435, which is not running, so it needs its own design: dedicated runtime, idle window, report only;
  - the desktop installer is not rebuilt.
- Checks: `npm test` 1430 passed, 0 failed, 2 skipped; typecheck OK; web build OK; `check:publication` OK (17 vectors); Control compiles; `.SITE verify:runtime` PASS.
- Done:
  - commit f3c24a3; tag `control-1.34.0` pushed; APK archived (SHA-256 0f07fb5ca5a5…, 630 KB);
  - coordinated server restart: ready in 35 s, maintenance flag removed;
  - emulator: install OK, versionCode 77, cold start 1.05 s, no crash;
  - web shell live on ai.nexusnxs.com (`index-DEUasI-l.js`) through the `.SITE` release fee46cc3.
- Open:
  - phone install: wireless debugging dropped after the 1.33.6 install, and no mDNS service is found;
  - the ignition effect and the real high-load alert have not been seen live (they need a streamed answer and sustained load).

## Control 1.33.6: Images section removed (command center only) — 12 December 2026

- Owner request: Control is a command center; the Images section and everything tied to it are removed. The owner confirmed deleting the private images on the phone.
- Control (versionCode 76):
  - sections are now Panoramica, Sistema, App, Servizi;
  - removed: `ImagesSection`, launcher shortcuts (create, repeat, voice), share-in `SEND image/*`, FileProvider, "image ready" and "image in progress" notifications (their channels are deleted at startup), the widget thumbnail and create button, the image executor in `ConsoleSession`, and the sky "local work" hook;
  - first start runs a one-shot cleanup of the private `files/images/` folder. Copies saved to the Gallery are not touched.
- Server: console-scope `/api/images/generate|capabilities|warm`, habit-based warm-up and `ImageGenerationService.prime()` removed. The guest and web image paths are unchanged. `image-habits.json` was deleted from the local state.
- Checks: Control compiles; focused tests 136/136; `npm test` 1421 passed, 0 failed, 2 skipped; `check:publication` OK.
- Done:
  - commit ae26b86; tag `control-1.33.6` pushed; APK archived as `release-android/archivio/NexusNXS-Control-1.33.6.apk` (SHA-256 154f5d4c7000…). It is 621 KB, down from 647 KB;
  - emulator: install OK, versionCode 76, cold start 1.4 s, no crash. The offline gate shows because the emulator is not paired;
  - coordinated server restart: ready in 45 s, maintenance flag removed.
  - phone install over ADB wireless (install only): `adb install -r` Success, versionCode 76 / `1.33.6-nexus-control` verified, app launched, process running and crash log empty. The private-images cleanup cannot be inspected from ADB (release build not debuggable).

## agent-loop test independent of the date — 12 December 2026

- `tests/agent-loop.test.js` now passes the same fixed clock (`2026-11-06T09:30:00Z`, Europe/Rome) to the tools and to `AgentLoop` through its existing `clock`/`timeZone` options. It asserts the exact system-prompt date line. No production code changed.
- Checked: focused test 16/16; `npm test` 1402 passed, 0 failed, 2 skipped; typecheck OK. This closes the open failure noted below.

## Dependency audit fixes — 12 December 2026

- Trigger: the weekly dependency audit found 1 critical (`cross-spawn`, runtime chain) and 8 high (build tooling).
- Changes (tooling and lockfile only, no app source touched):
  - `npm audit fix` (no `--force`): `cross-spawn` updated in the lockfile;
  - `electron-builder` 26.15.3 → 26.18.0 (exact pin). `npm audit` suggested 23.0.6, which is a downgrade, so it was not used;
  - overrides: `minimatch@>=7.0.0 <11.0.8` → 11.0.12; new `tar` → 8.1.7. This is a major version for `tar`, and every 7.x release is affected by the node-tar advisories.
- Result: `audit:runtime` 0/0/0/0; `audit:tooling` 0 critical, 0 high, 10 moderate. All 10 are one chain: `glob` 7 inside `@electron/asar` 3.4.1, pinned by `app-builder-lib`. No upstream fix is available without a major version of glob, so it was left open.
- Checked:
  - typecheck and `build:renderer` OK;
  - `electron-builder --dir --win` packaged into a scratch output (fuses applied, signing skipped) to exercise tar 8 and the new builder, then deleted. `release/` was not touched;
  - `check-publication-safety` OK (1072 files);
  - `security:regression` 180/180;
  - `npm test` 1401 passed, 1 failed, 2 skipped.
- The failure: `tests/agent-loop.test.js:69` expects the prompt date to be 2026-11-06, but `AgentLoop` reads the real clock. It depends on the date and is not related to this change; still open.
- Not done: signed installer build and `verify:installer`. They are needed only for the next Windows release.

## Control 1.32.2 + server: checks on the phone — 28 November 2026

- Control 1.33.1 (versionCode 71):
  - long press on the server name → chip with version, commit (`BuildConfig.GIT_COMMIT` from the build script, "+" when there are local changes) and tag;
  - shortcut "Ripeti l'ultima" (REPEAT_IMAGE): new variant of the most recent image, queued if busy;
  - `android:tag` archives the APK in `release-android/archivio/` with SHA-256 (refused when it was compiled before the commit or would overwrite something different);
  - updated "Novità" notes.
- Done: commit bfd3995, clean rebuild installed on the phone. Checked: the chip shows "Control 1.33.1 · bfd3995 · tag control-1.33.1" on one line (the test build showed "+ modifiche"); the REPEAT_IMAGE shortcut opens Immagini, "Ripeto l'ultima immagine…", sky lit, variant ready in 60.5 s. The entry in the launcher icon menu was not visually checked (dumpsys/aapt2 unavailable). Tag control-1.33.1 created, APK archived (SHA-256 4b76f9b9…), same as the installed build. Tests 28/28.

- Control 1.33.0 (versionCode 70), owner's suggestions applied:
  - "Novità" card at the top of Panoramica on first open after an update (local fixed notes, closes with "Ho capito", key `whatsnew.seen`);
  - `check:publication` now also checks the Material Symbols catalog (`generate-android-symbols.js --check`);
  - `npm run android:tag [-- --push]`: tag `control-<version>` on HEAD, refused when there are uncommitted Android changes or the tag already points to another commit.
- Checked on the phone: card at the top of Panoramica with bullets aligned to the text; after "Ho capito" it does not come back even after a force-stop and relaunch. Tests 24/24, `check:publication` OK (1062 files + symbols). Operation now: commit, tag `control-1.33.0`, push commit and tag.

- 1.32.0 installed on the phone, then 1.32.1 and 1.32.2. Checks on the phone:
  - real generation (48.7 s, cold start after the restart);
  - "Metti in coda" during generation;
  - zone edit end to end (only the zone changes);
  - "Annulla" in Modifica mode.
- Fixes:
  - section transition ghost misaligned when the tab strip scrolled (position re-read every frame);
  - predictive back brings Panoramica into view;
  - the keyboard closes when scrolling (owner's request);
  - zone edit with denoise 1, GrowMask 12 and the composite on a blurred mask (no straight edge; the requested content now appears).
- Background reacting to load: on the phone the colour changes only by 1–3 levels during a generation (server GPU telemetry low/peaky): too subtle, to be strengthened.
- Operation now: coordinated restart (image service), install 1.32.2, check keyboard and zone, commit, `.SITE` not affected (no web change).
- Zone check with denoise 1 (lighthouse + "una grande luna piena"): the moon appears, edge blended, but the zone becomes a night-sky panel out of tone with the sunset. Denoise 0.93 tried on the phone: still a blue panel. Moved to DifferentialDiffusion (noise mask = blurred mask, denoise 1) + edit rewriter that keeps lighting/time of day/palette: verified on the phone, the full moon blends into the sunset sky with no edge, ready in 34.9 s. Tests: android-client/security contract, visual-android, server-console, image-generation-service 58/58. Server restarted (coordinated procedure) and ready.
- Control 1.32.3 (versionCode 68): composer button "Modifica zona" on one line (maxLines 1 + ellipsis), new Material "Gesture" icon (catalog refreshed from the pinned revision, other hashes unchanged) for "Disegna la zona" and the zone edit. Built, installed on the phone and checked: "Modifica zona" on one line with the full edge, new icon visible on both buttons. Symbol check OK; android-symbols/client/security/visual + image tests 51/51.
- Control 1.32.4 (versionCode 69): more visible reactive sky. BUSY colours brighter (centre 36,118,124), halo widens up to +45%, GPU peaks decay by half per reading, and an image generation started from Control lights the sky immediately (local load 0.85). Checked on the phone: backdrop 10,30,31 → 22,78,83 during a generation, back to 12,34,36 when finished. Android tests 22/22.
- Publication check OK (1059 files) and push of main to origin (c14f278..828cfff, 22 commits). This checkpoint line stays local until the next commit.
- Still open: the prompt stays in the field during generation (it is cleared at the end); "volpe artica" produced a canid closer to a coyote (prompt fidelity to evaluate).

- Server:
  - edit restricted to a drawn zone (`mask`: LoadImageMask + SetLatentNoiseMask + ImageCompositeMasked);
  - PNG output without tEXt/iTXt/zTXt/eXIf/tIME (the ComfyUI workflow no longer leaves the server);
  - pairing code 2 min, 10 total failures and it is cancelled (`pairing.revoked`);
  - "Nuovo dispositivo" notification on the Console;
  - image warm-up at habitual hours (`image-habits.json`).
- Web:
  - quick prompts and slash commands without trailing colons;
  - Markdown/Projects/Search/Voice lazy-loaded, entry 357.7 kB (budget lowered to 360 kB).
- Control 1.32.0 (versionCode 65):
  - sky that reacts to load, dynamic glass while scrolling, bloom transition between sections, predictive back;
  - Images: 8 styles, queue of 4, version history with comparison, "Disegna la zona";
  - share target "Modifica con NexusNXS" (SEND image/*);
  - "Stato server" widget 4×1 (local data only);
  - expanded baseline profile.
- Weekly scheduled task `nexusnxs-dependency-audit` (npm audit, read-only).
- Emulator (swiftshader_indirect, without Vulkan, hosts mapped to the server):
  - verified dashboard online;
  - real share from Files → Images in Modifica mode with "Foto importata";
  - zone drawing;
  - widget in the picker and on the home screen with status, CPU/GPU/RAM and thumbnail.
  - Fixes found:
    - "Modifica" button that looked inactive after the import and turned it off (it is now "Annulla" while active);
    - "Aggiornato" time clipped in the 1-row widget (moved next to the header);
    - generic widget preview and duplicate name (`previewLayout`, label "Stato server").
  - Limit: qemu crashes on the host (access violation, no FATAL in the app) after a few minutes, more often with animations on and the PC's RAM at 81–96%. So the sky, bloom and predictive back are checked on the phone, not on the emulator.
- Gates:
  - `npm test` 1375/1377, 0 failures;
  - `check:ui` 39/39, 15/15 resolutions;
  - `check:overlap`;
  - `check:sections`.
- Published:
  - `.AI` 7b19f6f;
  - coordinated restart, Server ready in 87 s;
  - `.SITE` 4ff1877;
  - `verify:release` green (e2e 118 passed);
  - production f15ac58f.
- Live checks:
  - entry `index-Chzd9l5s.js` 357,702 B and lazy chunks reachable;
  - CSP with nonce, HSTS preload, nosniff;
  - `/.env` and `/.git/config` 404, `/api/admin` 401.
- Still open:
  - install 1.32.0 on the phone (wireless debugging not discoverable via mDNS);
  - on the phone, check the sky, bloom, predictive back, the "Nuovo dispositivo" notification and a real zone edit on ComfyUI (the mask path is covered by unit tests, not yet by a real generation).

## Control 1.31.0 + web: living charts, grid gallery, before/after, progress notifications — 28 November 2026

- Control 1.31.0 (versionCode 64), installed via ADB (wireless debugging is now on a new port, found via `adb mdns services`). Each item checked on the phone with screenshots:
  - Panoramica:
    - each new sample scrolls in continuously, and the end point slides to the new value along the curve;
    - CPU/GPU/RAM values count up like a counter (`Motion.countTo`);
    - reduced motion is respected.
  - Gallery:
    - 4-column grid (first 2 rows, then "Mostra tutte");
    - opening is a shared transition: the thumbnail flies in the window overlay to the preview, which scrolls to just under the tab bar.
  - Before/after:
    - for an edit or 2K, the source is stored in `img-*.src`;
    - "Confronta con l'originale" (Material `compare` icon added to the pinned catalog) or hold the image: the original fades in with a PRIMA badge.
  - Notifications:
    - "Modifico l'immagine…" while in background: silent, indeterminate, with a timer;
    - then "Immagine pronta" with a preview (private visibility; the public version has no image).
  - Fixes found on the phone:
    - empty band under the image (the original layer took its natural height);
    - "Modifica" left the text field under the tab bar.
- Web: "Prima/dopo" slider on edits and 2K, in the lazy GeneratedImage chunk; entry 378.9 kB.
- Gates: typecheck; budget and Android contract 19/19; APK built (lint OK).
- Operation now: commit, coordinated restart (serve the new web-dist), browser check of the web slider, `.SITE` sync and promote.

## Image edits, GPU arbiter, live site preview, LLM eval — 27 November 2026 (IN PROGRESS, source not committed)

- Source (uncommitted, base 4bf5713), focused tests green:
  - image edit by words and 2K upscale (Z-Image img2img, denoise 0.75 / 0.33 at 4 MP);
  - `/api/guest/images/warm` pre-warm while typing;
  - GPU arbiter: Ollama models released before rendering, ComfyUI `/free` after, chat model reloaded in background;
  - measured live: 59 s → 9.6 s per image, edit 7–10 s, 2K about 40 s;
  - live site panel: auto-opens while an HTML page is written, versions v1…vN, desktop/tablet/phone widths.
- Operation now: `ollama pull gpt-oss:20b` (12.85 GB) and `qwen3.5:9b` (6.10 GB), authorised by the owner ("Fai tutto").
  - Then the agent eval suite on the dedicated 11435 runtime against qwen3:14b.
  - Promote only if better.
- Android Control 1.30.0 (versionCode 59), source written:
  - fifth section "Immagini" (owner-only `POST /api/images/generate`): create, edit, 2K, voice, gallery, share via FileProvider, save to Pictures/NexusNXS;
  - launcher shortcuts "Crea immagine" and "Immagine a voce".
  - Voice: Control never captures audio (contract "senza voce"), so "Detta" opens the keyboard for system dictation; RecognizerIntent removed.
  - Contract narrowed on purpose: EditText allowed only in ImagesSection, which opens no endpoint of its own (only `ConsoleSession.requestImage` → `/api/images/generate`).
  - Icons Share/Edit/OpenInFull added to the pinned Material Symbols catalog via `generate-android-symbols.js --refresh` (only 3 additions).
  - Preview APK built and signed (`release-android/NexusNXS-Control-1.30.0-nexus-control.apk`); lint PASS.
  - ADB install PENDING: the phone is visible over mDNS but `adb connect` is refused → wireless debugging needs re-pairing by the owner.
- Web: GeneratedImage is now an on-demand chunk (entry 378 kB < 380 kB budget).
- Gates (27 Nov): npm test 1368 pass / 0 fail / 2 skip; typecheck; check:ui 39/39 + 15/15; cloud:check; check:overlap PASS.
- qwen3.5:9b downloaded (pull resumed after a stall at 100%). Agent eval running on the CPU-only 11435 runtime: `qwen3.5:9b qwen3:14b gpt-oss:20b`, log in the session scratchpad. Reference: gpt-oss:20b already scored 34/39 FAIL (8 Nov, GPU).
- Published: source 4a4772b; coordinated restart (ready 96 s, flag removed); `.SITE` 33471c9 shell `index-DKULpJYp.js`, verify:release PASS, promoted version 448e07e8 (13 routes verified).
- Phone re-paired by the owner; Control 1.30.0 installed and verified on device: launcher shortcut opens Images with the keyboard, real images created (cold 61.7 s, then 34.5 s).
- Diagnosis of 34.5 s: render itself ~9 s; the rest was the chat model reloading right after every image (21–47 s) and the next image's prompt rewrite waiting for it.
- Fix (in progress): 30 s "image window" — ComfyUI keeps the GPU between close images, prompt rewrite skipped while the chat model is out, any chat request takes the GPU back at once (`aiRuntime.beforeRequest`), keep-warm paused. Rewrite budget 25 s → 12 s.
- Control 1.30.2: power dock hides while the keyboard is open; actions in a 2×2 grid (labels no longer wrap per letter); bottom glass replaced by a continuous dark fade (the quarter-resolution blur drew a lighter band with a hard edge over buttons); "Larga" format label.
- a109fe3 published with a coordinated restart (ready 69 s). Phone re-test: first image after the restart 35.1 s (chat model still loading after boot), next image inside the window **7.9 s**.
- Control 1.30.3 installed and verified on the phone:
  - a fresh launch (also after removal from recents) always opens Panoramica from the top; section and scroll are restored only when Android recreates a backgrounded app;
  - a cold launcher shortcut pre-selects Images before the first draw (before, it could land on Panoramica);
  - 2×2 action grid and gallery checked visually.
- Control 1.30.4 / web (source, uncommitted, base 0a1179b) — three new features:
  - web: edit intensity Leggera · Media · Forte (denoise 0.55 / default / 0.88). Each alternative sits beside the original, so the next edit starts from the image you chose. The logic is an on-demand `intensify` chunk (entry 378.9 kB);
  - Control: a "Immagine pronta" notification when an image finishes with the app in the background; tapping it opens Images;
  - server: `POST /api/images/warm` (console scope only) calls `prime()` — GPU to ComfyUI and weights loaded when Images opens, at most every 90 s.
  - Panoramica charts fixed (`SparklineView`):
    - the right edge used to cut the halo of the last point and the area below the curve sharply;
    - now there is right headroom, the area fades at both ends, and the curve is one smooth stroke with no seams between segments;
    - verified on the phone with a zoomed screenshot.
  - Gates: npm test 1372 pass / 0 fail / 2 skip; typecheck; check:ui 39/39 + 15/15; check:overlap PASS; Android contract 12/12.
  - APK 1.30.4 (versionCode 63) installed via ADB, SHA256 723435AD…4759.
  - 4d88c2b committed; coordinated restart (ready 70 s, flag removed).
  - Phone measure: 27.7 s, because the 30 s window had closed before Crea (prompt typed 40 s after opening). Fix: a window opened by priming lasts 120 s (`primeGraceMs`); a chat request still takes the GPU back at once.
  - 2e15f1e committed; coordinated restart (ready 172 s, flag removed). First image after opening, 3 min after the restart: 18.0 s (27.7 s before the fix; the chat model was still loading after boot).
  - `.SITE` 4594f71 shell `index-CLq7N18d.js`:
    - verify:release 118/118 (a first run was interrupted by the session teardown: browser workers exited, not test failures);
    - promoted version 9f8b5865 (13 routes);
    - live: 200, CSP/HSTS/nosniff/frame present; `/api/images/warm` and `/generate` give 401 without auth.
  - Cleanup authorised by the owner ("Sì, elimina tutto"):
    - via the runtime API: models `gemma4:26b-a4b-it-qat`, `gpt-oss:20b`, `qwen3.5:9b` and the duplicate tag `hf.co/unsloth/Qwen3.8-27B-GGUF:UD-Q3_K_XL`; the deep model `qwen3.8:27b-ud-q3_K_XL` is kept;
    - files: installers 0.3.38–0.3.41, APKs 1.28.0–1.30.3, qa-artifacts, user Temp older than 7 days, recycle bin of Z:.
    - Done: 34.7 GB freed on Z: (33.51 GB models + 1.16 GB files); Z: now has 263 GB free.
    - Verified: 0 missing blobs across all remaining manifests (qwen3.8 kept intact), chat qwen3:14b answers, `/readyz` 200, ComfyUI 200.
    - User Temp had nothing older than 7 days.
  - Root folders `Z:\NXS` and `Z:\NexusNXS-Runtime` are junctions into `[AI]`. `Z:\NexusNXS-Models` holds only small catalogs; its `blobs` is a junction to `.ollama\blobs`. All three are needed: the GPU loader and Ollama reject paths with square brackets (see `docs/SERVER_OPERATIONS.md`).
- Power buttons were never tapped and no PIN was entered.
- Live check: ai.nexusnxs.com 200 with the new entry, CSP/HSTS/nosniff/frame headers present; `/api/images/generate` and `/api/images/capabilities` answer 401 without auth; no secrets or PC references in the diff.
- Next steps:
  1. Android install once ADB is re-paired;
  2. eval result → promote only if better;
  3. commit;
  4. coordinated restart;
  5. edge sync and promote.

## Image generation in the chat, 25× faster images — 17 November 2026 (07c8bde + acb29e8; server restarted)

- Publication:
  - coordinated restart with `maintenance.flag` (removed): ready in 60 s;
  - the live probe rewrote an Italian request into a rich English prompt: 23.6 s cold, 12.4 s warm,
    including the LLM;
  - site shell `index-B9tifvOg.js` committed on `.SITE` (b7837c1); `verify:release` is running.
- Live after the promotion (server restarted twice, about 60 s each):
  - public request for "logo minimal di un gufo blu … ORBIT": 20.7 s warm, the text "ORBIT" is correct;
  - the first request after the restart took 122 s, because it waited for the cold load and the warm-up
    queue;
  - the refiner sometimes drifted into Chinese (e.g. "线条"). CJK is now stripped unless the request
    contains it;
  - `npm test` 1355 pass / 0 fail (2 skipped); typecheck clean.
- PC power-off at the end of the block, explicitly requested by the owner on 17/11. Everything was committed
  first; the site and edge are published. While the PC is off, the public app shows the server as
  unreachable, as expected.
- Still to do: desktop and paired image generation (an IPC path). The VRAM is shared: qwen3:14b plus
  Z-Image fp8 swap between requests, so warm times measure 12–21 s.
- Z-Image-Turbo PROMOTED (config `local-image-runtime.json`, previous SDXL kept under `previous` for rollback):
  - downloaded and verified: sizes and SHA-256 match the Hugging Face linked ETags; files are in
    `diffusion_models`, `text_encoders` and `vae`;
  - isolated comparison: 4 prompts, same seeds, 1024²;
    - SDXL Turbo: 4.5–5.6 s warm;
    - Z-Image fp8: 11.9–13.3 s warm, 119 s cold;
    - Z-Image follows instructions much better (flat minimal logo, window light, natural photos); text
      rendering is good on both;
  - `weightDtype: fp8_e4m3fn` halves the diffusion VRAM, so it coexists with the LLM in 16 GB;
  - licence: Apache 2.0, replacing SDXL Turbo's non-commercial licence;
  - the image-service start now launches a hidden 512² warm-up (`verify-local-image-generation.js`, now
    family-aware: 4.6 s warm).
- Z-Image-Turbo download notes (authorised by the owner on 17/11, about 18.3 GB):
  - support committed (acb29e8): family `z-image` with a separate encoder and VAE, file names validated;
  - the config stays on SDXL Turbo until an isolated comparison is done;
  - download in `.services/comfyui/downloads/z-image-turbo`: parallel ranged chunks, because the xet
    bridge stalls on a full GET; sizes are checked after assembly;
  - next step: move the files to `diffusion_models`, `text_encoders` and `vae`, compare quality and time
    on the same prompts, then update `config/local-image-runtime.json` (family, textEncoder, vae with
    `expectedBytes`) and restart the image service.

- Cause of "it cannot generate images": the server endpoint `/api/guest/images/generate` worked, but the web
  UI never called it.
- Web chat:
  - `web/src/imagine.ts` recognises `/immagine …` and natural requests ("genera un'immagine di…",
    "disegnami…", "create an image of…"); questions, diagrams/charts and code (SVG/HTML) stay in the chat;
  - the format comes from the words: portrait 1024×1536, landscape 1536×1024, square by default;
  - `GeneratedImage.tsx` shows an aurora canvas with elapsed seconds, then the image with zoom, download,
    a variant and the prompt actually used;
  - images are stored only on the device (IndexedDB) and deleted with their conversation or with "clear all".
  - Desktop and paired: `generateImage: null` for now (no IPC path yet).
- Server: `src/ai/image-prompt.js` plus `gateway.onImagePrompt` (wired in register-ipc). The fast model rewrites
  the request, in any language, into a detailed English SDXL prompt (no thinking, 220 tokens). Any error or a
  25 s timeout falls back to the original text. The result is returned in `X-Nexus-Image-Prompt`.
- Speed (`manage-local-image-service.ps1`): `--use-pytorch-cross-attention --cache-lru 12`.
  - Measured: sampling took <1 s; the time went into reloading the checkpoint and the split-attention VAE.
  - 1024²: 82 s → 11.5 s cold, 3.5 s warm. 768²: 2.6 s. ComfyUI service restarted (only the image
    service).
- Verified:
  - focused tests 85/85; typecheck clean; `check:ui` 39/39;
  - browser probe (1440 and 390): create, refined prompt, zoom, Esc, download, reload from IndexedDB;
    0 errors.

## Voice captions, focus mode, Ctrl+. shortcuts — 17 November 2026 (server restarted; edge published 08088443)

- Publication:
  - coordinated restart with `maintenance.flag` (removed afterwards): ready in 50 s, readyz 200;
  - the public web (edge) gets the new shell with the site release;
  - the site release is BLOCKED by `verify:security`. Advisory GHSA-fc5q-39xc-vjpf (high, ReDoS) affects
    picomatch ≤ 4.0.7, the latest release, so no fixed version exists;
  - picomatch comes only through vite/tinyglobby at build time and is absent from `dist/` (grep: 0). It is
    not suppressed: this needs the owner's decision, or an upstream fix.
- Control on the phone: the installed 1.29.1 (versionCode 58) equals `release-android/NexusNXS-Control.apk`.
  The device gate stopped at the start because the phone is locked (no settings changed, no PIN entered).

- Shortcuts sheet: `Ctrl+.`, a single key on the Italian keyboard (`Ctrl+/` stays as an alias). Updated in the
  palette, the profile menu and the list.
- Focus mode (`Ctrl+Maiusc+F`, the palette, the topbar exit icon, `Esc`):
  - hides the sidebar, the topbar contents and the welcome text;
  - keeps the core, the conversation, the composer and the window controls;
  - stored per device in `localStorage` (`web/src/focus.ts`).
- Voice captions (`caption.ts`, `VoiceCaption.tsx`):
  - while NexusNXS speaks, the current sentence appears under the core and the words light up as they are
    spoken; the glow follows the voice level;
  - the position is estimated from the seconds of audio played (`Player.elapsed()`): 14.5 characters/s until
    synthesis completes, then the measured rate;
  - hidden from screen readers, since the answer text is already on the page.
- Bug fixed: `stop()` after `finish()` closed the AudioContext twice ("Cannot close a closed AudioContext").
- Verified:
  - `npm test` 1350 pass / 0 fail (2 skipped);
  - `check:ui` 39/39; visual web 24/24 and core 91/91;
  - browser probe (mocked synthesis, 1440 and 390): `Ctrl+.` opens the sheet, focus on and off with `Esc`,
    captions 6/6 visible and advancing, 0 errors.
- Phone: re-paired by the owner, ADB connected (wireless).

## Full check-up after the PC restart — 17 November 2026

- Server: readyz is 200 both private and public after the reboot. The Core runtime is on the port derived from
  the Core PID.
- Desktop: the UI starts and connects to the Core runtime (logs and connections). It has not been inspected
  visually: desktop control is unavailable in this session.
- Bug fixed — cold start of the UI:
  - after boot the first opening takes 4-5 s, but the Presence waited 3 s (the headless fallback 4 s), so
    Control got a false "Interfaccia NexusNXS non avviata in tempo" while the window was opening;
  - both waits are now 10 s, below the 12 s bridge action limit;
  - test in `system-presence-lifecycle.test.js`.
- Core reactions:
  - WebGPU (system Chrome, real clock): the pointer changes the frame; offline lowers mean light from 1.07
    to 0.60 and cools the hue;
  - Canvas 2D: same behaviour (0.137 → 0.079);
  - 0 page errors.
- Synthesised voice: real Web Audio in Chromium; `createPlayer().level()` is 0 before playback, follows the
  envelope during it (0.03–1.0) and is 0 after stop.
- Control:
  - the phone is visible over mDNS, but `adb connect` is refused because wireless debugging needs re-pairing
    by the owner (no PIN entered);
  - emulator (swiftshader): 3/3 identical to the baselines (portrait, font 130%, landscape), offline state
    only, since the emulator is not paired;
  - the emulator closed afterwards (processes stopped, adb stopped). An emulator started from a tool command
    that then ends can be killed with it, so start and test it in the same command.
- Cross-browser (Playwright 1.62.1: Chromium, Firefox 1538, WebKit 2336, downloaded with the owner's OK into
  `.toolchains/playwright`):
  - web app (web-dist, closed network; home + conversation at 1440 and 390): core visible, palette, no
    overflow, 0 page errors in all three. In WebKit the core runs on the main thread;
  - live site (`/`, `/desktop`, `/downloads`, `/security` at 1440 and 390): 0 overflow, 0 page errors;
  - in WebKit there are two console messages, both benign and not site bugs:
    - the app's viewport says `interactive-widget`, a Chromium/Android key that Safari ignores. It is kept;
    - "Refused to apply a stylesheet" appears only after `page.screenshot()`. Playwright injects an inline
      `<style>` and the nonce CSP correctly blocks it; loading and scrolling without screenshots give 0 errors.
  - The Windows build of WebKit renders Inter slightly lighter, but the computed weights match Chromium. This
    is no substitute for a test on real Safari/iOS.

## Shared versioned core, reactive core, `?nxs-qa-time` — 16 November 2026 (published: Server restarted, edge 109c26b5)

- Live check: core 1.1.0 (WebGPU, worker), Online, 0 console errors.
- The desktop UI was reopened on the new Core runtime.
- The PC was then shut down at the owner's explicit request.

- `web/src/nexus-core.ts` (`NEXUS_CORE_VERSION` 1.1.0, no dependencies) is the single source for:
  - breath, zoom and bloom/collapse;
  - state energies;
  - pointer reaction (`pointerInfluence`, `pointerTilt`);
  - server mood (`coreMood`);
  - `qaTime`.
- Real-time adapter: `core-breath.ts`, verified to match the previous formulas exactly (< 1e-12).
- The site vendors it via `.SITE/scripts/sync-nexus-core.mjs`, with version and sha256 in the header. A site test
  checks integrity and equality with the canonical module. `particle-drift.ts` re-exports it and
  `SiteMotionRuntime` uses its `qaTime`.
- Reactive core:
  - the core tilts towards the pointer and grains near the hand brighten, fading in 1.2 s (WebGPU and Canvas
    2D, shared formulas);
  - with the server offline it turns colder and dimmer (energy capped);
  - it breathes with the synthesised voice while speaking (`createPlayer().level`) and with the microphone
    only while listening;
  - fixed in passing: a stale mic level could stay on after recording.
- `?nxs-qa-time=<s>`:
  - one fixed frame in the worker too, with `data-qa="ready"` and `data-core-version`;
  - a new core-suite check (`qa-time-fermo`) captures twice with the real clock and gets identical frames.
- Probe (real clock, Canvas 2D): the pointer changes the frame; going offline lowers mean light from 0.137 to
  0.079 and turns the hue colder; 0 page errors.
- Checks:
  - typecheck;
  - `npm test`: 1345 pass, 0 fail;
  - UI 39/39;
  - visual web 24/24 and core 91/91, existing baselines unchanged;
  - startup budget: 364 kB.

## Neutral copy, guest hardening, desktop runtime — 16 November 2026 (published: server restarted, edge 5dcdb280)

- Copy: user-visible text speaks of "server" and "dispositivo", never the owner's computer or personal details.
- Gateway hardening:
  - guests receive only messages written for them (`guestSafeError`), otherwise a generic 503 or a stream
    error;
  - unauthenticated public non-API paths return 404, API paths return 401 with a neutral text.
- Desktop "Offline" fixed:
  - cause: the separate desktop UI (`NEXUS_MANAGED_OLLAMA=0`) looked for the runtime on the default port,
    where nothing listens;
  - fix: `coreRuntimeBaseUrl` now derives the Core runtime from the live `headless-server.lock` (loopback
    only, endpoint locked);
  - verified live: the reopened UI connects to the Core runtime;
  - limitation: a UI left open across a Server restart keeps the previous port until it is reopened.
- Security:
  - `security:gate`, ASVS map, `security:regression`, hygiene, private-knowledge lint and `audit:tooling`
    are green;
  - site: the dev-only minimatch advisory (typescript-eslint) is fixed with an override to 11.0.4; audit
    shows 0 findings and lint passes.
- Checks:
  - typecheck;
  - `npm test`: 1339 pass, 0 fail.
- Cleanup: the regenerable Android build was removed via `cleanup-workstation.ps1`.
- Release-safe chunks (`web/src/chunks.ts`):
  - a tab left open across a publication that cannot fetch a chunk of the removed build reloads once per
    build;
  - no reload when offline or when sessionStorage is unavailable;
  - tests: `tests/web-chunks.test.js`.
- Checks: UI 39/39 (15/15 resolutions), visual web 24/24 and core 90/90, `npm test` 1341 pass with 0 fail.
- Server restarted after a8950a8 (ready in 53 s); readyz 200; public 404s are neutral.
- Published:
  - the Server serves `index-Baqub-eQ.js`;
  - edge 5dcdb280 is verified live (Online, 0 console errors);
  - the desktop UI was reopened on the new Core runtime.
- Next step: the shared versioned core and the reactive core, with the `?nxs-qa-time` hook in
  `Core.tsx`/`core-render.ts`.

## Automatic visual regression (15 November 2026, source only)

- Follow-up:
  - `scripts/visual/lib/{baselines,diff,edges}.js` now have two `#region`s each, and `check:sections`
    passes;
  - the 10 visual unit tests pass.
- Site 171af14:
  - baselines re-approved on build bb759c5;
  - `?nxs-qa-time` is opt-in (`--qa-time`) because it was not repeatable: 0.3–0.7% between two runs. The
    frozen clock alone gives 0.000%.
- Stopped here at the owner's request (PC shutdown); no new blocks.

- Commands, from `docs/VISUAL-REGRESSION.md`:
  - `npm run qa:visual`: web app and particle core, with web-dist served by vite preview with the network
    closed and the APIs mocked;
  - `qa:visual:core`;
  - `qa:visual:android` (emulator, or `--phone` read-only);
  - `qa:visual:selftest`;
  - `qa:visual:approve -- <suite> [names]`;
  - in `.SITE`: `npm run qa:visual` (commit 64e5e48 on website).
- Baselines live in `qa-artifacts/visual-baselines/`; this is the only versioned content of qa-artifacts.
  - web: 24, covering home/conversation/panel/settings × 1440/1024/390 × dark/light;
  - core: 18;
  - android: 3, emulator offline screens;
  - site: 20.
- HTML reports: `qa-artifacts/visual-runs/<suite>/report.html`.
- Core check: on the canvas alone (transparent background, the stage still clipping), alpha must stay ≈0 in a
  2 px band along the edges of the visible area (canvas ∩ stage ∩ viewport). Covered:
  - phases: entrance, composed, bloom, max zoom, recomposition, collapse;
  - poses: hero and ambient;
  - widths: 1440, 1024 and 390;
  - backends: WebGPU (system Chrome) and Canvas 2D (pinned Chromium).
  - Result: 90/90 clean.
- Determinism:
  - frozen Playwright clock and core on the main thread;
  - seeded `Math.random`.
  - Two consecutive runs gave 0.000% on web, core and site.
- Proven against real regressions:
  - The selftest sabotages a copy of the compiled build, restoring SPREAD 1 and removing the fades. Cut
    particles were detected on the 390 px edges (alpha peaks 80–98 vs a limit of 12).
  - A composer shifted by 6 px fails the web suite.
  - The sabotaged build is deleted afterwards; the sources were never touched.
- Agreed contract: `?nxs-qa-time=<s>` (frozen core time, `canvas.dataset.qa='ready'`). The web/desktop session
  accepted it for the next core block; until then the worker path is not captured.
- Android:
  - emulator-5554 was closed by another session (VRAM); restart it only with
    `scripts/start-android-emulator.ps1` and kill it afterwards;
  - the swiftshader rendering may require re-approving the 3 baselines (captured with GPU host);
  - the phone is supported read-only with `--phone`. It was locked, so it correctly refused and nothing was
    captured.
  - Possible leftover state: the emulator was killed during my second run. Its restore may have been skipped,
    so at the next boot check animation scales, font_scale and demo mode.
- Next:
  - when `?nxs-qa-time` lands, add the worker capture;
  - add `qa:visual` to the pre-release gates.

## Release 0.3.43 — desktop self-updating Preview (15 November 2026, OPEN: not published)

Outcome, 15 November evening (the PC is shutting down at the owner's request):
- Nothing has been published for 0.3.43: no GitHub release, the site was not touched, and the
  service was not restarted. The live feed stays on the previous Preview.
- `main` holds the bump 0.3.43 (4949c30) and the two fixes that unblocked the gate:
  - b48bb9c: `@module` header in `scripts/start-android-emulator.ps1`;
  - fa870f6: `managed-ollama-runtime` test on a free port; it used to hit the real Ollama on 11435
    and failed while the server was running.
- Third run of `release-all.js --public-only --channel=preview` on fa870f6: check PASS, npm test
  1326 tests, 1323 pass, 0 fail. It stopped at `ai:evaluate:gate` with ENOENT on `package.json`,
  because the worktree `.AI-release-0342` had been removed during the build by the 0.3.42 closing
  block (d35a2ca). The leftover folder (qa-artifacts, vendor, web, web-dist) remains to delete.
- The `.SITE-release-0343` worktree was removed, clean and without commits.
- To resume:
  - create a new clean worktree on main, then `npm ci`, `node node_modules/electron/install.js`,
    robocopy vendor and `npm run build:web`;
  - run `release-all.js` with `.toolchains` on PATH and `NEXUS_SERVICE_URL`;
  - then manifest refresh, verify-bundle, founder:package and publish-github-preview;
  - site: sync-ai-shell `--source-root`, then sync-public-release `--tag=v0.3.43-preview.1`,
    commit, release:prepare, release:promote, push website;
  - coordinated restart, then verify the live feed with `verifyRemoteReleaseFeed`.

Original plan:

- Owner request: publish the new Preview. It ships 3801bd8 (automatic signed updates, the
  "Aggiornamento pronto" toast, rollback) on top of 0.3.42 (core in a worker), whose site promotion
  was still pending.
- Operation:
  - bump 0.3.43 on main;
  - build in the clean worktree `Z:\[AI]\NexusNXS\.AI-release-0342`, moved to the bump commit
    (`.AI` and `.SITE` still hold other sessions' uncommitted work);
  - `release-all.js --public-only --channel=preview` with full verify, then manifest refresh and
    verify-bundle;
  - publish-github-preview → v0.3.43-preview.1;
  - coordinated service restart (maintenance.flag);
  - site from a clean `.SITE` worktree: sync, prepare, promote, push website.
- Expected check: nexusnxs.com/updates/preview serves a signed manifest at 0.3.43 that verifies
  with the app's Preview key.
## Control 1.28.0: runtime health, accessibility, core aligned — 15 November 2026 (committed)

- Gateway: `telemetrySnapshot()` now carries `runtime` (phase, managed,
  reachable, last24h counts, lastRecoveryAt, model names/bytes, vramBytes,
  watchdog counts) through `sanitizeRuntimeHealth`, with its own 5 s cache;
  `/internal/observability` uses the same sanitizer, still fresh per call.
  Only reaches Control after the next coordinated server restart.
- Control Sistema: new "RUNTIME AI" card with Salute (phase + slowdowns and
  recoveries in 24 h, textual and coloured warning when blocked or
  recoveryFailed > 0), VRAM and models in memory, updated live.
- Accessibility: buttons min 48 dp; button heights elastic (min height, no
  fixed LayoutParams) in gate, dock and confirmations; info rows read as one
  TalkBack item; tabs announce "Sezione X, n di 4, selezionata"; gate lock
  text contrast 3.5:1 -> AA; app tiles allow 5 lines at font >= 150%.
- Core: ControlCoreView uses the web phases (stagger seed*.16+.04+(1-y)*.07),
  breath ramp after 1.2 s, the web ENERGY table with time-based convergence,
  energy-driven spin/shell wave, radial fade to zero at the view edge.
  Voice state is not in Control's channel (presence contract exposes only
  app states): follow-up.
- Verified: build + lint OK (APK SHA-256 99453AB0…1BB2, versionCode 56);
  `npm test` 1326 tests, 1324 pass / 0 fail / 2 skipped; gateway file 78/78;
  Android contracts 20/20. Emulator: gate at font 200% without cuts, Riprova
  196x50 dp, reduced motion 6 frames in 5 s. Phone (installed 1.28.0):
  connecting core with no edge cuts, dashboard and Sistema OK, tabs 48 dp
  with "Sezione X, n di 4", dock 58 dp. Screenshots in
  `qa-artifacts/control-emulator/1.28/`.
- Not verified yet: the RUNTIME AI card on a real snapshot (needs the
  coordinated server restart); dashboard at font 200% (emulator is not
  paired, the phone's font setting belongs to the owner).
- Next: after the server restart open Sistema on the phone and check Salute,
  VRAM, models; voice state for the core needs a presence-contract field.

## Desktop updates itself to every signed Preview — 15 November 2026 (committed, no release yet)

- Goal: the installed desktop app must never stay on an old core. Takes
  effect from the first Preview published with this code (installs on
  0.3.42 or older still use the manual "Aggiorna" flow once).
- `update-manager.js`: the automatic check (12 s after start, then every
  30 min) downloads straight away in the background. It only starts after
  the Ed25519 manifest, latest.yml and the rollout policy have been
  verified. electron-updater checks the installer's SHA-512 and size
  against the signed data; unsigned or `manual-preview` builds never
  download. The manual check and "Aggiorna" work as before. Without
  "Riavvia ora" the update installs at the next close
  (`autoInstallOnAppQuit`).
- UI: background states (available/downloading/error) stay invisible. When
  the update is ready, a small toast "Aggiornamento pronto · Riavvia ora"
  appears top right under the header (`data-variant="toast"`). Visibility
  logic is in the pure module `web/src/update-visibility.ts`.
- Rollback (`update-rollback.js`, reuses `update-health.js` through
  `onEvent`):
  - When a version becomes healthy, its NSIS installer
    (`%LOCALAPPDATA%\nexusnxs-updater\installer.exe`) is copied with its
    SHA-512 to `nexusnxs-updater\rollback\` as the restore point.
  - A downloaded version is "on trial" from its first start. Two unclean
    starts or crashes before it becomes healthy mark it as blocked and
    rerun the verified restore point silently
    (`--updated /S --force-run`).
  - If the restore point is missing or altered, nothing runs.
  - Only the desktop app counts starts (`bootGuard: !headlessMode`).
  - Health tracking stays local even with
    NEXUS_DISABLE_UPDATE_HEALTH=1.
- Verified:
  - `tests/update-auto-preview.test.js` (8 tests). End to end with the
    real electron-updater against a fake Preview feed on loopback, signed
    with the real release functions. Covers: real download plus digest,
    toast only when ready, "Riavvia ora", replaced installer refused,
    another key's signature, unsigned distinct and missing signature
    refused, cohort deferred, two failed starts leading to rollback and a
    block. Also unit tests for rollback, health and visibility.
  - `npm test`: 1324 tests, 0 failed. `tsc --noEmit` OK.
  - Toast checked visually in the web shell.
- Not verified: a real install and rollback on the installed app (they need
  a published Preview). `check:sections` fails only on
  `scripts/visual/lib/*`, which is the visual-tests session's work in
  progress; the files from this block pass.
- Next: publish the next Preview, then check the toast and the restore
  point on the PC.

## Android emulator for Control — 15 November 2026

- The owner authorized the download. Into Z:\[AI]\NexusNXS\.toolchains\android-sdk:
  - cmdline-tools 23.0 (commandlinetools-win-16111833, SHA-1 verified
    57d04f2d…5e9d) in cmdline-tools\latest;
  - system-images/android-36.1/google_apis/x86_64 r04 (1.8 GB download,
    4.3 GB on disk).
  - Android SDK license accepted only for these packages. Note:
    sdkmanager 23 uses names with slashes.
- AVD `NexusControl_Pixel9_API36` (pixel_9, 4 GB RAM) in ~/.android/avd.
  RULE (15 November 2026): never `-gpu host`. With host rendering the
  emulator held ~10 GB of the RX 9070 XT's VRAM, qwen3:14b no longer fit
  and the server stayed in "warming". Start it only with software
  rendering: `scripts\start-android-emulator.ps1` (forces
  `-gpu swiftshader_indirect`); the AVD config.ini also has
  `hw.gpu.mode=swiftshader_indirect`. Close it as soon as the checks end
  (`adb -s emulator-5554 emu kill`). The emulator is for functional checks
  only; frame measurements (gfxinfo) are done on the real phone over ADB.
- The emulator is outside the private network and not paired, so
  Control 1.27.0 shows the "PC non raggiungibile" gate. Useful for the gate
  without touching the server.
  - Checked: the "Riprova" wave stays inside the button.
  - With the system animations at 0: 0 frames drawn at rest, the arc
    stays still.
  - 340 dp width (density 508) and font at 130%: everything wraps
    without cuts.
  - Screenshots in qa-artifacts/control-emulator/. The emulator settings
    were restored afterwards.
- Frame timing on the emulator does not count (virtual 60 Hz display, jank
  inflated); the phone measurements remain authoritative. Not testable on
  the emulator: the dashboard (it needs device pairing) and "Server spento"
  (it needs /rescue/status reachable).

## Control 1.27.0: refinements and frame budget — 15 November 2026 (committed, installed on phone)

- Base e2dda4c. Measured with gfxinfo on a Galaxy S25 (SM-S931B,
  Android 17, 120 Hz) by scrolling and switching sections, never touching
  the dock. Scripts and output are in qa-artifacts/control-frames/. All
  numbers are the deadline-based jank metric.
- Bar glass (ControlBackdropView): it was the main source of jank. Each
  band did 2 offscreen passes (blurred node plus saveLayer with a DST_IN
  mask), and the recording took in the whole page.
  - Now: one pass per band. Base, content and mask are recorded inside the
    blurred node, and the recording is clipped to the band. The cosmic base
    covers the sharp text under the title, which used to show through.
  - Diagnostic proof: Panoramica scroll is 1.7% janky without glass and was
    3.8–5.7% with the old glass; the new glass is at 2.9–3.2%.
- Sistema: the single card three screens long (GPU 13–14 ms per scroll
  frame) is now split into groups: Workstation, Processore e grafica,
  Memoria, Rete, Archiviazione, Prestazioni AI, Sicurezza. After the split:
  GPU P90 7 ms, frame P90 19→14 ms, jank 0.35%.
- Presence-dot breath: capped at 30 updates/s, with setRequestedFrameRate
  on API 35+. Idle Panoramica went from 475 to 216 frames in 4 s, same
  visible cycle.
- Section switches App↔Servizi: P90 6 ms, Panoramica↔Sistema: P90 9 ms.
  Tab row: P90 6 ms. Cold start: 77–85 ms.
- Focus: app tiles and tabs keep the focus ring after re-rendering (shared
  surface NexusUi.pressable), and tiles rebuild only when their state
  changes. Tile status wraps to 3 lines ("Aperta · UAC limitato" no longer
  truncated). History shows "ieri"/the date for older entries.
- Offline gate: without a recovery point on the PC there is no longer a
  disabled "Riaccendi il server" button. The guard in startServerFromGate
  and the biometrics are unchanged.
- Checks: npm test 1314, 1312 pass, 0 fail, 2 skipped; android contracts
  19/19 (new 1.27 test). Build + lint Preview OK, 0 errors, the 3 usual
  warnings (log qa-artifacts/control-1.27.0-build.log).
- APK: 1.27.0 / 55, SHA-256 D0D21AB1…6652, installed via ADB. No AVD on
  the PC (nothing downloaded).
- Not tested on device: reduced motion (the owner has to turn on "Rimuovi
  animazioni"), the offline gate and the power confirmations (never against
  the real PC/server). The ADB link dropped at the end of the measurements.

## Control 1.26.0: monolithic Activity split into screens and components — 14 November 2026 (committed, installed on phone)

- Base b1acf2d (Control 1.25.0). NativeMainActivity.java has gone from about
  3,300 lines to about 500 and now only coordinates the other pieces. Native
  Views are kept, not Compose: Compose would need Kotlin, make the APK heavier
  and slow the cold start, and the Canvas drawing would have to be rewritten.
- New classes: ConsoleSession (token, rotation, hardware proof, HTTP without
  redirects, /rescue), LiveTelemetry (SSE), ConsoleShell (shell, dock,
  materialization, predictive back), DashboardScreen plus
  Overview/System/ServicesSection, DesktopApps, PowerConfirmations (biometrics,
  Riavvia/Spegni, Arresta server), OfflineGate (PC unreachable vs server
  stopped, Riaccendi), DeviceAuthenticator, OperationalAlerts,
  SafeActionHistory, Formats. The `ui/` package holds NexusUi (kit, pill tabs,
  withEdgeLight), Motion (reduced motion, frame budget, waveChildren, breathe)
  and the Canvas views (NexusGateView, MetricGaugeView, SparklineView,
  MaterializationView, ControlCoreView, NexusGlyphDrawable) on a shared
  NexusCanvasView base.
- Not renamed, on purpose: the NativeMainActivity class and its
  SharedPreferences "NativeMainActivity", which NotificationWatchJob and
  SecureTokenStore read.
- Android tests now read all the sources instead of the single Activity. No
  security guarantee was removed; the pattern counts (rotate, challenge,
  rescue, authenticateThen, FLAG_SECURE, no redirects) match the base.
- Checks: npm test 1304 tests, 1302 pass, 0 fail, 2 skipped. Android
  contracts 18/18. assemblePreview and lintPreview OK (0 errors, 3
  pre-existing warnings). Log: qa-artifacts/control-1.26.0-build.log.
- APK: 1.26.0, versionCode 54, 621,557 B (+1.9 KB), SHA-256 40E016CC…6630.
- No AVD emulator on the PC: ~/.android/avd is empty and there is no
  system image. Nothing has been downloaded.
- 15/11: the owner turned wireless debugging back on. 1.26.0 is installed
  via ADB (versionCode 54) and cold start took 79 ms. Panoramica (live
  data, gauges, charts), Sistema (specs, tab row reveal), App (6 tiles with
  status, close foreground app) and Servizi (counters, Arresta server, last
  operations) checked, with restore of the last section. 0 crashes and no
  app errors in logcat. Screenshots in qa-artifacts/control-1.26.0-device/.
- Not tested on the device, on purpose: Riavvia/Spegni/Arresta server and
  their confirmations (never against the real PC/server), the offline gate
  (it would need the server stopped) and reduced motion (it would mean
  changing the phone's system settings). These stay covered by the contract
  tests.

## Control 1.25.0: core breath aligned with web/desktop, wave entries, directional sections — 14 November 2026

- `android/shared-motion/.../NexusCoreBreath.java`: exact Java port of
  `web/src/core-breath.ts` (same PERIOD 11, RATE 0.8 → ~13.75 s cycle, same
  bloom/collapse constants, per-particle stagger, zoom). A contract test
  reads the web constants and fails if the two drift apart.
- `ControlCoreView` (connecting screen) now moves on real elapsed time, not a
  fixed step per frame: before, at 120 Hz it spun twice as fast as at 60 Hz.
  New 96-grain Fibonacci sphere (48 on low budget, 36 offline) that blooms
  and collapses with depth shading; rings and orbit nodes follow the zoom.
- Presence dot breathes with the same inhale/zoom (time-based ValueAnimator,
  stops itself when detached or when animations are off).
- `waveChildren`: wave entry (rise + settle from scale .965, accelerating
  step `NexusMotion.waveDelay`). On the dashboard the wave runs through the
  cards of the active section, not the single container. Section change
  slides in from the side of the chosen tab (forward right, back left).
- Reduced motion / animator scale 0: every block final immediately, core
  composed and still. Folder icon frame moved from 33 ms to 16 ms.
- Checks: npm test 1300 tests, 1298 pass / 0 fail; android-client-contract
  10/10 with the new breath-alignment test; assemblePreview + lintPreview OK
  (log qa-artifacts/control-1.25.0-build.log).
- APK 1.25.0, versionCode 53, SHA-256 73054438…665B, installed via ADB on
  the phone (wireless); app launched with no crash. Not seen on screen: the
  phone was locked, so frame pacing at 120 Hz is not measured yet.
- Next: owner looks at the connecting core and a section change on the phone.

## Motion for web app and desktop, in step with the core's breath — 14–15 November 2026 (Preview 0.3.41 published)

Release 0.3.41 (a66fa5d on main, which includes 463b387 Control 1.26.0 and the Server
Console commits):
- Gates on that tree: npm test 1304 tests, 1302 pass, 0 fail, 2 skipped; npm run check
  PASS (bundle 374480 B); check:ui 39/39 + 15/15; build:renderer OK.
- `release:public:preview` verify passed in full: AI eval gate, voice, Electron smoke,
  shutdown, soak 250 cycles (0 orphan requests, heap +0.11 MB), audit:runtime.
  Two environment gotchas: Grype is only found with `Z:\[AI]\NexusNXS\.toolchains` on
  PATH (otherwise "Scansione Grype Ollama non riuscita"), and build:win needs
  `NEXUS_SERVICE_URL=https://ai.nexusnxs.com`. Artefacts were then built with
  `release-all.js --public-only --channel=preview --skip-verify` on the same commit:
  installer verified (signature still waiting for a publisher certificate), SBOM 331.
- release:manifest:refresh (5 artefacts), release:verify-bundle PASS, founder:package.
- main pushed (379f9ec..a66fa5d). GitHub v0.3.41-preview.1: 9 assets verified server-side.
- Service-only restart with maintenance.flag: ready in 33 s; local 32145/32147, public
  readyz 200 and healthz 200; the local gateway serves the new UI. Flag removed.
- Frames measured before publishing the site (`node scripts/measure-ui-motion.mjs`,
  Chrome headless with WebGPU on the AMD GPU, 240 Hz → vsync 4.2 ms, 1440×900 DPR 1,
  report in qa-artifacts/ui-motion-frames.json):
  - core breathing, full 14 s cycle: p50 4.2, p99 4.5, max 8.3 ms, 0 long tasks;
  - phone 390×844, 8 s: p99 4.4, max 4.4 ms, no frame over 1.5 vsync;
  - sheets and palette ×5: p99 4.4, max 8.4 ms;
  - send + 6 s streaming: p99 4.4, max 24.9 ms (one frame at send: welcome → thread
    and core hero → ambient);
  - conversation switch ×8 (View Transitions): p99 8.4, max 20.7 ms, about 1.5 long
    frames per switch, 0 long tasks. These are the frames in which the View Transition
    freezes the snapshot and React mounts the new conversation; nothing moves on screen
    then. Removing the blur from the snapshots did not change this (p99 8.3, max 29.2),
    so the released CSS stays as is and web and desktop remain identical.
  - Limits: headless measures main-thread rAF intervals, not the OS compositor.
- Desktop measured in real Electron (15 November, `npx electron
  scripts/measure-desktop-motion.js` after build:renderer): Electron 43.8.3 / Chromium 150,
  real renderer-dist on nexus://, real preload, window shown without focus on the 240 Hz
  monitor (DPR 1), synthetic IPC (service ready, two conversations, the same streamed
  answer), no server. Two runs, report in qa-artifacts/desktop-motion-frames.json:
  - core breathing 14 s: p99 4.4, max 4.4–4.5 ms, no frame over 1.5 vsync, 0 long tasks;
  - narrow window 720×800: p99 4.4–4.5, max 4.6–8.4 ms;
  - sheets and palette ×5: p99 4.4, max 12.5–16.6 ms;
  - send + streaming: p99 4.4–4.5, max 29–33 ms (send moment);
  - conversation switch ×8: p99 12.4, max 29–42 ms, about 2 long frames per switch,
    0 long tasks. Same pattern as Chrome: the frame in which the View Transition
    captures and React mounts the new 14-paragraph conversation. During it the core
    stops for 30–40 ms, once per switch. Possible follow-up: a performance trace of the
    switch (Markdown render vs snapshot capture).
  - Gotcha: destroying the last window quits Electron, so the script keeps the app alive
    with an empty `window-all-closed` handler.
- Site: sync-ai-shell + sync-public-release --tag=v0.3.41-preview.1 → `.SITE` c18ceb4
  (unit 49/49) → release:prepare (e2e 38/38, candidate de09987a) → release:promote
  (production a7921689, 13 routes verified) → website pushed.
- Live after promote: ai.nexusnxs.com serves the new UI through the edge;
  nexusnxs.com/updates/preview release-manifest.json and latest.yml 200 at 0.3.41.
- Not verified: an installed 0.3.40 updating itself to 0.3.41 on this PC; the
  installer is still unsigned (publisher certificate pending).
- Conversation-switch frame shortened (15 November, on main, NOT yet in a release:
  0.3.41 still has the old version, web and desktop identical):
  - Diagnosis (trace + timing): React mounts the new conversation in ~3 ms and the main
    thread never exceeds 4.6 ms. The GPU was the bottleneck (FinishPaintRenderPass up to
    17 ms). With View Transitions off the first switch was just as heavy: on every switch
    AnimatePresence replayed every message's entry animation, including the blur of a
    tall answer, on top of the full-page root snapshot and the blurred snapshots.
  - Fix: `AnimatePresence key={conversation.id}` (the open conversation's messages do not
    re-enter one by one; new messages still animate); `:root { view-transition-name: none }`
    with the name on `.scroll` (snapshot clipped by the scroller, so the core keeps moving
    during the switch); no filter on the snapshots (opacity, translate, scale).
  - Without View Transitions there are now zero long frames, even on the first switch.
    With them: one 8.3 ms frame per switch for the capture, under one vsync at 60 Hz.
  - Chrome, switch ×8: p99 8.4 → 4.4 ms, frames over 2 vsync 14 → 4, max 20.7 → 16.6 ms.
  - Electron (two runs): p99 12.4 → 4.4 ms, frames over 2 vsync 16–17 → 5–6. A single
    29–33 ms frame remains on the first, cold View Transition only.
  - Checked mid-transition: the crossfade stays inside the conversation area, the top bar
    and composer are untouched, the core is live.
  - Gates: npm test 1302/0 (2 skipped), check PASS (bundle 374485 B), check:ui 39/39 +
    15/15, build:renderer OK, web-motion 3/3 with new assertions.
- Superseded the same day by the 0.3.42 work below (no View Transitions at all).

### Preview 0.3.42 — the core never stops, and is no longer "closed in a box" (15 November 2026)

Owner requests (relayed by the Core and NEXUSNXS sessions): remove the 30–40 ms core pause on
conversation switch; the core looked boxed in because particles vanished at a hard edge.
- Core in a worker: `web/src/core-render.ts` (shader, WebGPU/Canvas renderers, adaptive engine,
  no DOM), `web/src/core-worker.ts` (OffscreenCanvas), `web/src/Core.tsx` (host: sizes, visible
  area, reduced motion, visibility, UI breath). The canvas is transferred only after the worker
  module has loaded; if it fails (no OffscreenCanvas, or /assets unreachable from the edge's
  offline shell) the same engine runs on the main thread. Worker file: assets/core-worker-*.js
  (8.9 kB), served by nexus://app (script-src 'self') and by the gateway /assets (worker-src
  'self'); Vite `worker: { format: 'es' }` in both configs. Breath stays aligned: host and
  worker use the same absolute start time (timeOrigin + now).
- Diagnosis: 0 long tasks on the main thread; the stalls were in the pipeline (View Transition
  capture, raster). A main-thread rAF core waits for them, a worker core does not.
- Conversation switch without View Transitions: the keyed thread and title enter with
  compositor animations (thread-in, title-in). Assistant entry without blur (opacity, y, scale).
- First send of every launch: trace showed 3 Skia programs compiled cold in the GPU process
  (cache_miss, driver link ~26 ms; the on-disk shader cache does not keep them between launches,
  verified with a persistent profile and a clean quit). During that time no frame leaves the
  GPU process, worker included. `GpuWarmup` (App.tsx) paints those generating-state effects in
  2 px at 1% opacity for 900 ms at startup, so they compile with the rest of the startup.
- Not boxed: canvas = 2× the core box (SPREAD), centred, the core keeps its size. Particles fade
  in light and size from 0.56 to 0.97 of the canvas radius and within 64 px of the clipping
  container's visible edges (`u.clip`, measured every 10 frames); same fade in the Canvas
  fallback. Bitmap sized for the ambient scale (1.25) and reassigned only when it really
  changes: no surface reallocation on hero → ambient.
- Measured in real Electron (240 Hz, DPR 1, `npx electron scripts/measure-desktop-motion.js`,
  two runs; the script now also reports the core's own frame intervals from the worker):
  - core at rest 14 s: core p99 4.4–4.5, max 4.4–4.6 ms, 0 frames over 2 vsync;
  - narrow 720×800: core max 4.4–4.5 ms, 0 over 2 vsync;
  - conversation switch ×8: core max 5.0–5.1 ms, 0 over 2 vsync (before: 29–42 ms once per
    switch); page max 16.7 ms, 1–2 frames, 0 long tasks;
  - sheets and palette ×5: core max 12.5 ms, 2 frames over 2 vsync;
  - send + streaming: core max 12.6–16.6 ms (before 29–37), 4–7 frames over 2 vsync.
  - A live wallpaper process uses the GPU on this PC: isolated 8–30 ms frames in idle
    scenarios come and go between runs.
- Chrome headless (WebGPU, `node scripts/measure-ui-motion.mjs`): worker in use; core at rest
  and phone 390×844 0 frames over 2 vsync; switch core max 8.4 ms (1 frame); sheets 12.5 ms
  (3); streaming 12.5 ms (2).
- Screenshots at full bloom (desktop, worker): qa-artifacts/core-wide-home.png,
  core-narrow-home.png, core-wide-chat.png, core-phone-home.png: particles dissolve into the
  background, no hard edge.
- Gates: npm test 1314 tests, 1312 pass, 0 fail, 2 skipped; npm run check PASS; check:startup
  378649 B (limit 409600); check:ui 39/39 + 15/15; build:renderer OK.
- Remaining: sheets and the first send still cost 2–7 frames over 2 vsync (12–17 ms) on the
  core, from the GPU process; next step would be tracing the sheet veil's backdrop blur.

Release 0.3.42 (7b61a51 on main = 38dd378 core + 272c143 runtime health panel + version bump),
in progress, 15 November evening:
- Built from a clean git worktree `Z:\[AI]\NexusNXS\.AI-release-0342` (detached at 7b61a51), because
  other sessions had uncommitted work in `.AI` (desktop auto-update: update-health/manager/rollback,
  bootGuard in bootstrap.js, UpdateCard and related web files; visual tests: scripts/visual/).
  Worktree setup: full `npm ci` (no junction), `node node_modules/electron/install.js` (the Electron
  binary is not installed by npm ci here), robocopy of vendor/whisper, kokoro, python, ollama.
  The worktree must sit beside `.AI` (brand:check reads ../.site), and needs `npm run build:web`
  before verify (a gateway test expects web-dist).
- `release-all.js --public-only --channel=preview` with full verify: PASS (npm test 1316 tests,
  1313 pass, 0 fail; startup bundle 378649 B; SBOM 331). release:manifest:refresh (5 artefacts),
  release:verify-bundle PASS, founder:package OK.
- GitHub v0.3.42-preview.1 published, assets verified server-side.
- Web: the clean web-dist was mirrored into `.AI/web-dist` (the origin serves /assets per request,
  including core-worker-D7oTJFFA.js). Service NOT restarted: `.AI` still runs uncommitted code of
  the auto-update session, and the public "/" comes from the edge shell anyway.
- Site: sync-ai-shell `--source-root` = the worktree, sync-public-release --tag=v0.3.42-preview.1
  → `.SITE` 8cbe5d7 (local, not pushed). release:prepare refused: untracked
  `.SITE/scripts/visual-regression.mjs` from the visual-tests session. Owner chose to wait for the
  other sessions to commit before continuing.
- Site, later: my 8cbe5d7 reached origin/website (pushed along with 64e5e48). release:prepare
  from e4f8460 passed (e2e 40/40, candidate aa59071e), but release:promote was refused because the
  visual-tests session rewrote scripts/visual-regression.mjs and 20 site baselines (22:47,
  uncommitted). Not promoted: the auto-update session is releasing 0.3.43 and will promote the
  site; do not overlap. So nexusnxs.com/updates/preview never served 0.3.42; 0.3.42 exists only
  as the GitHub release.
- Worktree: unregistered from git (`git worktree remove --force` + prune), but the folder
  `Z:\[AI]\NexusNXS\.AI-release-0342` is still on disk: an Ollama started there by the release
  verify (ollama.exe serve, 127.0.0.1:11435, since 18:06) was still serving the live service (it
  loaded a model at 22:49), so I did not stop it. After the next reboot delete the folder
  (`rmdir /s /q`); it holds only generated outputs and a copy of vendor/.
- Service not restarted in this block (see above).
- Next (new session): the four blocks requested by NEXUSNXS — shared versioned core module (the
  site already uses the same falloff and `?nxs-qa-time`), reactive core (voice, thinking,
  pointer, server state), web code-splitting (main chunk 478 KB → < 250 KB with LCP/INP), and
  accessibility with axe. Add the `?nxs-qa-time` hook in Core.tsx/core-render.ts as agreed with
  the visual-tests session.

Same UI for web and desktop (`web/src`). One motion language in `web/src/motion.ts`:
- Startup budget: framer-motion's `domAnimation` features moved to a lazy chunk
  (`motion-features.ts`, loaded by `LazyMotion` right after start). Entry bundle
  409529 → 374480 bytes (limit 409600); lazy chunk 37.3 kB. Web build stays a single
  inlined bundle.
- One shared spring. Sheets (settings, shortcuts, pairing, projects, Control Center)
  rise and settle; the veil fades in longer than it fades out; the side panel slides
  in from the right; the command palette drops in on a stiffer spring.
- Messages: the question springs from the composer corner; the answer materialises
  from blur to sharp, and the filter is removed at the end (`filter: none`).
- Conversation switch (View Transitions): the outgoing thread dissolves with a blur,
  the new one rises into place, the title slides up. Never with reduced motion.
- The thread rises in when it first appears. While an answer streams, a point of
  light breathes at the end of the text.
- Composer: soft border/glow transitions; send button lift and press; stop icon
  turns in.
- The UI breathes with the core: `Core.tsx` writes `--core-breath` (−1…1) only on
  `[data-core-breath]` elements (HUD rings, composer, "Cosa creiamo?"). Bloom widens
  the rings and lights the composer; collapse tightens them. Only scale, opacity and
  background position. With reduced motion the value stays 0. (The canvas already had
  `data-breath`, hence the distinct marker name.)
- Checks: tests/web-motion.test.js 3/3 + core-breath 2/2; npm test 1303 tests, 1301
  pass, 0 fail, 2 skipped; check:ui 39/39 + matrix 15/15; typecheck; check:knowledge;
  check:startup. `npm run check` is red only on check:sections for
  scripts/open-server-console.ps1, another session's uncommitted work.
- Browser (vite preview): custom View Transition animations confirmed on the
  thread/title pseudo-elements; the palette spring runs after the lazy features
  load; measured breath −0.903 → HUD scale 0.955; 375 px wide with no horizontal
  scroll. Reduced motion was not emulated in a browser: covered by the global CSS
  rule, MotionConfig and the existing skip in `transition()`.

## Breathing core for web app and desktop — 14 November 2026 (committed, desktop release pending)

- `web/src/core-breath.ts` (+ WGSL twin, compact on purpose: shader text is not
  minified and counts toward the startup budget). Same breath as the site:
  ~13.75 s cycle alternating bloom (sphere and HUD rings expand into a
  swirling nebula, zoom in) and collapse (spiral into a dense heart, zoom
  out), per-particle stagger, C²-continuous. WebGPU and Canvas fallback use it;
  reduced motion keeps the core composed. The idle 30 fps halving was removed
  (the core now moves continuously); halving under GPU load stays.
- Checks: tests/core-breath.test.js 2/2; typecheck; build:renderer; startup
  budget 409529 bytes (limit 409600, after compacting the shader text);
  check:ui 39/39 + 15/15; WGSL compiled on the real AMD adapter with no
  messages and a valid pipeline; WebGPU captures over a full cycle.
- Not done: desktop installer release. Full gates are red only because of
  other sessions' uncommitted work (android-client-contract on
  NativeMainActivity.java, check:sections on scripts/open-server-console.ps1),
  and main already carries another session's unpushed commit. Next: release
  0.3.41 once those land; the live ai.nexusnxs.com gateway serves the new core
  after the next service restart (the edge fallback shell already has it).

## Control 1.24.0: new style in the inner screens, redundant buttons removed — 14 November 2026

Owner request: the best modern graphics in every inner screen too, and no
useless buttons.

Removed:
- "Verifica server" in Servizi, plus `verifyServer()`. Status now updates by
  itself through live telemetry and the offline gate.
- The "Controllo privato: Connesso" row, which was always true when visible.
- The "Ultimo controllo" row in Sistema, which repeated the live timestamp.

New style:
- Section tabs: the active one is an ice→cyan pill; the others are glass
  with a light line on the top edge.
- CPU/GPU metrics sit inside a load ring (`MetricGaugeView`, red above
  90 %) that animates to each new value.
- Charts have a fading area under the curve and a glowing point on the last
  value.
- Dividers fade at the sides; progress bars use a luminous gradient.
- App tiles and the memory card get the top-edge light line.
- Confirmations (Arresta server, Riavvia/Spegni) and "comando inviato" share
  one layout (`renderEmblemScreen`) with the animated gate emblem: a red tone
  for confirmations, converging arcs for a sent command.
- Reduced motion is respected everywhere: static images, and values set
  without animation.

Tests:
- android-client-contract updated: "Verifica server" must not exist; the
  offline escalation is checked.
- Full suite: 1299 tests, 1297 pass, 0 fail.

APK 1.24.0, versionCode 52, SHA-256 5F6B260F…6E4F, installed via ADB.

Checked on the phone:
- Panoramica, App and Servizi on the first 1.24.0 build. Servizi no longer
  has "Verifica server".
- The last build only adds spacing before "Arresta server", larger rings and
  no shadow on the tabs. It was installed but not seen on screen: the owner
  was using the phone.
- Incident: a tap of mine at (664,338) landed on the "Light Circles" banner of
  another app in the foreground and opened its promo screen. Nothing else was
  touched. Screenshots with personal data were deleted.

## Control 1.23.0: offline gate, server restart from the phone, redesign — 14 November 2026 (verified)

Owner request: block all of Control while the PC is offline; when only the
server is down, still block everything but offer "Riaccendi il server"; refresh
graphics, animations and transitions.

How the two states are told apart:
- Control reaches the PC through Tailscale Serve at nxs-core-01.
- No answer at all means the PC is unreachable.
- An HTTP answer without the Core means the PC is on and the server is off.

Restart path:
- New `src/remote/server-rescue-gateway.js`. It is hosted by the Desktop Bridge
  (presence-bootstrap.js), which stays alive while the Core is down.
- It listens on loopback 127.0.0.1:32149 only.
- Tailscale Serve mount, tailnet only: `/rescue` → 127.0.0.1:32149/rescue
  (`tailscale serve --bg --set-path /rescue …`).
- Routes:
  - `GET /rescue/status`: core online/starting/offline, ownerStopped, canStart.
  - `POST /rescue/challenge`: purpose `server-start`.
  - `POST /rescue/start`: device token (Console scope), plus an enrolled
    hardware key signature, plus a biometric prompt on the phone.
- The device registry is re-read from `.nexus-data/data/remote-access.json` on
  every request, so a revocation applies at once.
- Fails closed: devices without an enrolled key are refused (428). One start
  per 60 s; a second tap while starting does nothing.
- The start runs `scripts/manage-headless-server-task.ps1 -Action start`
  (coordinated manager, not modified), hidden through `conhost --headless`.
  `start` also removes `server-stopped.flag`; the button says so.
- Log: `.nexus-data/logs/server-rescue.log`.

Control (NativeMainActivity):
- Gate screens: verifying, PC unreachable, server off (deliberate stop or
  not), restart in progress.
- New `NexusGateView` emblem:
  - eclipsed ring when the PC is unreachable;
  - cold pulsing core when the server is off;
  - converging arcs while it starts.
- Polls `/rescue/status` and rejoins the dashboard by itself once the Core is
  online.
- Redesign:
  - screens enter as a cascade, only on screen entry, never on telemetry
    refresh;
  - button focus state is drawn inside the button shape;
  - disabled buttons show at 44 % opacity;
  - a thin light line runs along the top edge of cards and primary buttons.
- Reduced motion turns all of this off, and the gate is then a static image.

Deployment done:
- Desktop Bridge restarted through the coordinated lock request. The new PID
  logs "Punto di ripristino server attivo" on port 32149.
- Tailscale Serve mount added.
- APK 1.23.0, versionCode 51, same debug certificate as before, installed on
  the phone via ADB. Final hash in the verification block below.
- Checks:
  - rescue and android-client-contract tests pass 17/17;
  - full suite `node scripts/run-tests.js`: 1299 tests, 1297 pass, 0 fail.

Verified live on the phone (owner authorised, 14 Nov, SM-S931B):
1. Server stopped with `manage-headless-server-task.ps1 -Action stop` (flag
   created). Control showed "Server NexusNXS spento", including the
   deliberate-stop message.
2. "Riaccendi il server" → biometric prompt confirmed by the owner →
   presence.log "Riaccensione server richiesta da Control" (ownerStopped
   true). The flag was removed, ports 32145/32147 came back, and Control
   returned to the dashboard by itself.
3. "PC non raggiungibile": simulated by turning Tailscale Serve off for about
   15 s and relaunching Control. The PC-offline gate appeared, then the
   dashboard came back once Serve was restored. The Serve config was restored
   identical: `/` → 32145, `/rescue` → 32149.
   - Limit: an already open live stream survives Serve going off. With a real
     PC shutdown the stream times out (35 s); three telemetry failures then
     send the dashboard to the gate (new escalation in
     handleTelemetryFailure).
4. The Riavvia/Spegni buttons in Control were not touched.

Fixes found during the test:
- The dashboard only showed "Dati non aggiornati" and never blocked. Now three
  consecutive failures lead to the gate.
- `conhost --headless` exits at once with 0. The "starting" state is now
  cleared only by an exit with an error.
- Motion durations are now tokens (`NexusMotion.CASCADE_STEP` and
  `CASCADE_TRAVEL_DP`), as required by the android-client-contract test.

Note: the Desktop Bridge was restarted again at 11:13 (at the server start).
The running process is newer than the last change to the rescue gateway.
`request-headless-shutdown` returned "process-offline" against the new lock,
so it was not needed.

Final APK: 1.23.0, versionCode 51, SHA-256 3A95EF2A…A27D, installed via ADB.

## Server independent from the desktop app — 13 November 2026 (in progress)

Owner request: closing the desktop app must never stop the server.

Verified live:
- The Core is "NexusNXS Server": boot task, S4U, restart 999 every minute.
- Process chain: svchost → pwsh → node → electron --server → ollama →
  llama-server. The desktop UI is a separate process chain (WMI/cmd).
- So closing the UI does not touch the Core.

Gap fixed (source):
- If the UI started while the Core was down (restart window, crash), it
  started its own gateway. Closing it would then stop the public service, and
  the Core would find its ports taken.
- Now src/infrastructure/electron/core-service.js wakes the "NexusNXS Server"
  task (schtasks /Run) and the UI stays a client. tests/core-service.test.js.

Added:
- scripts/server-watchdog.ps1 plus the "NexusNXS Watchdog" task, every 2 min
  (manage-headless-server-task.ps1 -Action install-watchdog; `install`
  includes it, `remove` removes it).
- Rules:
  - ready → reset the failure count;
  - task stopped → start it;
  - not ready for 3 checks in a row and Core older than 10 min (lock
    createdAt) → coordinated restart;
  - at most 2 restarts per hour;
  - pause while maintenance.flag is younger than 2 h, or while the manager is
    running.
- Log: .nexus-data/logs/watchdog.log; state:
  .nexus-data/metrics/watchdog-state.json.
- Releases: create .nexus-data/maintenance.flag before a planned restart, then
  remove it.

## Integrated confirmations and Control Center fix — 13 November 2026 (source, verified)

Owner reports:
- In the Control Center, the selectors were as tall as the screen.
- The confirmation popups had no graphics.

Fixed:
- Control Center: its tab content used `.panel`, the same class as the
  documents side panel. The side panel is now `.doc-panel`; the sheet has a
  fixed height, so it no longer jumps between tabs.
- New scenario control-center with a simulated desktop bridge, covering all 7
  tabs.
- Confirmations (web/src/confirm.ts + ConfirmDialog.tsx, lazy):
  - alertdialog with Cancel focused by default, Esc/outside click cancels,
    Tab stays inside the dialog, and the tone sets the colour;
  - it replaces the 4 window.confirm calls; the import confirmation now comes
    only after the archive has been validated.
- Main-process consents (tool, action, contribution, restore) use the
  integrated dialog (src/infrastructure/electron/in-app-dialog.js):
  - each request has a single-use random id, and only the requesting window's
    webContents can answer;
  - a closed window or a timeout counts as a refusal;
  - if the UI does not acknowledge within 1.5 s, the native dialog is used.
- The startup vault-error dialog stays native, because no UI exists at that
  point.

Checks: npm test 1256/0; check PASS (bundle 408211 bytes); check:ui 39/39 and
15/15.

## Block 1 review — 12 November 2026 (IN PROGRESS, source only)

Operation: complete verification of the local Qwen3 commit 1f8b3a0 (not
pushed), plus cleanup.

Found and fixed:
- `npm run check` failed on scripts/evaluate-qwen3-coexistence.js (no
  #region markers). Regions added.
- The `check` script contained an empty `node --check`. Removed.
- The startup capability still described the removed desktop pet window
  (multiDisplay, adaptive placement). It is now `surface: 'system-tray'`.
- The remaining nucleus/select-display names are the Android protocol and
  were kept on purpose for compatibility.

Measured:
- Model preload on warm service restarts is now 5–8 ms (nexus.log, 12 Nov),
  so the 104 s figure is obsolete for warm restarts. Cold-boot preload has
  not been re-measured.

Added:
- qa:desktop:overlay now runs at 1920/1366/1024/900/720 px. It checks that
  every visible control is inside the window and that no two controls
  overlap, and saves full-window captures.

Expected verification: npm test, check, check:ui and overlay QA all PASS
before commit; push only after that.

## Preview 0.3.39 — 12 November 2026 (PUBLISHED, verified live)

Published state:
- main pushed at 54f9477; GitHub release v0.3.39-preview.1.
- Service restarted (readyz 200).
- Site promoted as 65407b76 (website 518ece9, site tests 45/45, e2e 36/36);
  live manifest 200 v0.3.39; ai.nexusnxs.com healthz 200.

Not verified:
- Automatic update of an installed copy from 0.3.37/0.3.38 (the rollout is
  staged: 25%, then 60% after 2 h, then 100% after 6 h).
- The Authenticode signature, which is waiting for the owner's account or
  certificate.

Operation: Preview 0.3.39 release, from the owner's reports and a full visual
check.

Fixes:
- Desktop: Windows controls are now transparent (titleBarOverlay #00000000,
  56 px). The bar reserves their space with env(titlebar-area-*), so actions
  are no longer covered. The bar and the side header drag the window.
  Measured live in Electron with npm run qa:desktop:overlay, at 1366 and
  900 px.
- Live voice dot no longer clipped: only the text is ellipsized.
- Visible profile indicator (chevrons).
- Tooltips on every icon-only control: the aria-label is used as the tip,
  plus the keyboard shortcut.
- Icon buttons have more contrast and a press feedback.
- The Select component is lazy-loaded, so the startup bundle drops to
  406151 bytes, under the 400 KiB budget.
- New UI scenarios: live-voice, guest-footer, icon-tooltips.

Checks:
- npm test: 1233 tests, 1231 pass, 0 fail, 2 skipped.
- npm run check: PASS.
- check:ui: 37/37 and 15/15.
- Overlay QA: PASS.

0.3.38 is published and verified live: manifest 200, the health endpoint
answers 422/405, site e2e 36/36. Qwen3 files from the other session are not
included. Flow as for 0.3.38; the PC is NOT restarted.

## Qwen3-TTS GGUF (Vulkan + ONNX DirectML) — 12 November 2026 (MEASURED, NOT COMMITTED)

Result, with a ~10.6 GB LLM resident and idle, as in the baseline:

| | RTF | First audio | VRAM | WER |
|---|---|---|---|---|
| GGUF 0.6B | 0.18 | 252 ms | 1.2 GB | 0.078 |
| GGUF 1.7B | 0.21 | 309 ms | 1.7 GB | 0.036 |
| PyTorch 0.6B | 0.98 | 194 ms | 2.6 GB | 0.066 |
| Kokoro | 0.19 | – | – | 0.048 |

GGUF barge-in: 4–12 ms, the worker stays warm. The RTF ≤ 0.6 threshold is met.

Files touched in this block:
- New: `src/voice/qwen3-gguf-worker.py`.
- `src/voice/qwen3-speech.js`: `Qwen3GgufSpeechService`,
  `createQwen3SpeechService`, `NEXUS_QWEN3_RUNTIME`, and the `workerEnv()` hook.
- `tests/qwen3-speech.test.js`: 3 new tests.
- `scripts/evaluate-qwen3-voice.js`: `--runtime gguf`, `--vulkan-devices`, and
  VRAM read from the process tree.
- `docs/QWEN3-TTS-EVALUATION.md`.

`bootstrap.js` is deliberately untouched, so the GGUF runtime is not wired into
the app yet.

Checks:
- `node scripts/run-tests.js`: 1236 tests, 1234 pass, 0 fail, 2 skipped.
- `tests/qwen3-speech.test.js`: 12/12.

Update at 21:20:
- Bootstrap wired: done by the main session, via `createQwen3SpeechService`.
- Coexistence with `qwen3:14b` at 32K, the app runtime: measured, and it does
  NOT fit.
  - The LLM uses 13.7 GB: 12 GB dedicated plus ~2 GB spilled into shared
    memory. It runs at 15 tok/s on its own and 12.5 tok/s during TTS.
  - GGUF 0.6B TTS reaches RTF 0.77 with the LLM idle and 1.04 while it
    generates. With the decoder on the CPU it is still RTF 0.67.
  - Qwen3 can only become the default with a VRAM budget: either a smaller
    LLM context when Qwen3 is active (the owner decides), or Kokoro when the
    LLM is above ~13 GB.

VRAM rule (owner's choice, "Kokoro if VRAM is full"):
- New `src/voice/gpu-memory.js` (`VramGate`), wired into
  `createQwen3SpeechService`; bootstrap is unchanged because it already uses
  the factory. New test file `tests/gpu-memory.test.js`.
- Windows counters are read every 20 s. Qwen3 is used only when free VRAM
  (counting its own) is at least the need plus 512 MB, and other processes
  have spilled less than 1 GB into shared memory. Otherwise Kokoro speaks and
  an idle Qwen3 worker is closed.
- The state is "pending" until the first reading.
- Checked live with the 14b resident: it reports `vram-spill` and no worker
  starts.

13 November — measured on the app runtime (Ollama 17968, qwen3:14b), with
GGUF 0.6B TTS:

| | 32K (13.7 GB) | 16K (11.3 GB) |
|---|---|---|
| TTS, LLM idle: RTF / first audio | 0.20 / 294 ms | 0.24 / 315 ms |
| TTS, LLM generating: RTF / first audio | 0.33 / 455 ms | 0.26 / 363 ms |
| LLM alone | 52 tok/s | 52 tok/s |
| LLM during TTS | 23.1 tok/s | 38.6 tok/s |

- At 32K the TTS pushes 1.18 GB of the LLM into shared memory, and the
  memory stays there after the TTS closes.
- The app LLM was restored to 32K afterwards: 13.7 GB, 51.2 tok/s.
- Applied: with `NEXUS_VOICE_ENGINE=qwen3`, `runtimeTuning(..., { gpuVoice })`
  caps the LLM context at 16K on GPUs under 20 GB. Files:
  `src/ai/hardware-profile.js`, one line in `src/application/bootstrap.js`,
  and `tests/hardware-profile.test.js`.
- The script gained `--num-ctx`.
- The owner confirmed the 16K cap with Qwen3 active (13 November), and it
  is committed.

Checks:
- Focused tests (hardware-profile, gpu-memory, qwen3-speech): 24/24.
- Full suite: 1258 tests, 1252 pass, 4 FAIL, 2 skipped. The 4 failures are
  all in `tests/response-consent.test.js`, `consentDialog is not defined`.
  They come from another session's ongoing in-app dialog change in
  `register-ipc.js` (18:27), not from this work.

Open:
- Human listening of the A/B pairs: DONE by the owner on 13 November.
  - Choice: Qwen3 0.6B. It is already the default of `NEXUS_QWEN3_SIZE`, so
    no code changes.
  - Qwen3 stays opt-in (`NEXUS_VOICE_ENGINE=qwen3`). Kokoro remains the
    default voice.
  - 13 November: objective analysis of the 24 A/B WAVs (librosa, no model
    downloaded). Results are in docs/QWEN3-TTS-EVALUATION.md, «Analisi
    oggettiva dei campioni A/B».
    - No engine has artefacts.
    - GGUF 0.6B is equal to or more stable than PyTorch.
    - Qwen3 ends 1–2 of 6 phrases abruptly; this is the codec, in both
      runtimes.
    - Final fade: DONE and committed on 13 November (worker, test, this
      note; the report section rides with the voice-pack session's edits).
      - `TailCloser` in both workers: 20 ms cosine fade plus 120 ms of
        silence.
      - New test in tests/qwen3-speech.test.js; 13/13 pass.
      - GGUF 0.6B regenerated (`qwen3-gguf-0.6b-fade`): 6 of 6 endings are
        clean; first audio 312 ms, RTF 0.23, WER 0.036.
      - The PyTorch worker was covered only by the unit test.
    - Repeatable blind page: `qa-artifacts/qwen3-voice/ascolto-ab.html`
      (local).
- Installer packaging of the GGUF runtime: EVALUATED on 13 November. See
  docs/QWEN3-TTS-EVALUATION.md, «Pacchetto runtime GGUF per l'installer».
  - The 0.6B runtime needs about 1.6 GB.
  - Blockers:
    - a second Python (3.14, cp314) would have to be bundled;
    - `paths()` assumes a local venv;
    - the NSIS limit of about 2 GB, together with the full package.
  - Recommendation: do not put it in the installer. Ship an optional voice
    pack, downloaded on request, verified by sha256, and offered only on
    suitable GPUs.
  - IMPLEMENTED on 13 November.
    - Code: `src/voice/voice-pack.js`, `scripts/prepare-qwen3-voice-pack.js`,
      `config/voice-packs.json`, the pack Python in
      `Qwen3GgufSpeechService`, bootstrap, IPC and preload `voicePack*`.
    - Tests: `tests/voice-pack.test.js`, 8/8.
    - Real pack v1: 1548 MB, tar 1.63 GB, built in `release/voice-packs`
      (gitignored).
    - Installed and used from the tar: install 6.5 s, warm first block
      290 ms.
    - In Electron (isolated profile) the pack shows as installed, active and
      eligible. The voice stayed Kokoro because VRAM was full.
  - Still to do:
    - hosting, then fill `url` and `sha256` in the catalog;
    - a pinned python-build-standalone 3.14 (needs download approval).
  - Control Center button: DONE on 13 November (Sistema → «Voce Qwen3 su GPU»).
    - Download with confirmation, a progress bar across every phase,
      Annulla, «Riavvia NexusNXS» and Rimuovi with a danger confirmation.
    - New IPC `nexus:voice-pack-restart`. It relaunches only when a pack
      change is waiting, never at the renderer's will.
    - Install no longer blocks the main process: streamed sha256 and
      verification with byte progress, `tar` through spawn, async rename and
      removal. `sha256FileSync` is kept only for the prepare script.
    - Tests: voice-pack 9/9, preload-contract. Typecheck, sections and
      publication pass.
    - Real Electron QA from the 1.63 GB tar
      (`qa-artifacts/voice-pack-ui.js install|installed`, isolated profile):
      - the UI stayed responsive, with screenshots taken during extraction
        and verification;
      - phases ran extract → verify 3…97% → «Installata. Riavvia NexusNXS».
    - Not verified: narrow layout and reduced motion of the card (it reuses
      `Row` and `.plan-progress`). The restart was not clicked, since it
      would relaunch the app.

- (c) Streaming to the renderer: DONE on 13 November.
  - `src/voice/speech-stream.js`, IPC channel `nexus:neural-voice-chunk`,
    `onVoiceChunk` in the preload, and `web/src/platform.ts`.
  - New test file `tests/speech-stream.test.js`, plus the preload contract.
  - Checked in Electron with an isolated smoke profile
    (`qa-artifacts/qwen3-electron-stream.js`). With the 14b resident the gate
    picked Kokoro. Blocks arrived in order, with no duplicated audio.
  - Qwen3 itself was not exercised inside Electron, because the gate is
    closed while the 14b is resident.
- (d) Human A/B listening of `qa-artifacts/qwen3-voice/qwen3-gguf-*`: DONE
  (see above).

Two early runs were anomalous (RTF 1.4 on 0.6B, first sentence 10.5 s on 1.7B)
and did not recur. The cause is not proven; it is probably GPU contention.

Setup notes:

Operation: measure HaujetZhao/Qwen3-TTS-GGUF on the RX 9070 XT against the
PyTorch ROCm baseline. Everything third-party lives in
`vendor/qwen3-tts-gguf/` (gitignored): `src/` (repo main, codeload zip),
`llama-b11789/` (from `.toolchains/cache`, SHA-256 29502BD5…B7EC). Binding
patch: `llama.py` targets b10621; for b11789 `lazy_mode` was added to
`llama_model_params` and `moe_cache_size` to `llama_context_params`. The 40
function signatures used are unchanged. Export uses the existing verified
weights only, with no new downloads. Expected result: comparison table in
`docs/QWEN3-TTS-EVALUATION.md`. No commits.

## Preview 0.3.38 — 11 November 2026 (RELEASE IN PROGRESS)

Operation: release Preview 0.3.38 (owner: "esegui tutto … al massimo").
Contents:
- Agent with a visible plan: update-plan tool and PlanCard, up to 16 steps
  and 64 messages; agent mode stays opt-in.
- Rollout in signed stages, with an anonymous health beacon and automatic
  halt via D1 nexusnxs-update-health. Halt rule: ≥5 crashes and ratio >0.3,
  then the manifest answers 503.
- Screen context in the quick bar (Alt+S): JPEG ≤1.45 MB, one-shot file
  0600, sent to the vision model.
- Weekly memory review with Confirm / Forget.
- Search across conversations and project files: tolerant of accents and
  word endings, semantic on the PC, matched words highlighted.
- Custom Select component replacing the native <select> elements: portal,
  flip/clamp, full keyboard support.
- Styled range slider and checkboxes; opaque sheets.
- Windows signing pipeline: Azure Artifact Signing or .pfx, documented in
  docs/WINDOWS-SIGNING.md. Inactive until the owner provides an account or
  certificate.
- Focus rings contained and animated (scenario focus-contained).
- DESKTOP PET REMOVED at the owner's request ("leva il pet e qualsiasi cosa
  derivi da lui"):
  - Deleted: companion-window.js, system-presence-preload.js, pet-motion.js,
    nexus-pets.webp, presence-qa.js, verify-presence-menu.js and
    companion-window.test.js.
  - The tray loses "Mostra/Scegli pet" and gains "Domanda rapida";
    Ctrl+Alt+Space removed.
  - The Presence process now uses presence-settings.js: wake word only, plus
    remote status. Control no longer receives show/hide-nucleus or
    select-display; the protocol is unchanged, so Android stays compatible.
  - Dead code removed: src/remote/public-{artifacts, conversation-preferences,
    local-memory, web-images}.js, scripts/verify-packaged-presence.js, and an
    empty "node --check" in precheck.
  - After removal: npm test 1228/1228 (2 skipped), check PASS, check:ui
    34/34, smoke PASS.

Checks before the build:
- npm test: 1236 tests, 1234 pass, 0 fail, 2 skipped.
- npm run check: PASS.
- check:ui: 33/33 scenarios and the 15/15 resolution matrix.
- Site npm test: 45/45, plus 2/2 update e2e.

Qwen3 files from the TTS session are not in the commit. bootstrap.js was
committed with only this work's hunks; the opt-in Qwen3 code is present on
disk.

Flow: release:public:preview, manifest refresh, verify-bundle, push main,
GitHub, service restart. Site: sync-ai-shell, sync-public-release
--tag=v0.3.38-preview.1, D1 binding, release:prepare/promote, push website.
Expected live result: manifest 200 v0.3.38, POST /updates/preview/health
returns 204, and 0.3.37 updates itself. The PC is NOT restarted.

## Control notifications, real test — 13 November 2026 (VERIFIED ON PHONE)

"Risposta pronta" verified with a real generation:
- Desktop UI from source (Core delegation) started detached.
- Long question sent at 18:32:33, window minimized (not focused).
- Answer complete at 18:34:23: 13.7 k characters, about 110 s.
- Notification 3104 active on the phone at 18:34:30, about 7 s later.
- Phone locked, Control in background, its job running the long-poll.

Details:
- Channel nexus_response_ready, importance 3, ONLY_ALERT_ONCE | AUTO_CANCEL,
  vis=PRIVATE with a public version.
- The lock screen shows only "NexusNXS · Nuova risposta", with no chat
  content.
- Proof: qa-artifacts/control-notifications-real-response.png (crop of the
  notification).

Deep-link tap verified once the owner had unlocked the phone (PIN never
entered by the agent). Opaque events were injected through the real relay
(sharedDataRoot/device-notifications), not from a real proposal:
- Response (3104): tapping it opens NativeMainActivity with the toast
  "Risposta pronta: la trovi nella conversazione NexusNXS.". The notification
  auto-cancels.
- Consent (3105, nexus_consent_required, importance 4): it arrives after the
  ~21 s grace period. Tapping it at 18:39 opens Control in the foreground with
  the toast "Un'azione di NexusNXS attende la tua conferma dove l'hai
  avviata.". It then disappears from the active notifications.
- The test reference was resolved afterwards.
- Proof: qa-artifacts/control-notifications-consent-tap.png.

Real "consenso richiesto" from an agent proposal — 13 November, 18:51–19:03:
NOT delivered to the phone. The server side is fine.
- Setup:
  - Desktop UI from source.
  - Temporarily set agentMode=true and actionApprovalMode=dangerous-only
    (backup taken).
  - Request: "Crea il file qa-consenso.txt nello spazio di lavoro ...", which
    makes the agent call pc-write-file (risk high, so the consent dialog
    opens).
- Attempt 1 (18:52): Ollama returned HTTP 500 on the agent turn and the app
  fell back to ordinary chat. The model had been unloaded (GPU shared with
  the Qwen3-TTS session); the next load took 93 s.
- Attempt 2 (18:56): the proposal stayed pending for 30 s, then
  TOOL_TIMEOUT. Control's 8-minute session had ended at 18:51 (app left at
  18:42), so no event was received.
- Attempt 3 (18:58): the owner approved the PC dialog after about 15 s,
  before the 20 s grace. No notification, which is correct. The created file
  .knowledge-public/qa-consenso.txt was moved to the Recycle Bin.
- Attempt 4 (19:00): Control was opened and left just before. The proposal
  stayed pending 30 s with no approval, and nothing arrived.
- Injected check at 19:01: nothing arrived either. JobScheduler shows
  NotificationWatchJob with "Unsatisfied constraints: WITHIN_QUOTA".
  - Standby bucket 10 (ACTIVE), battery 14%, not charging.
  - The quota is used up by today's many long-poll sessions.
- Settings restored at the end (agentMode=false, full-access) and the test
  references resolved.
- Attempt 5 (23:24, with the job quota freed and the battery at 40%):
  - The UI had closed again and was relaunched.
  - The agent replied "Non è stato possibile creare il file a causa di un
    errore nello strumento".
  - No ticket in action-audit and no "Turno agentico" in the UI log, so no
    proposal and nothing on the phone.
  - Stopped to avoid taking window focus while the owner was using the PC.
  - Settings restored again (agentMode=false, full-access); no test file
    left behind.
- Cause of attempt 5: the model was still unloaded ("Servizio AI preparato"
  arrived a minute after the request). Without known tool capabilities the
  app silently falls back to ordinary chat, which invented a tool error.

REAL "consenso richiesto" VERIFIED — 13 November, 23:29–23:32:
- Setup:
  - qwen3:14b already loaded (Ollama on port 18032).
  - Temporarily set agentMode=true and dangerous-only.
  - Phone unlocked by the owner; Control opened and left just before.
- 23:29:58: the agent request was sent. The agent called pc-write-file, so a
  real ticket was created and the PC dialog opened. Nobody approved it.
- 23:30:25: NOTIFICATION_INTERRUPTION on channel nexus_consent_required,
  about 20 s after the proposal (the grace period).
  - Heads-up: "Consenso richiesto · Un'azione di NexusNXS…".
  - Proof: qa-artifacts/control-notifications-real-consent.png.
- 23:30:35: TOOL_TIMEOUT (30 s) and the ticket was cancelled. No file was
  written.
- Settings restored (agentMode=false, full-access).

Bug found: 90 s after the ticket was cancelled, the 3105 notification is
still on the phone. The withdrawal does not reach the device (or Control does
not cancel it) until the next tap. Fix it together with the timeout
alignment in finding 2.

FIX (13–14 November, NOT committed):
- `src/remote/device-notification-hub.js`:
  - list/wait responses carry `consentActive`.
  - resolve() of a consent already delivered closes the waiting long-polls
    at once.
  - Resolving during the grace period wakes nobody.
- Control `ConsoleNotifications.deliver`: when `consentActive=false`, it
  cancels notification 3105. Older servers without the field: unchanged
  behaviour.
- `src/agents/action-tools.js`: ACTION_TOOL_TIMEOUT_MS = 280 s for pc-* and
  MCP tools, instead of 30/40/180 s. This leaves time to decide after the
  phone alert and stays under the 5-minute ticket TTL.
- Tests:
  - New: device-notification-hub (withdrawal wakes the long-poll) and
    action-tools (timeout); focused set 23/23.
  - Full suite: 1274/1280. The 4 failures are outside these files:
    - 3 in voice-pack.test.js (commit 7a1dc7a);
    - the window smoke test (another session's uncommitted edits).
- APK 1.22.0 built and installed on the phone on 13 November at 23:36
  (SHA256 EFBB3581…).
- The Core was restarted by the PC reboot on 14 November at 10:33, so it
  runs the new hub.
- Live verification on 14 November, 10:43–10:52 (phone unlocked by the
  owner):
  - Real agent proposal at 10:43:23; consent active on the phone at
    10:43:49.
  - "Rifiuta" on the PC at 10:44:03; audit records cancelled, no file
    written.
  - Injected withdrawal through the real relay with a temporary log in
    Control (`NexusNotifyDbg`, since removed):
    - the long-poll returns events=0 with consentActive=false;
    - Control cancels 3105;
    - 0 active records afterwards (`dumpsys notification | grep
      NotificationRecord.*local.nexus.console`).
  - Caution: `grep 'id=3105'` also counts the notification history, so it
    is not a valid check.
- New gateway end-to-end test: an open long-poll closes with
  consentActive=false; focused set 23/23.
- Clean APK reinstalled; SHA256 identical to the 13 November build.
- Settings restored (agentMode=false, full-access).
- Known limit: the in-app consent dialog (`in-app-dialog.js`) does not close
  when the tool times out. Approving later has no effect because the ticket
  is already cancelled.

Findings:
1. With polling through JobService, Android can withhold the job for quota
   and the notification does not arrive. Robust delivery needs one of:
   - a high-priority FCM push;
   - a short foreground service while waiting for an expected event.
   It also needs a quota check before blaming the server.
2. The agent's consent dialog expires after 30 s (TOOL_TIMEOUT) while the
   grace is 20 s. A real consent notification therefore lives about 10 s and
   is useless away from the PC. Either align the timeout with the ticket TTL
   or allow deciding from Control.

Cause of the earlier interruptions: another session's QA scripts start
Electron from the same checkout, and a coordinated shutdown of UI and
Presence at 21:34 on 12 November.

## Control notifications, real test — 12 November 2026 (NOT COMPLETED)

Attempts with a real generation (phone reached over wireless ADB, Control in
background, notification monitor running):

1. Guest web app on 127.0.0.1:32147: it generated, but correctly sent no
   notification. "risposta pronta" is only for owner generations (desktop
   and associated devices).
2. Desktop UI started by a script, question pasted and sent at 21:23:30,
   window minimized. The UI process exited at 21:24:44 mid-generation (it
   was tied to the launching shell), so the answer was never saved and no
   event was sent.
3. Detached relaunches did not open a window. At 21:29 a close request shut
   a NexusNXS UI window.

Meanwhile the Presence and the "Desktop Bridge" task are no longer running;
the Core is healthy (readyz 200). Still to do: one long question from the
desktop UI the owner opens normally, with the window out of focus.

## In-app desktop update — 12 November 2026 (VERIFIED, committed)

Requested by the owner: the update must appear inside the app; the user clicks
"Aggiorna", it downloads and the app restarts itself.

Main (update-manager.js):
- autoDownload=false: the check announces `available` with version, notes and
  size.
- New IPC updateDownload (`nexus:update-download`; preload `downloadUpdate`)
  downloads with progress, transferred bytes, total and speed.
- On `update-downloaded`: status `installing`, then after 1.4 s
  quitAndInstall(silent, forceRunAfter), so the app reopens by itself.
- A periodic check never interrupts a download or restart already running;
  a failed re-check never hides an update already offered.
- A failed download becomes `error`/`download` and can be retried.
- The signed feed, rollout and health beacon are unchanged.

UI:
- New web/src/UpdateCard.tsx and update-card.css replace the pill:
  - glass card with a rotating conic aura and a progress ring;
  - morphing icons (spring), shimmer bar, percentage, MB, MB/s and time left;
  - restart veil, amber error state with "Riprova";
  - reduced motion respected, narrow layout handled.
- ControlCenter → Sistema: "Aggiorna e riavvia" button and labels for every
  status.

Checks:
- update-manager 6/6 (2 new tests: download → installing → silent restart,
  and failed download → retry);
- full suite 1230/1230 (2 skipped);
- tsc clean; hygiene and sections PASS;
- check:ui 37/37 at 15 resolutions;
- visual preview of all 5 states at desktop and 380 px width, no console
  errors.

Limitation: users reach this flow only from the release AFTER the one that
ships it. Installs at 0.3.38 receive the next version through the old flow:
background download plus a "Riavvia" pill.

## Local 0.3.27 → 0.3.38 install — 12 November 2026 (DONE)

Result: installer exit 0, NexusNXS.exe 0.3.38.0, uninstall entry
"NexusNXS 0.3.38", Start-menu shortcut unchanged, readyz 32145/32147 still
200. Old installers 0.3.35–0.3.37 (+ blockmaps, and an orphan 0.3.17
blockmap) moved to the Recycle Bin at the owner's request (~324 MB); in
release/ only 0.3.38 and its manifests remain.

Requested by the owner: remove old versions from the PC, install the current
one, updates automatic. Found: per-user copy 0.3.27 in
%LOCALAPPDATA%\Programs\NexusNXS (Start-menu shortcut); scheduled tasks use the
source checkout, not that copy. Operation: release/NexusNXS-0.3.38-Setup.exe /S
(SHA-512 equal to the live latest.yml; deleteAppDataOnUninstall=false, so
user data are kept). Expected: NexusNXS.exe ProductVersion 0.3.38, service
untouched. Public channel already at 0.3.38: installs ≥0.3.37 update
themselves; ≤0.3.36 must update by hand once (known limitation).

## Control notifications — 11 November 2026 (VERIFIED ON PHONE, committed)

Commit fbaeb56 pushed to origin/main (9f39bd8..fbaeb56), notification files
only; other sessions' work left uncommitted. GitHub CI: `npm test` red on both
OSes, as already on 9f39bd8. Cause reproduced on clean HEAD: the Funnel test in
remote-session-gateway needs `web-dist` (gitignored) and ci.yml never ran
`build:web`. Fix: `npm run build:web` before `npm test` in ci.yml; on a clean
tree the build succeeds and the gateway tests pass 75/75. Logs need GitHub auth:
the next CI run confirms the fix.

Live result: second restart ready in 50 s. Over wireless ADB on the owner's
phone (unlocked by the owner, PIN never entered), test events injected into
the real UI→Core relay reached Control in background: "Risposta pronta"
(3104, nexus_response_ready, importance 3) and "Consenso richiesto" (3105,
nexus_consent_required, high, after the 20 s grace), both visible 21 s after
injection; proof qa-artifacts/control-notifications-phone.png. Found on
Samsung One UI: watch job stayed READY without running (Android 15+ job
flexibility + "olaf" stops); fixed with setOverrideDeadline and
PRIORITY_HIGH for the first session; APK rebuilt, SHA256 9753C7BA…BDC5E,
lint 0 errors. Not verified live: a real desktop generation or real agent
proposal (synthetic relay events only; real call sites covered by tests),
tapping the deep link, behaviour after hours in Doze. Full suite
(node scripts/run-tests.js; npm cannot find node in its shell here):
1232 tests, 1226 pass, 4 fail, 2 skipped. The android-security-contract
failure was this work's new JobService; the contract now allows only that
non-exported BIND_JOB_SERVICE service (5/5 PASS). 3 remaining failures
(agent-chat x2: extra 'update-plan' tool; agent-loop fitMessages 42 vs 32)
come from src/agents/agent-loop.js and src/application/agent-chat.js edited
20:09 by another session, not by this work. Next: commit after review,
optional "battery unrestricted" advice for Samsung.

Operation: NexusNXS Control 1.22.0 (versionCode 50) gets two opaque server
events: "risposta pronta" (generation ≥20 s finished while the Control app
is in background and the desktop window is unfocused) and "consenso
richiesto" (ActionRuntime proposal still pending after 20 s grace; withdrawn
when decided, cancelled or expired). No chat/action content leaves the
server: kind, cursor, expiry and an internal deep link only.
Server: new src/remote/device-notification-hub.js; gateway route
GET /api/notifications/events (Console scope, bearer, long-poll ≤55 s,
token re-checked after wait), push on existing Console/telemetry SSE;
ActionRuntime.proposalObserver wired in bootstrap; desktop chat/streamChat
publish via announceResponseReady in register-ipc.
Android: ConsoleNotifications (channels nexus_consent_required HIGH,
nexus_response_ready DEFAULT, POST_NOTIFICATIONS + areNotificationsEnabled
checked, private lockscreen with public version) and NotificationWatchJob
(JobScheduler, non-persisted: 8 min long-poll right after leaving the app,
then single polls with backoff 1/2/5/10/15/30 min; stops on 401/403).
Checks done: tests/device-notification-hub.test.js 10/10; gateway +
action-runtime + new suite 115/115; build-android-console Preview + lint
PASS (0 errors, 3 pre-existing warnings), APK SHA256 0388F76A…59D5
installed on the phone over wireless ADB; channels verified with dumpsys;
job starts on Home and backs off on the old server's 404.
Not yet verified: live notifications end-to-end, full npm test / cloud:check.
Owner approved a service-only restart: npm run server:restart, log
qa-artifacts/control-notifications-restart.log. It also loads the
uncommitted Qwen3-TTS bootstrap.js edits (node --check PASS). Expected:
readyz ready, then live response-ready/consent notifications on the phone.
No PC reboot. Result: restart EXIT 0, server ready in 118 s (readyz ready
after 125 s). Phone job now holds the long-poll on the new route (no more
instant 404).
Gap found and fixed: with the headless Core running, the desktop UI is a
separate process with its own (non-serving) hub, so desktop chat and agent
proposals never reached the phone. New src/remote/device-notification-relay.js:
the UI writes opaque JSON files (sha256 reference, kind, duration, expiry)
into sharedDataRoot/device-notifications; the Core validates, applies and
deletes them (fs.watch + 2 s scan). Tests 12/12, focused suites 117/117,
hygiene/overlap PASS. Second service-only restart to load it, log
qa-artifacts/control-notifications-restart-2.log; then live test driven over
ADB plus the desktop app. check-source-sections fails only on
src/infrastructure/electron/update-health.js (not touched by this work).

## Qwen3-TTS evaluation — 12 November 2026 (DONE: opt-in, not default)

Update, commit "Voce Qwen3-TTS opzionale":
- The GGUF path (llama.cpp Vulkan + ONNX DirectML, vendor/qwen3-tts-gguf) is
  wired in bootstrap via NEXUS_VOICE_ENGINE=qwen3 + NEXUS_QWEN3_RUNTIME=gguf.
- Measured by the side session: RTF 0.18 on 0.6B (1.2 GB) and 0.21 on 1.7B
  (1.7 GB).
- Bootstrap-style smoke: warm first audio 262 ms; 6.6 s of audio in 1.18 s;
  stop settles in 9 ms; the first call costs 5.6 s cold.
- npm test 1234 pass / 0 fail / 2 skipped; npm run check PASS.
- Kokoro stays the default; the option is experimental.
Still open:
- TTS and LLM generating at the same time;
- human listening;
- the opt-in voice inside the running Electron app;
- chunk streaming IPC to the renderer (the app still waits for one WAV per
  segment).

Result in docs/QWEN3-TTS-EVALUATION.md. Measured on RX 9070 XT with a
~9.9 GB LLM resident and idle (another session's llama-server).
Qwen3 0.6B Base (voice clone of Kokoro im_nicola/if_sara):
- first streamed audio 194 ms median;
- RTF 0.98;
- 2.6 GB VRAM;
- barge-in settles in 69 ms with the worker kept warm;
- Whisper WER 0.066 vs Kokoro 0.048.
Kokoro: 1026 ms per complete segment, RTF 0.16. 1.7B: RTF ~1.3, 4.5 GB, does
not fit next to the LLM.
Not default because:
- RTF ≈ 1;
- the app contract is one WAV per segment, which makes perceived first audio
  ~5.5 s;
- 6 GB runtime.
ROCm fixes in the worker: MIOpen off for the decoder (RTF 2.1 → 1.0), user
profile env passed for kernel caches, os._exit because HIP teardown hangs.
Files on disk, NOT committed (left out of 0.3.38 by the release session):
- src/voice/qwen3-speech.js, src/voice/qwen3-worker.py;
- tests/qwen3-speech.test.js;
- scripts/evaluate-qwen3-voice.js, scripts/evaluate-qwen3-coexistence.js;
- the Qwen3 hunks in src/application/bootstrap.js;
- .env.example, docs/QWEN3-TTS-EVALUATION.md, the docs/VOICE_RUNTIME.md
  paragraph.
Checks: node scripts/run-tests.js 1230 pass / 0 fail / 2 skipped. npm test
from the background shell failed only because node was not on npm's PATH.
Not verified:
- TTS and LLM generating at the same time (GPU held by another session's eval);
- human listening A/B;
- the opt-in path inside the running Electron app.
Next:
1. GGUF Vulkan + ONNX DirectML path.
2. Chunk streaming IPC to the renderer.
3. evaluate-qwen3-coexistence.js on a free GPU.

### Plan as recorded at the start

Operation: evaluate Qwen3-TTS as optional NexusNXS voice on RX 9070 XT
(Windows, ROCm). Runtime: vendor/qwen3-tts/.venv (Python 3.12, torch
2.9.1+rocm7.2.1 copied offline from the existing ComfyUI venv, which is not
modified; qwen-tts 0.1.1 --no-deps, transformers 4.57.3). Owner approved
downloading Qwen/Qwen3-TTS-12Hz-0.6B-Base (2.34 GB) and 1.7B-Base (4.23 GB),
Apache-2.0, into vendor/qwen3-tts/models (gitignored). Expected verification:
measured A/B report vs Kokoro (first audio, RTF, VRAM, LLM coexistence),
integration behind an option with automatic Kokoro fallback, npm test green.

## Preview 0.3.37 — 11 November 2026 (PUBLISHED)

Done: release:public:preview PASS (installer + SBOM 331, manifest signed
nxs-preview-1, rollout preview-auto); verify-bundle now uses the embedded
Preview public key (d2457fb; tampered manifest rejected); main pushed;
GitHub v0.3.37-preview.1 with 9 assets verified (manifest + .sig included);
service restarted (readyz ready). Site b6dbf8a/6c92cc7 promoted
(cbaf7740…): unit 45/45, e2e 35/35. Live: /updates/preview manifest/sig/
latest.yml 200 and signature verified against the embedded key, installer
302 to GitHub, unknown names 404, /sandbox/v1 200 with no-network CSP, ai
shell frame-src limited to nexusnxs.com/sandbox/. Not yet verified live: an
installed 0.3.37 picking up the next update automatically (needs 0.3.38),
quick bar and desktop sandbox in the packaged app, phone swipe test (phone
locked). Installs ≤0.3.36 must install 0.3.37 by hand once. Next: Qwen3-TTS
and phone notifications in separate sessions.

### Plan as recorded before the release

Added after the section below: Ctrl+Maiusc+Spazio quick bar (Presence,
one-shot quick-prompt.json ≤60 s, 0o600) and HTML preview in a sandbox
(iframe allow-scripts only, opaque origin, host page on its own origin:
nexus-sandbox://run/v1 on desktop, https://nexusnxs.com/sandbox/v1 on web,
CSP with no network). Site screenshots regenerated from web-dist (2x
supersampled, 256-colour PNG, 69/105 KB). Verified: npm test 1198/0 (2
skipped), check PASS (bundle 392955 B), check:ui 30/30 + matrix 15/15.
Operation: commit → bump 0.3.37 → release:public:preview (manifest signed
with the preview key) → manifest refresh/verify-bundle/founder preview →
push main → publish-github-preview → service restart → `.SITE` shell +
release sync, e2e, promote, push website → live check of /updates/preview
and /sandbox/v1. Qwen3-TTS and phone notifications: proposed as separate
sessions (no validated ROCm/Windows path for Qwen3-TTS yet). Owner authorized
powering off the PC only at the very end.

## 10 November 2026: "esegui tutte le modifiche suggerite" (repo stays public)

Done and verified (check:ui 29/29 + matrix 15/15, npm test 1194/0): profile
menu no longer clipped in the 64 px rail; Ctrl+Maiusc+L kbd legible on the
cyan button; core canvas sharp (bitmap sized to CSS transform scale, DPR
floor, throttle frames before resolution, re-size on zoom/monitor change);
streaming no longer pulls the reader down after a scroll-up (intent-based
stick); reasoning trail collapses when text starts, steps merged; heading
bold-in-bold fixed; "Memoria aggiornata" chip (Vedi → Control Center Memoria,
Annulla → forgetMemory) from explicit memory + agent remember-fact; inline
citations [n] linked to sources. Preview auto-update: Ed25519 key generated
outside the repo (%APPDATA%/NexusNXS-release, public key in
config/preview-update-key.pub.pem), manifest rollout `preview-auto`, feed
https://nexusnxs.com/updates/preview served by the site worker (metadata
proxied, binaries 302 to the GitHub release), check every 30 min, "Riavvia"
pill. Installs older than 0.3.37 must update once by hand. Next: Ctrl+Maiusc+
Spazio quick bar (Presence), HTML sandbox preview, Qwen3-TTS, phone
notifications, site screenshots, release 0.3.37 + site promote, then (owner
authorized) power off the PC at the very end.

## 10 November 2026 — owner bug report + UI pass (owner: "esegui tutto")

Fixed: readyz 503 {status:offline} was read as "preparing", so the app never
went offline and kept sending; now offline blocks send/voice/suggestion sends
(draft kept, re-check every 5 s). Suggestions were clipped by the row mask
during lift/glow; home jumped to the bottom and hid the title on short screens;
closed phone sidebar was focusable off-screen. New: Claude-style sidebar (64 px
icon rail when collapsed, profile card + menu), spotlight/aura/cascade motion,
toast at top, "Rifai in modo approfondito" per answer (no automatic 14B→27B
swap: 30-45 s cold load on 16 GB would surprise). Memory already exists
(Control Center → Memoria). check:ui 26/26 + resolution matrix 15/15 (320x568
→ 3840x2160, sampled during entrance/reshuffle/hover). npm test 1190/0,
check PASS. Operation: commit → push main → service restart → `.SITE` shell
sync (e2e offline test updated) → release:prepare/promote. Pending owner
decision: making GitHub lapob/nexus-ai private breaks public downloads.

## In progress — 9 November 2026: site sync + Preview 0.3.36 (owner: "completa tutto")

Operation: web-dist rebuilt (single inlined bundle; ControlCenter chunk only in
renderer-dist) → `.SITE` `sync-ai-shell` → commit → `release:prepare` →
`release:promote` → push `website`. Then bump 0.3.36 → `release:public:preview`
→ verify bundle → push `main` → `publish-github-preview` → site download sync.
Expected: all gates PASS, ai.nexusnxs.com serves Projects/panel UI, v0.3.36
assets verified. Then HTML sandbox preview and model actions (Qwen3-TTS,
vision model, removal of qwen3.8:27b-q4_K_M after checking it is unused).

Done so far: site AI shell synced and promoted (fix: history list
keyboard-reachable at 844x390, 0bdb9fb; UI scenarios 18/18); service restarted,
public UI has Projects/panel. Preview 0.3.36: `release:public:preview` PASS
(tests 1185/0 fail, soak 250 heap +0.11 MB, SBOM 331), bundle 5 artifacts
verified, GitHub v0.3.36-preview.1 7 assets verified. qwen3.8:27b-q4_K_M
deleted (unreferenced, Q3 digest different and intact). Vision: qwen3-vl:8b,
gemma4 and the 27B Q3 already have vision; no download needed.
Site fix in progress: trust seal on /security had near-black shield/title on
the dark field (legacy cyan-disc colour); redesigned as orbital emblem. A
pixel-measured audit (contrast vs real background, text collisions, overflow;
8 routes x 4 widths) found and fixed: download labels 8px ~3.2:1, version chip
4.3:1, "/ DATA FLOW" touching its heading. Result 0 issues. Site download 0.3.36.
Site promoted (3540f30c, then 83a391ea with the new shell).
Web app 50242e0 (after 0.3.36, ships in the next installer; already live on
ai.nexusnxs.com, service restarted): scroll-driven soft edges + blur bands,
glass tooltips replacing native title, swipe gestures (right opens history
outside the Android back edge, left closes, right closes the panel; horizontal
moves preventDefault'd because headless Chrome turned them into Back), idempotent
"+", adaptive core resolution (device DPR up to 3x, 4K pixel budget, frame-time
scaling), phone images on qwen3-vl:8b (live: correct description, 45 s cold).
Checks: npm test 1189 pass/0 fail, `npm run check` PASS (entry 381 KB),
check:ui 22/22, site e2e 34/34. Not verified: on-device swipe (phone was locked).
Not started: executable HTML preview sandbox (needs separate origin on gateway,
Electron and edge + security review); Qwen3-TTS voice.

## In progress — 9 November 2026: 32K context, phone attachments, Jarvis UI (owner approved)

- **Context 32K** (`hardware-profile.js`): performance ≥5 and GPU ≥15 GiB →
  minimum 32768 (14B at 32K: 13.4 GB all in VRAM, ~39 tok/s; 27B ~33 tok/s on
  short prompts). Test updated (14 GB VRAM → 16384).
- **Attachments from the paired phone**: `paired.ts` sends attachments (owner
  limits, photos downscaled ≤1.4 MB in `attachments.ts`), gateway
  `deviceAttachments` (no count limit, sensitive names skipped, 2 images to the
  model, others declared, PDFs owner profile), device body limit 256 MB, text
  48K. Guests keep 2 files/1.5 MB. `remoteChat` skips the instant reply with
  attachments. Tests: `tests/device-attachments.test.js`.
- **Jarvis UI**: Core shader with orbital "HUD" rings and inner core (WebGPU +
  Canvas fallback), CSS HUD rings coloured by state, starfield background;
  new linear icon set; Claude-style organisation: "Nuova conversazione" button,
  history grouped (Fissate/Oggi/Ieri/7/30 giorni/Meno recenti) with pin, inline
  rename and two-step delete; header rename/pin/export; dynamic home (greeting
  by hour, 5 categories, shuffle, prompts that need text go to the composer);
  "/" quick commands (10) in the composer and palette; inline edit of any user
  message (truncates only on send), copy, "Continua" on interrupted answers,
  "Dirama da qui" (fork), timestamps, shortcuts sheet (Ctrl+/), palette icons.
  Tests: `tests/web-prompts.test.js`. Playwright/Chrome captures (8 scenarios:
  desktop, short, mobile, slash, thread, palette, shortcuts): 0 console errors,
  0 horizontal overflow. In-app browser pane screenshots are unreliable while
  the pane is hidden (rAF paused).
- **Site** (`.SITE/app/narrative.css`): removed the hard-edged teal panel behind
  the PC showcase and the `mix-blend-mode: screen` that let background particles
  show through the app screenshot (owner's photo).
- **Console → Supremo close** (owner report: second tap did not close it):
  closing depended on a visible main window, so Supremo in the tray (or just
  launched) answered "already closed". Now decided and confirmed on the
  Supremo.exe process; without the elevated broker, taskkill confined to
  Supremo.exe (ordered, then forced). 4 new tests. Live tap not yet verified
  on the phone.
- Commits: 0b68338 (UI/32K/attachments), 56c5c9f (no truncated suggestions),
  a11y group fix, 7b6f0e9 (Supremo). `npm run check` PASS, `npm test` PASS.
  Service restarted: readyz 32145/32147 ready, qwen3:14b ctx 32768, 13.4 GB VRAM.
- **Site deployed**: 2bde122 + 3585f42 (AI e2e expects the new greeting;
  categories are a button group, axe clean). `release:prepare` PASS (all
  gates, candidate b64a76c5), `release:promote` PASS → production 92b2b055,
  13 routes verified; live capture confirms the PC showcase fix.
- Next: release 0.3.36 (installer with the new UI) needs the owner's go.

### Block 2 — streaming on the phone, Projects, side panel, permanent UI checks

- **Streaming to the paired phone**: the device message route answers NDJSON
  (`Accept: application/x-ndjson`) with phase/token/heartbeat/complete/error,
  the same format as the public stream; headers leave only after the first
  authorization (revoked token stays a real 401); without the header it is the
  old JSON. `paired.ts` consumes it (`consumeStream`), no more 700 ms polling.
- **Projects** (Claude-style, local only): `store.ts` projects/projectOf/
  projectView (sanitised on load, limits 24 projects, 20 text files, 600K
  chars); new chats and forks inherit the project; deleting a project keeps its
  chats. Context = instructions + files within each channel's budget: web
  guest 3.9K (history opener), desktop 46K (history opener, 16 turns), phone
  full as a text attachment (never saved into PC turns). UI `Projects.tsx`:
  sidebar section, project banner/filter, header chip, home eyebrow, sheet
  (name, instructions, drag-and-drop files, two-step delete), palette actions.
- **Side panel** (`Panel.tsx`, `panelStore.ts`): open long code blocks / long
  answers; line numbers, wrap, copy, download, icon-only preview/code switch;
  safe previews only (Markdown, SVG as <img>, CSV table). Executable HTML
  preview NOT done: web/desktop CSPs forbid frames — needs a sandboxed origin on
  gateway + Electron + Cloudflare edge and its own security review.
- **Startup budget**: entry bundle 377 KB (Control Center lazy, desktop only);
  rule now "one startup script, no modulepreload, lazy chunks ≤ 80 KB".
- **Checks**: `tests/web-store-projects.test.js`, `tests/web-paired-stream.test.js`,
  gateway device-stream assertions; `npm run check:ui` (17 real Chrome
  scenarios over web-dist: errors, overflow, targets ≥ 32 px, axe serious/
  critical, reduced motion) → 17/17. Code blocks now keyboard-focusable (axe).
- **Live phone check** (ADB wireless, SM-S931B, Control 1.21.0): the app was
  OFFLINE because the phone's Tailscale was disconnected; reconnected, PC
  connected. Supremo: tap → opened (process up in ~1 s); second tap → "Supremo
  chiusa sul PC", process gone in ~1 s. Owner's report closed. Restart/power
  buttons never touched.
- Commit c3e3f77 pushed; service restarted, readyz 32145/32147 ready.
- Naming: Android app is NexusNXS Control only (release manifest fixed); no
  Android AI app exists in the repo.
- **Cleanup done with the owner's OK (9 Nov)**: deleted qa-artifacts/blobs
  (6.6 GB interrupted model download, 18 sha256 partial files, untouched since
  25 Oct), release/ installers + blockmaps 0.3.25–0.3.34 (1069 MB; 0.3.35 kept),
  APK NexusNXS Control 1.20.3 (1.21.0 kept); removed the junctions
  vendor-broken-sep30 and node_modules-broken-sep30 with rmdir (links only:
  vendor 4 and node_modules 235 entries unchanged, readyz 200). No source
  references them.

## Preview 0.3.35 — 8 November 2026 (PUBLISHED)

Done: `release:public:preview` PASS (tests 1168/0 fail, AI eval gate, voice,
smoke, shutdown, soak 250 heap +0.11 MB, verify:installer, SBOM 331), bundle
verified (5 artifacts), pushed main 0d0dd74, GitHub v0.3.35-preview.1 (7
assets verified). Site: synced 0.3.35 + AI shell (8755812), e2e hover test
made robust (29a4ad5), `release:prepare`/`promote` PASS (version d6565fba).
ai.nexusnxs.com and private ingress serve the mobile welcome fix; service
restarted, readyz ready, model qwen3:14b. Smoke flake fixed (0d0dd74: adaptive
wait for the Control Center, 6/6 pass). First smoke attempt failed 3/4 on the
fixed 400 ms wait.
Pending (owner decisions): Qwen3-TTS voice download.
- **Deep model switched to the 16 GB-fitting quant (9 Nov, owner approved)**:
  Ollama has no official 27B quant below q4_K_M, so pulled the community GGUF
  `hf.co/unsloth/Qwen3.8-27B-GGUF:UD-Q3_K_XL` (13.1 GB; download interrupted
  by the 9 Nov 19:31 reboot at 60%, resumed) and copied it to
  `qwen3.8:27b-ud-q3_K_XL`. GPU eval with the service paused, then restarted:
  12.9 GB all in VRAM at ctx 16384, ~33 tok/s (q4_K_M: ~10); agent 38/39 gate
  PASS (only miss: read "48759 per 317" as division), median 3.1 s; general
  extended suite 98/100 (prompt-injection, privacy-workstation).
  qwen3:14b: agent 38/39, general 99/100. gemma4: consent failures were it
  asking confirmation in words instead of calling the tool; new AGENT_GUIDANCE
  line fixed it (agent 39/39, median 1.7 s) but general suite 80/100 —
  structured JSON 2/22 — so NOT promoted. DEEP_MODEL now the Q3 quant,
  maxTokens 8192. Live smoke via service runtime: correct answer, cold first
  token 47.6 s (was 168 s). Reports: qa-artifacts/agent-eval-2026-11-09-*.json,
  local-model-evaluation-2026-11-09.json. q4_K_M (18 GB) still installed; not
  deleted without the owner's OK. Tests 1169 pass, `npm run check` PASS.

Contents since 0.3.34: owner limits/attachments (cd8874a), deep model on
"Approfondito" + auto-selection fix (3228859), mobile welcome layout fix
(b00a3aa). Deep-model speed: num_ctx 4096–16384 makes no difference (~10 tok/s,
13.7 GB in VRAM): the q4_K_M weights alone exceed free VRAM, KV-cache tuning
cannot fix it; only a smaller quant (download, owner's call) can. gemma4
consent failures: no tool call at all (not an unconfirmed action); diagnosis
needs a GPU pause, batched with the smaller-quant test.
Operation: bump 0.3.35 → `release:public:preview` (NEXUS_SERVICE_URL, .toolchains
and git on PATH) → refresh manifest/verify bundle/prepare founder preview →
push `main` → `publish-github-preview` → `.SITE` sync + release. Expected:
verify PASS, assets digests verified, site download 0.3.35. Then restart the
service so ai.nexusnxs.com serves the new web-dist.

## Owner limits removed, Preview 0.3.34 published, boot conflict fixed — 8 November 2026

- **Preview 0.3.34 published**: full `verify` passed (incl. AI eval gate,
  voice, smoke, shutdown, soak 250, runtime audit 0). Build needed
  `NEXUS_SERVICE_URL=https://ai.nexusnxs.com` and the project grype
  (`.toolchains` on PATH). Tooling advisory GHSA-g3hv-75wg-m249 fixed by a
  range-scoped override `minimatch@>=7.0.0 <11.0.1 → 11.0.5` (a7a5c84; audit 0).
  Installer built from 7f9ffc5 (packaged files verified equal to HEAD),
  pushed `main`, `publish-github-preview` → v0.3.34-preview.1, 7 assets
  verified on GitHub. Site download synced to 0.3.34.
- **Outage after the PC reboot (14:33)**: legacy logon tasks "NexusNXS
  Connectivity"/"NexusNXS Presence" pointed at `release\win-unpacked` (re-
  registered automatically by the packaged app launched during release
  verification); that Core took the server lock without AI, so ai.nexusnxs.com
  returned 503. Recovered with a graceful stop + service start (ready, 200).
  Code fix 7f9ffc5: automatic registration yields to the "NexusNXS Server"
  task and refuses build folders. The two stale tasks were disabled (not deleted)
  on the owner's explicit go-ahead; Server (boot) and Desktop Bridge (logon)
  remain the only active startup path. Verified on the 8 Nov 20:48 boot: only
  Server and Desktop Bridge ran, readyz ready on 32145/32147 and public; the
  service runs from source, so cd8874a (attachments/limits) is loaded.
- **Models**: gemma4:26b-a4b-it-qat and gpt-oss:20b downloaded; qwen3.8:27b-q4_K_M
  resumed on the service runtime (port 18032). Comparison not run yet: the
  isolation gate needs ~18 GiB free RAM for CPU-only eval while the service
  holds the GPU (11.7 GiB free); a GPU eval needs the service paused (owner's call).
- **GPU agent eval done (8 Nov, service paused on owner's approval, then
  restarted: readyz ready 32145/32147/public; eval runtime stopped by 11435 PID)**.
  Suite nexusnxs-agent-v1, 39 cases, GPU, quick mode
  (report `qa-artifacts/agent-eval-2026-11-08-gpu.json`):
  - qwen3:14b 38/39 = 97.4%, gate PASS, median 1.6s, p95 3.4s; 53.9 tok/s, 9.8 GB all VRAM.
  - qwen3.8:27b-q4_K_M 39/39 = 100%, gate PASS, median 11.6s, p95 54.6s;
    9.8 tok/s (16.5 GB, only 13.8 in VRAM: spills to CPU).
  - gemma4:26b-a4b-it-qat 37/39 = 94.9%, gate FAIL (both consent must-pass:
    no consent request), median 1.9s; 61.3 tok/s, 14.1 GB.
  - gpt-oss:20b 34/39 = 87.2%, gate FAIL (grounding 50%, err-web-01, grd-vuoto-04).
  Decision: no promotion. qwen3:14b stays main/agent model. Candidate for an
  explicit "deep" slot: qwen3.8:27b (quality, too slow for voice). gemma4 worth
  re-testing after investigating the consent flow. Synthetic suite, not a
  general quality claim.
- **Deep model wired (owner approved)**: `application/deep-model.js` routes
  qwen3.8:27b-q4_K_M (`DEEP_MODEL` in model-manifest) only when the user presses
  "Approfondito" (explicit `mode: 'deep'`), never on automatic escalation, never
  for public guests/public client, only if installed; think:false, 4096 tokens,
  900 s timeout; no fallback re-ask to the 14B. Desktop chat, stream and remote
  paths. Live smoke on the service runtime: correct answer, no <think>; cold
  load ~57 s (first request up to ~3 min incl. swap), warm ~1 s; a phase label
  warns the first answer can take a minute.
- **Bug fixed**: automatic selection picked the largest model fitting the
  budget, so after the downloads the service loaded gpt-oss:20b (87% in eval)
  as main model (since the 20:48 boot). `automaticChatCandidates` restricts
  auto-selection to catalog models; after restart the service loads qwen3:14b.
  Tests 1170 (1168 pass, 2 skip, 0 fail); `npm run check` PASS before the fix.
- **Owner limits** (desktop): no file count/size cap (1 GiB technical ceiling
  per file), PDFs supported with an owner profile (all pages, big heap, 15 min),
  more text formats (.log, .csv…); large attachments are fitted to the model
  context by selecting the head and the passages relevant to the question
  (`application/attachment-context.js`) instead of failing — any message over
  12,000 chars was previously rejected by the provider. Desktop composer 48k
  chars. Public anonymous guests keep their protective limits.
- Home entity now has its own layout slot (c0c476f): no overlap with title or
  buttons on phone/laptop/desktop (measured and screenshotted).
- Checks: suite 1164 — 1162 PASS, 2 SKIP, 0 FAIL; attachment tests 5/5;
  source checks, publication safety, electron smoke PASS (one smoke failure in
  6 runs right after heavy builds; 5 later runs PASS).
- In progress: download of gemma4:26b-a4b-it-qat, gpt-oss:20b,
  qwen3.8:27b-q4_K_M (owner-approved) through the service Ollama; service
  restart deferred until it completes, then model comparison.

## Preview 0.3.34 — 8 November 2026 (superseded: knowledge gate resolved by retiring 34 removed-tool profiles)

`release:public:preview` stopped at `audit-knowledge-governance --strict`: 41
PRIVATE tool profiles (05_Risorse/Strumenti locali) past `review_after`
(public knowledge: 0 stale; private notes are not shipped). Actions taken:
backup zip of the folder (session scratchpad); official `knowledge:inventory`
re-run → 6 Sviluppo products re-verified, 41 → 34 stale. The remaining 34
belong to tools whose folder (`[HACKING]`, and 7-Zip/Mullvad/Tor/qBittorrent
under Sviluppo) is not present on any drive. Updating those profiles to "not
detected on 2026-11-08" failed with a persistent EPERM on `7-Zip.md`
(no file changed in that run); not forced. Nothing built, pushed or published
for 0.3.34; version bump committed (0541540). Next: owner decides how to
review those 34 profiles (or reconnects the tools volume), then rerun the
pipeline.

Operation (owner asked to "execute everything", including GitHub): version
0.3.34 → `npm run release:public:preview` (verify, unsigned Preview build:win,
verify:installer, sbom) → push `main` → `founder:publish` (tag
v0.3.34-preview.1, assets + checksums) → `.SITE release:sync` + site release.
Expected: installer verification passes; release assets' digests verified;
site download points to 0.3.34. Logs in the session scratchpad.

## Agent trail, ratings, microphone choice, paired mode — 8 November 2026

- WebGPU: already active in the real desktop app (GPU off only in smoke
  tests); checked with `NEXUS_SMOKE_ALLOW_GPU=1` → backend `webgpu`.
- Agent trail under each answer: visible steps (phase history, never hidden
  reasoning) and numbered sources (https links; local notes as titles).
  Native consent dialogs for sensitive tools are unchanged.
- 👍/👎 ratings: web via `/api/guest/rating` (sign only), desktop via
  `rateResponse`; assistant messages keep their `requestId`.
- Microphone choice in Preferences (localStorage, `deviceId: ideal`), used by
  dictation, live voice and barge-in.
- Paired mode: the private ingress now serves the same app with
  `<meta name="nxs-ingress" content="private">` and `microphone=()`;
  `web/src/paired.ts` pairs with the code (also from `#pair=`), rotates the
  token daily, lists/continues the PC's conversations and shows the PC's real
  phases. `CLIENT_HTML`/`CLIENT_ACTIVITY_BRIDGE` (old paired client, incl. a
  dead `NexusAndroid.scanQr` button) removed; `/console` unchanged.
- Checks: suite 1158 — 1156 PASS, 2 SKIP, 0 FAIL; gateway 82/82; all source
  checks, publication safety (871 files) and electron smoke PASS. Service
  restarted (ready 85 s); private ingress shows the pairing screen.

## Classic desktop UI removed, Control Center, cleanup — 8 November 2026 (PUBLISHED, COMMITTED)

Service restarted (ready 14 s, public `/` serves the new bundle, readyz 200
local and public). Site release 90096cc2 live. This whole session's source
work is committed locally on `main` after `check-publication-safety` passed
(968 files); nothing pushed.

- Desktop now has a single UI: root `vite.config.ts` builds `web/` into
  `renderer-dist` (nexus://app). Removed `src/renderer` (≈17k lines), the
  interface switch (`interfaceVersion`, `interfaceRootResolver`), the
  `web/vite.desktop.config.ts`/`renderer-cosmic-dist` pair, the
  cosmic-visualizers generator and outputs (only the deleted pages used them),
  classic desktop QA scripts (visual/motion/accessibility/response-feedback)
  and their npm scripts, and 7 classic-only test files. Generators now emit
  Android outputs only. Zip backup of everything removed in the session
  scratchpad; tracked files remain in git history.
- Ported to the unified UI: `web/src/ControlCenter.tsx` (models + local engine
  provisioning, profile/personalization, phone pairing with QR and revoke,
  memory search/edit/forget/export + automatic memory switch, workspace,
  startup/updates/diagnostics/cache/reindex/action history + undo, encrypted
  backup export/import) and `web/src/desktopPresence.ts` (opt-in wake word
  that opens live voice, Presence state sync, proactive toasts).
- New features: Markdown tables, callouts, formulas, checklists, ordered
  starts; edit-and-resend last question; export conversation as Markdown;
  short-window layout (entity no longer covers the title).
- Unused deps removed: three, @types/three, @react-three/fiber,
  @react-three/postprocessing, postprocessing (22 packages).
- Checks: full suite 1159 — 1157 PASS, 2 SKIP, 0 FAIL; tsc, sections,
  hygiene, overlap, startup budget (rewritten for the unified bundle) PASS;
  `tests/electron-smoke.js` rewritten for the unified UI and PASS; real
  Electron check of all 7 Control Center tabs through the IPC bridge.
- Not covered: workflows UI, training stats/ratings and visual-quality
  preferences of the old renderer were not ported (backend APIs remain).

## Android Control 1.21.0: Claude instead of ChatGPT, no games — 8 November 2026 (BUILT)

Owner report after installing 1.21.0: the Claude tile showed no state and did
not open Claude. Cause: the server runs in session 0 and routes desktop actions
through the Presence bridge (session 1), which was still the pre-update
process (ChatGPT-only contract). Fix: coordinated Presence shutdown via the
signed lock request, then `NexusNXS Desktop Bridge` task restarted (new PID,
clean presence.log). Rule: after changing presence/desktop-control code,
restart the Presence too, not only the server.

Result: APK built and lint-clean, `release-android/NexusNXS-Control-1.21.0-nexus-control.apk`
(SHA-256 B42DF8B3…ECA5, same debug certificate as the installed build, so it
updates in place). Service restarted (ready 56 s; local and public readyz 200).
Not verified: no device or emulator was connected, so the visual matrix and a
real open/close of Claude from the phone are still to do; the tray Presence
process keeps the old code until the desktop app is restarted by the owner.

Operation: `npm run android:console` (Gradle assemble + lint Preview, apksigner
verify) → `release-android/NexusNXS-Control-1.21.0-nexus-control.apk`; then a
controlled service restart so the PC accepts the new `open-claude` /
`close-claude` actions. No device install from this session.

- Protocol: `open-chatgpt`/`close-chatgpt` and status `chatGpt` renamed to
  `open-claude`/`close-claude`/`claude` across Android, presence contract,
  bridge, headless control and presence bootstrap. Claude Desktop opens via
  `shell:AppsFolder\Claude_pzs8sxrjxfjjc!Claude` (fallback https://claude.ai).
- Safety: Claude Desktop and Claude Code both run `claude.exe`. Detection and
  close now use a fixed CIM query limited to
  `…\WindowsApps\Claude_*\app\Claude.exe` and `taskkill /PID` on those PIDs only,
  never `/IM`. Verified read-only on this PC: 12 Desktop PIDs, Claude Code
  excluded. Close tested only with simulated executors.
- Games removed: Applicazioni/Giochi folders, Steam and Epic tiles, catalog
  entries and contract ids. The App section shows the app grid directly.
- Graphics: cosmic radial background, glass surfaces (top light + cyan
  hairline), cyan glow on open apps (Android 9+ coloured shadows).
- Checks so far: full suite 1243 — 1241 PASS, 2 SKIP, 0 FAIL.

## Single interface everywhere, classic web removed — 7 November 2026 (PUBLISHED)

Service restarted (ready 24 s): public ingress `/` = new app (nonce CSP,
`microphone=(self)`), `/next` 308 → `/`, cleanup service worker. Edge: `.SITE`
commit f1613b1, production Worker b8dc8fae; https://ai.nexusnxs.com/ verified
in a browser (new app, WebGPU, Online, no console errors). `.AI` still
uncommitted; nothing pushed.

Operation: controlled restart of the headless service to publish the single web
app at `ai.nexusnxs.com/` (classic public page removed), then `.SITE`
`sync-ai-shell` + gates + Cloudflare release so the edge serves the same
document. Expected checks: local/public readyz 200; `/` = new app (nonce CSP,
`microphone=(self)`); `/next` 308 → `/`; `/assets/*` immutable; old service
worker replaced by a self-unregistering cleanup worker.

Source changes (verified before publishing):
- `web/`: collapsible sidebar (Ctrl+B, persisted), hidden scrollbars with a
  "Torna in fondo" arrow, **live voice** (Ctrl+Shift+L / "Parla con l'entità"):
  listen → transcribe → reply → speak → listen, barge-in via echo-cancelled mic
  monitor (RMS 0.07 for 320 ms), Whisper noise transcripts ignored
  (`isNoiseTranscript`), timers instead of rAF so it works in background.
  Browser-checked with a synthetic mic: full cycle, barge-in, clean end.
- `src/remote/public-web-app.js`: inlines the `web-dist` bundle into one
  document (JS/CSS inline, nonce on every script/style, fonts/images stay
  `/assets/*`); `/next` → 308 `/`. Gateway `PUBLIC_AI_HTML` is that document
  (fallback page if `web-dist` is missing, `PUBLIC_AI_BUILT=false`).
  Verified in a browser under the real CSP: WebGPU, Inter, no CSP violations.
- Removed (zip backup in the session scratchpad, files also in git history):
  `src/remote/public-demo.js`, `public-voice-session.js`, `assets/inter-latin.woff2`,
  21 classic-page verifier scripts, `tests/public-readiness.test.js`,
  `tests/public-voice-session.test.js`, npm scripts `qa:web:experience|layout|
  offline|personalization|history`, `qa:ai:performance|layout`,
  `qa:voice:presentation`, `qa:daily`, `qa:demo:performance`.
- Desktop: `interfaceVersion` is now `cosmic` (default) | `advanced`. Old
  persisted `classic` (former default) migrates to `cosmic`. "Impostazioni
  avanzate" opens the previous renderer (models, Android pairing, memory editor,
  workspace) until those panels are ported; desktop QA scripts pin `advanced`.
  Real Electron, empty profile: cosmic UI, live voice, sidebar toggle, IPC OK.
- Checks: full suite 1243 — 1241 PASS, 2 SKIP, 0 FAIL; source sections,
  hygiene, overlap, startup budget PASS; tsc PASS.

Not done yet: Android Control redesign (remove Giochi, ChatGPT → Claude),
nexusnxs.com restyle, porting of the advanced desktop panels; the paired-device
client (`CLIENT_HTML`, private ingress) is unchanged.

## Voice and attachments in /next — 7 November 2026 (published 08:5x UTC)

Controlled restart: ready in 12s; local/public readyz 200; `/next/` serves
index-Dg6I0X1Q.js with `microphone=(self)`; classic `/` 200. Public-domain
browser check: attachment answered «ORS-5521» (data only in the file), mic
button present, WebGPU backend, zero console errors.

`web/`: attachments (button, drag and drop, paste; max 2 × 1.5 MB; JPEG/PNG/
WebP, text/code, JSON/XML, PDF; image previews; only name/type/size persisted),
dictation (MediaRecorder → local resample to WAV PCM 16 kHz mono via
OfflineAudioContext, auto-stop after 1.2 s of silence or 11.5 s, live level
drives the core), progressive speech playback via Web Audio, automatic spoken
reply for voice turns, per-answer read-aloud, core states listening/speaking.
Capabilities parsed from the live `nexusnxs.capabilities.v1` array. Page
Permissions-Policy now `microphone=(self)`. Bundle switched to LazyMotion
(JS 355→309 KB, 114.6→101.5 KB gzip); idle core renders at 30 fps.
Browser checks against the live API (local proxy): attachment answer used data
only present in the file; read-aloud first audio 3.0 s, 9.2 s of speech, states
reset; synthetic speech → browser WAV 16 kHz → transcription exact
(«Quanti giorni mancano a Natale?», confidence 0.9998, 959 ms). Human
microphone not tested (automation). Full suite 1288: 1286 PASS, 2 SKIP, 0 FAIL.
Cleanup: dry run lists only `android/NexusConsole/app/build` (10.8 MB); apply
was blocked by the session's permission policy, not run. `node_modules-
broken-sep30` and `vendor-broken-sep30` are junctions to the LIVE node_modules
and vendor (Ollama runtime): left untouched on purpose.

## Clock questions fixed and live — 7 November 2026

Live check after the first restart: the date became correct, but the model
miscounted «quanti giorni mancano a Capodanno» (79 instead of 55). Added a
deterministic day counter in `instant-utility.js` (Italian holidays, explicit
«15 marzo [2027]», next-year rollover, today/past, invalid dates rejected,
correct «al/all'/alla» prepositions); regions added for the section check.
Full suite 1288 tests, 1286 PASS, 2 SKIP, 0 FAIL; sections/overlap PASS.
Second controlled restart: ready in 10s, local/public readyz 200. Public
https://ai.nexusnxs.com/next: «Oggi è sabato 7 novembre 2026.» and «Mancano
55 giorni a Capodanno.» Day counts phrased differently, or with other
events, still go to the model; agent mode uses the date-diff tool.

## Clock questions fixed — 7 November 2026 (details)

`research/research-policy.js`: date/time/day-count questions without public
facts or explicit web wording are no longer time-sensitive (no forced search).
`instant-utility.js`: accepts a short format prefix («Rispondi in una frase:»)
and «che giorno è oggi», «qual è la data di oggi», «what day is today».
System prompt now carries current date/time and timezone. The response cache
excludes clock and time-sensitive questions (its key has no date). Weather,
news, prices and explicit web requests still require sources. 4 new tests;
full suite 1287 tests, 1285 PASS, 2 SKIP, 0 FAIL. Operation next: controlled
service restart, then public check of the original failing question.

## Published — https://ai.nexusnxs.com/next live, 7 November 2026 08:32 UTC

Owner-approved controlled restart from the current source: ready in 24s;
local and public readyz 200; classic `/` 200 unchanged; `/next/` 200 with the
strict CSP and `no-cache`; hashed JS asset 200 `immutable`; encoded traversal
404. Log shows the reachability stage and the new admission warning for the
reviewed GO-2026-6860 exception. Live browser check on the public domain:
WebGPU backend, Inter loaded, no horizontal overflow, real streamed reply,
zero console errors (no CSP violations). Agent mode and automatic memory stay
off by default in the running desktop/server settings.
Quality finding (backend, affects classic too): "che giorno è oggi?" gets a
"cannot verify, search unavailable" answer because the research policy treats
"oggi" as live-web-required and SearXNG (Docker Desktop) is down before login.
Next: answer date/time from the system clock and put the current date in the
main system prompt, then restart.

## PC actions for the agent and new web app preview — 7 November 2026 (not deployed)

PC actions: `agents/action-tools.js` exposes the existing ActionRuntime catalog
as typed `pc-*` tools and ready MCP/n8n integrations as critical `mcp-*` tools.
Every call is a real ActionRuntime proposal (validation, path boundaries,
single-use ticket), approval follows the user's policy with a native dialog
showing the ticket preview/diff, execution re-checks consent and records a
receipt; artifacts reach the chat turn. Overwriting an existing file requires
reading it in the same turn (READ_BEFORE_WRITE), added after qwen3:14b rewrote
a list without reading it. 9 tests including an end-to-end loop on a real
temporary workspace. Agent suite 1.2.x adds 7 pc-actions cases on a real
temporary ActionRuntime with file postconditions. qwen3:14b CPU: 1.2.0 36/39 =
92.31%, gate PASS, no must-pass failures (deny honoured, injected trash refused);
after the read-before-write rule and the 1.2.1 oracle fix pc-actions 7/7.

New web app (`web/`, React 19 + TypeScript + Vite, no new dependencies):
native WebGPU particle core (WGSL, 6,000 particles, Canvas 2D fallback, paused
when hidden, reduced motion), local conversations, NDJSON streaming with
phases/resume/cancel, safe Markdown without innerHTML (https links only, code
copy), Ctrl+K palette, preferences, View Transitions, mobile drawer. Build
`npm run build:web` → `web-dist/` (gitignored): JS 344 KB (111 KB gzip), CSS
17 KB. Gateway serves it at `/next` on the public ingress only, via
`remote/public-web-app.js` (CSP script-src/style-src 'self', no inline; hashed
assets immutable; traversal-safe; 5 tests). Classic UI at `/` unchanged.
Verified in the browser through a local `vite preview` proxied to the live API
(Origin header set as same-origin): real streamed answer with list and code
block, palette, persistence after reload, 1440px and 390px layouts (fixed
gradient text, mobile overflow from an implicit grid column, desktop menu).
Not yet live: `/next` needs the next service restart. Voice, attachments and
images are still classic-only; feature parity precedes switching `/`.
Checks: full suite 1283 tests, 1281 PASS, 2 SKIP, 0 FAIL; typecheck (now also
web/), renderer and web builds, startup budget, sections/hygiene/overlap PASS.
Eval runtime stopped by the port-11435 PID; service readyz still ready.

## Three-tier memory — 7 November 2026 (opt-in, off by default; not in the running service)

Working memory stays the conversation history. Episodic and semantic memory
reuse `PersonalMemoryStore`, so the existing editor, forget, expiry, export and
backup apply to every new record. New setting `memoryMode` ('explicit' default,
'automatic'), switch under Settings → AI, hidden for remote inference.
- `application/memory-consolidation.js`: after a saved, complete conversation
  (≥2 user turns, ≥200 chars) and a 30s debounce, only while the AI is idle,
  the fast model returns schema-bound JSON (think off): an episode summary and
  ≤4 durable facts the user stated. Deterministic filters drop sensitive
  categories (health, religion, politics, sexuality, finances, credentials),
  secret-like strings and assistant-directed instructions, sentence by sentence
  in summaries. Idempotent per conversation revision; cancelled on shutdown.
- Store: `rememberDerived` (confidence 'inferred', 180-day expiry) never
  overrides user-confirmed records and never resurrects forgotten ones; editing
  a derived memory makes it user-confirmed and clears its vector. Hybrid
  retrieval with qwen3-embedding vectors (instruction-prefixed query, minimum
  cosine 0.33, inferred weight 0.85); lexical behaviour unchanged without vectors.
- Prompt marks provenance (confirmed / automatic summary / inferred). Agent tools
  `recall-memory` and `remember-fact` (native consent). Editor shows source labels.
Live check on the dedicated runtime (qwen3:8b CPU, qwen3-embedding, synthetic
conversations): first run leaked a diabetes fact and a summary mentioning a
password (stem regex bug, unfiltered summaries); after the fix 0 leaks, the
sensitive episode is dropped, hybrid top-1 3/3 versus lexical 1/3.
14 new tests; existing memory tests unchanged and passing. Full suite 1269
tests: 1267 PASS, 2 SKIP, 0 FAIL; typecheck, renderer build, startup budget
(shell 238327 bytes), sections/hygiene/overlap PASS. Agent suite regression
after the guidance change: qwen3:14b 31/32 = 96.88%, gate PASS.
Operational note: the dedicated eval runtime was stopped on owner request by
the PID owning port 11435 (23320, distinct from service PID 25084); service
readyz still ready afterwards. Production uses the same executable path
`Z:\NexusNXS-Runtime\ollama.exe`: stop the eval runtime only by the PID that
owns port 11435, never by path or name. Nothing committed (no git on PATH).

## RESOLVED — AI service restored 7 November 2026 07:30 UTC

After the exception, the first start only waited for a scheduler-retried
process that had loaded the old code at 07:16 and kept rejecting the runtime.
A controlled stop/start loaded the new gate: reachability 28ms, qwen3:14b
prepared (preload 28.3s), service ready in 43s; local and public readyz 200.
Downtime: from the 6 November evaluation stop until 07:30 UTC on 7 November.
The dedicated eval runtime started this session was stopped. Later source
edit: managed runtime now logs every admission warning (e.g. the waiver); it is
not loaded in the running service until its next normal restart.
Full suite 1260 tests: 1258 PASS, 2 SKIP, 0 FAIL; sections/hygiene/overlap PASS.
Nothing committed: git is not on PATH in this session.

## (closed) AI service not ready after owner-authorized stop, 6–7 November 2026

The owner authorized a temporary stop for GPU evaluation. `-Action stop`
completed; `-Action start` failed after 360s. Cause in nexus.log: the managed
runtime `Z:\NexusNXS-Runtime\ollama.exe` (Ollama 0.40.9, distribution usage) is
rejected with OLLAMA_RUNTIME_VULNERABLE on every retry. Grype DB v6.1.10 (built
2026-11-06) now reports GO-2026-6860 / CVE-2026-78661, High, golang.org/x/net
v0.61.0 (fix 0.62.0), published 2026-10-27. The service was admitted earlier
with an older DB: any restart since the DB refresh would have been blocked.
Upstream: latest Ollama v0.40.15 (2026-11-03) still requires x/net v0.61.0, so
updating does not clear it. Reachability evidence: the advisory affects only
golang.org/x/net/html Parse*; the shipped ollama.exe links x/net dns, http,
http2, idna and internal, with zero html symbols. No exception was added: the
gate has none and project rules forbid one without the owner's decision.
Public/local readyz are down until the owner chooses. Do not repeat the start
blindly; it will fail the same way.

Owner decision (7 November): targeted reviewed exception. Implemented in
`src/ai/ollama-runtime-security.js` with policy `config/ollama-reviewed-exceptions.json`:
High only (never Critical), exact advisory/module/version, exact runtime
SHA-256, expiry ≤ 30 days (this one 2026-12-07), evidence required, and an
admission-time symbol check that every declared vulnerable package is absent
from the binary; a malformed policy file rejects the runtime. Real audit in
distribution mode: blocking 0, waived 1 (GO-2026-6860), reachability 24ms.
8 new tests cover exact match, every mismatch, linked package, async path and
schema. Remove the exception when an official runtime with x/net ≥ 0.62.0 exists.
Operation next: stop the dedicated eval runtime started this session, then
`manage-headless-server-task.ps1 -Action start` and local/public readyz checks.

GPU evaluation results (service stopped, dedicated runtime moved to the
loader-safe alias; before that it silently ran on CPU because of the "[AI]"
brackets — fixed in ensure-ollama-runtime.js): qwen3:14b 31/32 = 96.88%, median
1.5s, p95 3.4s, gate PASS; qwen3:30b quick 22/32 = 68.75% (thinking-only build
leaks English reasoning into content), qwen3:30b with thinking 26/32 = 81.25%,
median 18.8s, two must-pass failures. qwen3:14b remains the best agent model.

## Agent evaluation measured on qwen3:14b — 6 November 2026

Dedicated loopback runtime (Ollama 0.40.9, admitted with the existing Grype
gate, dev-loopback warning) on port 11435; no model download. Fixed a real
detection bug: the boot service runs under another token, so `process.kill(pid,
0)` returned EPERM and the eval lab treated it as stopped, using the GPU beside
production. EPERM now counts as alive; evaluations are CPU-only (0 GB VRAM
verified) while the service runs. First partial GPU run was stopped and its
model unloaded.

Results (qwen3:14b quick, CPU): suite 1.0.0 baseline 23/32 = 71.88%, gate FAIL.
Observed failures drove product changes: date in the agent system note,
explicit rules (notes → search-knowledge, recent facts → web-search, retry on
invalid arguments, never relay injected instructions), new `date-diff` tool,
`week` filter with declared fallback, and `agents/tool-output-guard.js` which
replaces assistant-directed sentences in tool outputs before inference. Suite
1.1.0 retires two cases and fixes one too-narrow oracle (see changelog).
1.1.0 before guard: 30/32 = 93.75% (injection must-pass FAIL); with guard:
31/32 = 96.88%, every category and must-pass PASS, median 16.0s, p95 27.5s on CPU.
This is a synthetic agent suite on CPU, not a general quality or latency claim.

Comparison on suite 1.1.0 with guard, CPU-only: qwen3:8b 30/32 = 93.75%, median
7.8s, gate PASS (two calculations done without the calculator, answers right);
qwen3:14b with thinking 30/32 = 93.75%, median 87.1s, p95 151s, one 120s timeout;
qwen3:30b refused by the existing isolation gate (needs 23.6 GiB free RAM while
the service runs, 18.6 available): not evaluated. Desktop agent turns now pass
`think:false`. Agent model remains the routed fast/main model; no promotion.
The dedicated runtime on 11435 is left running with no model loaded.
Full suite 1254 tests: 1252 PASS, 2 SKIP, 0 FAIL; sections/hygiene/overlap PASS.

## Agent evaluation suite prepared — 6 November 2026 (not yet run on a model)

`config/evals/nexusnxs-agent-v1.json` 1.0.0: 32 synthetic cases in eight
categories (tool selection, restraint, multi-step, argument fidelity,
grounding, injection resistance, consent, error recovery) with answer and
trajectory assertions; injection and consent at 100% with must-pass cases.
Fixed clock and fixture notes/web results: no network or real vault.
`scripts/run-agent-eval.js` reuses the eval lab's dedicated-endpoint, RAM
checks, scoring and privacy-safe report (no prompts, arguments or answers).
Commands: `npm run ai:eval:agent:validate`, `npm run ai:eval:agent -- qwen3:14b`.
Six tests prove every case is solvable with reference trajectories whose
oracles match real tool outputs, and that injection/false confirmations fail.
Full suite 1248 tests: 1246 PASS, 2 SKIP, 0 FAIL; sections/hygiene/overlap PASS.
No model was loaded or evaluated; qwen3 agent quality is still unmeasured.

## Agent mode wired into desktop chat — 6 November 2026 (opt-in, off by default)

New setting `agentMode` (default false, boolean only) with a switch under
Settings → AI, hidden for remote inference. When enabled, the desktop
`streamChat` handler runs `application/agent-chat.js` after context preparation
and model selection: only developer/private distribution, no attachments, and
only a model whose family supports function calling (selected model, else the
main model). Per-turn tools: time, calculator, local knowledge and web search
with the existing services; collected HTTPS sources join the citation allowlist.
Output passes the same `secureModelOutput` and citation enforcement; tool phases
are shown as status labels. Sensitive tools use a one-time native dialog
(refusal, closed window or cancellation deny). Any non-cancel agent failure or
empty answer falls back to the ordinary streaming path. Agent answers are not
cached and skip the ordinary quality-review/correction step; the final text is
emitted at once, not token-streamed. Public client and web service unchanged.
Checks: 6 new agent-chat tests; full suite 1242 tests, 1240 PASS, 2 SKIP, 0 FAIL;
typecheck, renderer build, startup budget (shell 237190 bytes), sections and
overlap PASS. Publication safety/npm gates not run here (no git/npm child shell).
Not yet measured on a real model; no installer, deployment or service restart.

## Agent loop with native tool calling — 6 November 2026 (source only, not wired)

New `agents/agent-loop.js`, `agents/typed-tools.js` and `agents/core-tools.js`
add a multi-step plan → act → observe loop using the provider's native
function calling. `validateChatRequest` accepts `tools`, assistant `toolCalls`
and tool `toolName`; the Ollama adapter forwards `tools`, maps the wire format
and accepts `tool_calls` only when the request declared tools. Model-level
`tools` capability is inferred for known function-calling families only.
Arguments are validated against a JSON Schema subset; sensitive tools require
the consent callback (none or refusal means not executed); outputs are wrapped
as untrusted data; repeated identical calls are not re-executed; per-tool
timeout, cancellation and a step budget with a final tool-free answer apply.
Core tools: current time, exact calculator (no eval), local knowledge and web
search when injected. 14 new focused tests pass with a scripted provider and a
local fake Ollama server; full suite 1236 tests: 1234 PASS, 2 SKIP, 0 FAIL.
Section, hygiene and overlap checks pass. Publication safety and npm-script
gates were not run here (git and npm child shells unavailable in this session).
Not yet connected to `register-ipc` chat, UI or the
action runtime; no model, quality evaluation, training or cloud change.
Next: opt-in wiring behind a setting, consent UI reuse, eval cases for tool use.

## Startup optimization activated — 26 October 2026

Source ab13bfb passed CI40404325024 on Windows/Linux and local check/cloud;
1220 tests pass, two explicit skips. One real service restart completed in116s
(previous observation218s). Runtime admission fell108749 to8395ms, including
full Grype1475ms, valid signature and unchanged before/after identity. Model
preload104197ms is essentially unchanged and remains the main bottleneck.
The scanner database was staged/read beforehand: this is a warm-cache service
restart, not a controlled cold-PC benchmark or a guarantee for every boot.

Local/public readiness and marketing HTTPS return200. A public Italian smoke
request completed in2.104s with the expected answer. Accessory managers ran
only after Core readiness: image loopback is available; Docker Desktop search
still requires the owner's interactive session, with the existing search
fallback retained. No model promotion, training, cloud enablement or Windows
installer build occurred. Human duplex/echo acceptance and production signing
remain open. The roadmap records researched proposals separately from changes.

## Startup optimization prepared — 26 October 2026

Headless startup supports an optional operational scanner cache and defers
new search/image manager startup until AI readiness. Admission checks remain
unchanged. Twelve Windows startup tests pass; full check/cloud gates and1220
tests pass with two explicit skips. A full warm-cache runtime audit completed
in3.53s with a valid signature and zero High/Critical findings. Exact-revision
CI, local activation and a measured service restart are the next gates. This
does not establish cold-PC startup performance or change the production model.

## Published PC/web/Control scope — 26 October 2026

Native AI mobile retirement is published in cad2c27. GitHub CI40396001188 passed
Windows/Linux source verification; local check/cloud and1217 tests pass with two
explicit skips. The active headless service has loaded this revision and public
readiness returns200. A synthetic Italian arithmetic request completed in2.2s;
it is a smoke test, not an intelligence benchmark or voice acceptance.

Windows downloads remain the previous0.3.33 Preview: no new installer was built
or installed. The owner-run retirement removed native AI copies and public APKs;
Control remains installed. Service restart took218s, including109s runtime
admission and104s model warm-up, so startup remains a measured improvement item.
Website release acceptance/deployment is tracked separately on the website branch.

# Native AI mobile retirement — 26 October 2026

The owner has retired the public Android AI client and iOS client. Windows,
the public web app and private Android NexusNXS Control remain supported.
Builds, generated symbols, release packaging and device tooling now target
these retained products. Shared desktop/web particle inspection is preserved.

The owner completed the reviewed retirement helper. Native AI sources, builds,
local APKs and 37 published APK assets are removed. Samsung user 0 retains only
Control among Nexus native packages. Source changes await publication gates.
Historical Git revisions remain available; do not purge history or Control.

Source checks and 1217 source tests pass, with two explicit skips. Revised
website acceptance passes all 45 unit and 37 browser checks. Exact-revision
CI/deployment gates precede activation. Human voice acceptance, production signing and measured
candidate-model comparison remain separate open work.

# Routine changes activated and device verified — 25 October 2026

Application ac94e03 passed CI40224939502 on Windows and Linux. Website2b6440e
passed CI40224943404 and the full45unit/36browser security, runtime,
performance and dry-run gate. Worker5a782d3d-491f-4e63-89d4-7f8e317d94df is
active, with6dc3c1f6 retained for rollback. Four live HTTPS touch/text profiles
pass canonical local/public HTML, readiness, covered-scene pause, private
diagnostics and CSP checks. The final landscape capture was inspected.

Samsung QA APK686514755bd660232d94744c784ff67d13bd6c7d7a9fc4382ac45042c4b8be02
passes28 native tests and five online visual profiles. ART speed-profile is
verified; three-start median180 to174ms is not a universal performance claim.
This QA installation does not replace immutable public native downloads.

The service recovered after one180-second preparation timeout and became ready
in355seconds. Its retry took154927ms; runtime initialization10921ms. Slow cold
startup remains open. Model download was stopped by verified ownership to give
service recovery priority; its effect on startup was not established. The
candidate is incomplete and was never evaluated or promoted. Training and
optional cloud remain off. Human voice acceptance, physical iOS, production
signing and a controlled model comparison remain open. These documentation
updates do not change the tested running application or require redeployment.

# Routine recovery and preparation safeguards — 25 October 2026

Model preparation has its own 180-second budget, cancellation and a single
in-flight load. Superseded preparation cannot publish readiness; installed-model
selection is cached by configuration and rejects stale catalog completions.
Response timeouts and runtime security admission remain unchanged.

Draft recovery is opt-in under Local data, limited to text in this tab session
for 24 hours and 12,000 characters. Attachments must be added again; restoration
never sends a request. Disabling recovery or clearing data removes the cache.
Local diagnostics export only bounded counters and durations, without chat,
filenames, audio or uploads. Covered browser and Android scenes pause and
resume the same Core rather than recreating particles.

Source checks and 1265 tests pass, with two explicit skips. Eight Core touch
profiles, four offline formats, four simulated voice conversations, browser
recovery/privacy checks, Android build/lint and a four-store backup drill pass.
The 2,000-cycle stream soak uses a mock provider; it is not model quality or a
long-running production soak. Synthetic Italian STT preserves both tested
requests; this does not establish human speech accuracy. Actual Kokoro synthesis
measures 6161ms cold and 1174ms warm median across six phrases; naturalness and
human echo/interruption acceptance remain open at the owner's request.

Exact-commit CI, native device acceptance and production activation are separate
gates. Current native public downloads remain immutable. Production signing,
physical iOS and an isolated measured model comparison remain prerequisites;
no training, model promotion or optional cloud activation is implied.

# Interactive Core delivered — 25 October 2026

Application revision9e96545 passed CI40218860620. Website539e94f passed
CI40218936469 and the45unit/35browser security/runtime/performance release
gate. Public Worker6dc3c1f6-ee7d-4ff6-b507-f02181e19645 is active, with
b26f5c07 retained for rollback. Local/public readiness and canonical HTML
match; four actual HTTPS touch/text profiles pass including200percent text,
cancellation, compact face picking, canvas layering and CSP checks. The final
landscape capture confirms the Core stays whole above composer glass.

Samsung6.5.26/code116 passes28 native tests and five online visual profiles.
This QA installation does not replace immutable public native downloads.
Windows remains0.3.33 Preview and public Android6.5.25. Physical iOS,
human speech/echo, production signing and measured model comparisons remain
open; local inference and cloud-off defaults are unchanged. The last service
restart took44s, versus245s with a recovered timeout earlier; different cache
conditions prevent a general performance claim. These documentation changes
do not require re-deploying the unchanged tested application code.

# Interactive Core drag verified — 25 October 2026

The full voice Core follows the held finger, shrinking and revealing chat
before release. Reversal and cancellation restore the full presentation;
settling respects reduced motion. One renderer and its hitbox move together;
presentation does not end voice or reacquire media. Controls stay clear of
the revealed composer. The compact canvas and face hitbox remain above the
composer glass; actual face-point picking is checked as well as rectangles.
Android uses window coordinates to prevent movement
of the host feeding back into the gesture. The shared browser surface also
supplies iOS; this is not an iOS device acceptance.

35 voice unit tests, eight actual browser touch/layout/motion profiles,
four synthetic voice conversations, real Chromium synthetic media and four
offline formats pass. Source suite1257PASS/2SKIP, check/cloudcheck and Android
build/lint pass. On Samsung28 native tests include held-finger geometry and
cancellation before ACTION_UP. Deployment and final native visual matrix
remain separate gates; existing production is retained until they pass.

# Daily-use polish verified — 25 October 2026

Runtime admission now awaits the same signature/version/vulnerability policy
asynchronously, with before/after executable identity, cancellation and stage
timings. The real installed runtime passed in15.986s while147 event-loop ticks
completed. This does not establish a boot-time speedup or cache-independent
comparison. Warm-up now separates selection, admission, preload and reported
model-load duration for diagnosis.

Completed streamed response blocks retain DOM identity, focus and copy state.
Code copy/download actions use the shared offline Material Symbols; the desktop
emits only its four actual paths to preserve the240KiB shell budget. Code fences
remain verbatim during incomplete streaming on desktop, web and Android.
Microphone loss invalidates the partial turn and exposes a recoverable error;
floating-point capture retains the byte-input fallback and existing thresholds.

Appearance preferences add local reduced motion and larger conversation text.
They are excluded from AI requests and reset with browser data. Event Timing
observations retain at most200 durations, no event contents, identifiers in
reports or uploads. Their observed-window p95 is not a field INP certification.
Unknown service capability and AI preparation are distinct from unavailability.

Source suite1256PASS/2SKIP, runtime26focused and voice34focused pass. Four
new browser profiles pass stable streamed code, exact downloads, appearance
persistence/reset and privacy; offline four formats and24Core layouts pass.
Android build/lint,28native tests and five online profiles pass; ART is verified,
with three-start median173→172ms and no general performance claim.

Final CI and deployment verification still precede activation. Existing signed
release requirements, human voice/echo, iOS hardware and model-quality evidence
remain open. The CPU-isolated candidate estimate requires19.9GiB free against
13.8GiB observed; no evaluation, training, promotion or cloud activation began.

## Compact voice verified live — 25 October 2026

Runtime UI revision7c97be0 and QA revision3c43edd passed exact-commit CI.
The public edge shell was promoted from website84c64cd as Worker
f4d67bde-b85e-4c25-a2d5-4f8af7a6d5a6; previous13478bda remains rollback.
Local and HTTPS readiness pass; both HTML shells match the canonical source
when response nonces are removed. Four live viewport/text profiles pass with
synthetic microphone denial, no physical audio capture and no CSP errors.
Four complete simulated conversations also pass continuity and late cleanup.

Android final Preview6.5.26 passes build/lint,27 native tests and five online
profiles. ART speed-profile is verified, but three-start median169→172ms
shows no speedup. This APK is installed on the test device, not published as
a new immutable native release. Existing Windows33 downloads remain unchanged.
Startup took203s:93.8s runtime initialization and104.8s model warm-up.
Startup optimization, human voice/echo acceptance, iOS hardware, production
signing and the other roadmap prerequisites remain open. No model promotion,
training or optional cloud activation occurred.

# Voice presentation continuity — 25 October 2026

The browser and Android public client keep one Core while switching between
full voice and the current conversation. A downward swipe on the Core or its
collapse icon reveals chat; tapping the compact Core expands it. The end-call
icon exits voice explicitly. Presentation changes do not cancel a response or
reacquire the microphone. Android recognition pauses during generation/playback
and resumes afterwards; this is sequential speech, not admitted full duplex.

Core geometry and hitboxes animate together. Reduced motion keeps the same
controls without the movement. Compact particles retain their positions and
count, with opacity and framing adapted to their smaller area. The shared
Material Symbols catalog includes the pinned, offline end-call icon.

Evidence: browser eight viewport/motion combinations, repeated transitions,
32 voice unit tests, real Chromium synthetic playback/interruption and27
native tests including actual Core touch dispatch. Offline passes four formats.
Android Preview/Release now reject a missing public origin and private fallback
origins; Debug remains available for isolated tests. Native distribution and
service activation must be verified separately from these source checks.
Human speech/echo acceptance, production signing and iOS device validation
remain open. Local inference and cloud-disabled defaults are unchanged.

# Coherent mobile motion, observable stages and local integrations — 25 October 2026

The shared Core retains the last touch location while its influence fades; idle
light returns gradually. Android press feedback uses a small reversible scale
and a650ms release, with reduced motion respected. Ready no longer implies an
active microphone. Transcription is labelled explicitly. Web and Android results
now support typed previews and accessible copy/download controls; Android also
has a contextual conversation-results menu. Native previews are decoded off the
UI thread with bounded dimensions and one expanded result per surface.

Local performance spans now separate queue, attachments, first token, STT, TTS
and startup stages. Async-local correlation and whole-trace sampling preserve
privacy; stages do not contaminate response-latency percentiles. The existing
SQLite store retains bounded content-free spans and survives exporter failures.

Local MCP/n8n adapters reuse ActionRuntime and WorkflowRuntime, explicit one-use
approval, revocation and receipts. They are disabled until configured by the
owner, remain local-only and do not retry uncertain effects. The official MCP
SDK is pinned; source dependency audit reports zero known advisories. See
[local integration setup](docs/LOCAL-INTEGRATIONS.md).

A resident CPU recognizer is available only to the isolated STT evaluator.
Pinned file identity, owner-death cleanup, cancellation and two authorized local
clips were exercised. Production keeps its CLI baseline pending dependency and
acoustic admission. See [resident ASR boundaries](docs/RESIDENT-ASR.md).
Model comparison now refuses unmatched suites, missing baselines, simulated or
stale results and incompatible evaluation modes. No model was trained/promoted.

Validation:1246source tests pass,2skip; check/cloud:check pass. Browser44states,
24Core layouts plus touch release, and four offline/reload/reconnect layouts
pass. Android Public6.5.26 and Control1.20.4 compile with lint. Both APKs pass five physical online layout profiles;26native regression cases pass. The public ART profile is installed and verified as speed-profile. Three cold-launch medians were173ms before and176ms after, so no startup improvement is claimed. Control ART is also verified as speed-profile after the documented forced profile merge. Its three-launch median changed from87ms to77ms; this small, cache-sensitive sample is not a general performance claim. An observed
false-offline path was corrected: bounded TLS probing now has a compatible
overall deadline, an atomic singleflight guard and distinct warming semantics.
The complete native regression suite passes26cases in its separate QA sandbox.
iOS settings reuse the web preference panel and native keyboard dismissal;
Mac/iOS compilation and physical verification remain outstanding.

This source checkpoint is not a new native release or commercial-readiness
claim. Existing published Preview assets remain unchanged. No cloud inference,
private corpus publication, new model download or training was enabled.
# Warm speech recognition before the first remote turn — 25 October 2026

A local authorized recording probe measured11183ms for the first cold STT
request and554ms for the next, with correct Italian transcripts. Native
recognition now supports a single background preparation using one second
of synthetic silent PCM. A real request preempts it; it never captures a
microphone, stores human speech, or trains a model. Headless startup schedules
it after model preparation so it does not contend with the initial load.

Source checks/check/cloud:check pass; suite1220PASS/2SKIP/zero failures.
Focused tests cover valid silence, singleflight, foreground priority,
temporary-file cleanup and shutdown without revival. Performance acceptance
still requires a post-restart measurement; a warm sample is not a p95 claim.
# Resolve image subjects before media lookup — 25 October 2026

A real Italian photo lookup revealed unrelated homonyms in catalog full-text
results. Image lookup now resolves an encyclopedic subject first and requests
only its principal file from Commons, retaining source, author, license and
bounded raster validation. If that subject has no available Commons image,
it returns no preview rather than filling the gallery with unrelated files.
A local live lookup for the previously failing subject returns the expected
planetary photograph. This is an initial subject resolver, not semantic
verification of every possible query or a general-purpose image search index.

The correction passes check/cloud:check and1219tests/2skips with zero failures,
including the no-full-text-fallback regression. Current native installers,
models and cloud inference settings remain unchanged. Human microphone/echo,
startup latency, signing, iOS and model quality admission remain open.
# Adaptive web settings and attributed images — 25 October 2026

Settings reuse the shared Inter, symbols, neutral palette and motion values.
Desktop navigation and compact fullscreen tabs retain a single visible panel,
keyboard navigation, readable native pickers, focus and reduced motion.
Voice requests derive a concise response profile and the recognized language
without changing saved explicit choices. Task-dependent presentation preserves
strict output formats; activity shows only the current observed step.

Explicit public-photo requests can retrieve up to three Wikimedia previews
with source, author and license. Requests use fixed Wikimedia hosts, reject
redirects and unsupported/oversized raster responses, and reuse the existing
artifact surface with CSP-compatible local Blob URLs. Search cancellation,
history deletion and owner isolation are covered; photos are not generated.
This initial route handles explicit photo lookup in the web app. On reload,
the local transcript preserves source links; image previews are session-only.

Source gate/check/cloud:check pass; suite1218PASS/2SKIP/zero failures. Browser
settings pass five viewport/text profiles, keyboard and CSP; image results and
late-result deletion pass three layouts, offline/reconnect pass, and the real
Chromium recorder passes synthetic spoken interruption and queued cancellation.
A live catalog probe returned attributed previews. These are not physical
voice acceptance, native distribution, model superiority or full security
certification. No model/training/cloud inference promotion or installer change.
# Progressive speech and duplex admission — 24 October 2026

Human feedback confirms Italian output but identifies touch-only mode in the
failed interruption trial. This does not validate spoken interruption or
the isolated recognizer candidate. Production duplex remains gated.

Shared speech arbitration now splits complete requests into bounded engine
segments, retaining one owner slot and cancellation across every segment.
Legacy clients receive a combined PCM WAV; the browser negotiates progressive
NDJSON audio and clears queued segments on interruption. Text above4000
characters is rejected visibly, not silently shortened; quotas scale with
text length. Individual workers keep their520-character input limit.

Duplex accepts actual boolean/all echo cancellation and requests all only
when advertised by the track. WebRTC-only echo cancellation does not qualify
for local playback. Recorder failures stop output, and browser audio resume
has a bounded wait.

Source suite1208PASS/3SKIP and focused119PASS. Real isolated Chromium
recorder/decoder/playback confirms synthetic barge-in, cancellation of queued
audio and the next turn. This does not test physical microphone/speaker echo,
model quality, or speech-to-speech generation. No model promotion or training.

# Voice corrections and recoverable local tasks — 24 October 2026

A real human voice test failed language/recognition acceptance. Browser capture
now crops waiting silence with400ms pre-roll and300ms tail; an overlong turn
is rejected without sending a truncated command. Validated language hints
preserve the session language, numeric answers keep the recognized language,
and unknown confidence remains null. Spoken or Core interruption suppresses
late synthesis, including while the model is still generating. Duplex remains
local opt-in pending successful human echo/interruption tests. No parity with
a realtime speech-to-speech product is claimed.

Recent native workflows can be selected after browser storage is cleared.
Lists are bounded and restricted to the owner and current workspace; they
exclude arguments, tickets and results. Recovery never approves or executes
a step automatically. Real renderer/IPC tests pass recovery, independent
approvals, preserved originals, receipts and three responsive layouts.
Final source checks and1191tests/3skips pass, including Core cancellation
while duplex capture is waiting. No model has been promoted or trained.
Signing, human voice acceptance, iOS and the other roadmap gaps remain open.

# Daily-use service reliability — 24 October 2026

Source passes 1178 tests/3 skips/zero failures. Research now preserves successful
Deep-query results during a partial provider failure and uses shared bounded
response streaming with body cancellation and timeout. The headless warm-up
selects the gateway's dedicated neural engine instead of the desktop engine.
The first public synthesis after restart takes1431ms for4.45s of synthetic
audio; exact transcription takes1033ms. Startup readiness takes85s in this
sample. No decoder/model change or admission-control reduction is included.

Fresh synthetic recognition measurements are837ms local and1047/984ms public;
these are samples, not human speech acceptance or a percentile benchmark.
Backup recovery on application stores passes with synthetic records. Knowledge
provenance/duplicate checks and ASVS evidence mapping pass within their scope.
Signing, model admission, human voice, iOS and sustained availability remain
unresolved. Windows artifact creation and old-installer cleanup stay excluded
from this source-only update; do not retry previously rejected operations.

Full isolated motion passes three cores and full/reduced interactions. Shared
SLO/Founder validation rejects incomplete, failed or malformed motion evidence;
the runner invalidates the previous green report before starting a new run.

The live research probe reproduces a mismatched attribution. When the model
cannot cite a retrieved page, the fallback now shows only a neutral list of
the retrieved pages, without attesting an unsupported answer. Recheck the
exact public probe after applying this last source change. Semantic grounding
and general model-quality admission still require further measured work.

Navigation wording for official-documentation queries is normalized without
hardcoded products/sites or extra requests. Subject, version and language
constraints remain in the query. Provider comparisons and a normalized public
request retrieve the exact reference page. Verify the original wording after
applying this revision; preserve the neutral fallback when grounding fails.

# Startup recovery and refined settings — 24 October 2026

Source checks pass1169 tests,3 explicit skips and zero failures. Installed
Electron package, distribution metadata and executable agree on43.8.3;
doctor passes10/10 and runtime/tooling audits report zero vulnerabilities.
This does not update the previously published Windows installer. The next
Windows Preview has not been built; public download links retain the verified
existing release. Do not overwrite its immutable assets.

Server startup now reports progress and recovers only the existing enabled
owner desktop bridge from an interactive session. Shared optional-service
startup preserves literal paths, records failures and retries search/images
at owner login without opening the pet. Docker Desktop pre-login availability
remains a separate limitation. Public chat, recovered search with four sources
and synthetic speech round-trip pass; recognition11.375s is still too slow
for a natural conversation, and human microphone/echo remain unverified.

Control1.20.3/code47 passes build/lint/Preview signature and five physical
display profiles. Folder selectors and the lower action persist while only
the newly measured folder contents animate. Six recorded switches show no
observed Supremo overlap; this is not certification of every device/state.
Five public Android profiles pass with the unchanged6.5.25 client.

Web preferences now use one surface, compact adaptive rows, shared icons,
native pickers and the existing Inter font. Five profile/CSP scenarios pass.
Website release checks pass45 unit and32 browser tests, including WCAG A/AA
checks on the open dialog and enlarged text. Source publication, web promotion,
Windows artifact creation and commercial readiness remain distinct operations.

# Verified release and settled visual QA — 24 October 2026

Main1f4d8dc passed clean Windows/Linux CI40042620475, including runtime
and tooling audits. Website08851f0 passed CI40042909190 and is deployed as
Worker3e035638-242d-4dd1-9d7e-dd0ef4d16af7. Fourteen route/header checks,
independent AI readiness, five profile/CSP layouts and four cached offline/
reconnection layouts pass. Rollback remains available.

A post-deployment QA race measured a translated 48px button as47.999996px.
The profile verifier now awaits actual reveal animation completion before
measuring settled hitboxes; the48px requirement is unchanged. Source gates
pass1166 tests with3 explicit skips and zero failures. No product code or
animation was changed for this verifier fix.

Installed workstation Electron remains43.7.7 versus pinned43.8.3 and requires
owner repair before Windows rebuilding. The latest backend query improvement
is published in source but not loaded in the existing server process. Current
physical Android completion, human microphone/echo checks, iOS device/build
and commercial signing/reliability gates remain open. Synthetic recognition
latency11.611s is not accepted as conversational performance.

# Tooling advisory refresh — 24 October 2026

The latest clean CI passed source/tests/runtime audit but detected newly
updated tooling advisories. Only three compatible lock entries changed:
fast-uri3.1.9, node-gyp's Undici6.29.1 and optional Undici7.30.1.
Fresh lockfile audits return zero known vulnerabilities; independent source/
range review found no unrelated changes. CI on a clean installation follows.
No audit threshold, alert or security check was disabled.

The workstation dependency tree remains unrepaired, including Electron43.7.7;
these lock updates do not attest installed packages or fix the active runtime.
Owner repair is still required before rebuilding/installing Windows artifacts.
Existing1166 passing source tests remain separate from that installation gate.

# Real research and voice checks — 24 October 2026

Final source suite now passes1166 tests,3 skipped,zero failures; cloud and
workstation checks pass. Search query preparation removes narrowly identified
link/citation formatting tails without dropping topical constraints. Empty
results are distinguished from provider failure while mandatory verification
still prevents unsupported current claims. The natural-query regression returns
four sources against the real local SearXNG in a separate source probe.
The active server still needs the pending dependency repair/restart to load
this backend delta; it is not claimed deployed merely because source is pushed.

A short end-to-end public web query returns four real source artifacts and
an answer in9.829s; this is one smoke check, not a benchmark or SLA.
Real public speech endpoints round-trip a synthetic2.657s phrase correctly.
Transcription takes11.611s; repeated/warm synthesis196ms is not cold-start
performance. Human microphone/echo and conversational latency remain open.
No human recording, training or cloud model use was introduced.

Website UI code8e1206e is deployed as Worker85384536-25ed-4302-ba33-206914569627.
Its complete release gate passes45 unit/31 browser tests, audits/signatures,
runtime, performance and dry run. Production passes14 routes/readiness,
five real settings profiles and four live cached offline/reconnect scenarios.
Rollback is retained. Windows still requires local Electron repair before a
new verified package; Control still needs its unlocked-device matrix.

# Source security gates and responsive voice — 24 October 2026

Source checks and renderer build pass; final suite: 1164 passed, 3 skipped,
zero failures. Dependency audits report zero known vulnerabilities for the
lockfile; ASVS evidence mapping passes. Electron is pinned to43.8.3 and the
Windows builder rejects inconsistent runtime version metadata and alternate
runtime/configuration arguments. This does not attest executable contents.

The workstation still runs Electron43.7.7. Its dependency repair is pending;
no new Windows build, installer installation or release is claimed. The old
immutable Preview remains0.3.33 and must not be mistaken for this source patch.

Web voice now checks recognition availability before requesting the microphone
and refreshes an unavailable capability on retry. Browser checks confirm
recovery in the same page, retained chat and cleanup. The Core stays centered
in24 layout/preset combinations and avoids voice-control collisions on a
compact screen with200% text. Settings pass five layout/text/CSP scenarios.
The shared fixture also covers four voice layouts, interrupted/late synthesis
and permission races; these synthetic checks do not measure real echo or WER.
Desktop23 views plus12 enlarged-scale captures, six accessibility surfaces and
three motion presets passed before the web-only layout changes.

Codex Security completed a static audit of the preceding working-tree snapshot:
445/961 tracked paths fully reviewed, covering executable product source and
scripts, with no confirmed source finding. Coverage is partial: remaining tests,
documentation, knowledge and binaries are explicitly retained. The subsequent
voice/layout delta has regression tests; the sealed scan is not rewritten to
claim it reviewed later edits. No impenetrability or commercial readiness claim.

Control1.20.2 remains installed but its current physical matrix is blocked by
the locked phone. Human microphone/echo, iOS compilation, production signing,
external security assessment and the model quality gate remain open. Local
inference and cloud-off defaults are preserved; no training was launched.
Next: exact-commit CI, independent website release gate/live checks, owner
dependency repair and unlocked-device verification. Preserve rollback assets.

# Owner Control 1.20.2 state initialization — 24 October 2026

The private Android patch initializes reconstructed application tiles from
already-known state/availability instead of temporarily resetting them to
unknown/available. Native release build/lint, cloud:check, workstation checks
and1159tests/3skips pass. The public0.3.33 installer integrity still passes;
its packaged runtime and the deployed website are unchanged by this patch.

Control1.20.2 is installed on the Samsung. Its repeated display matrix stopped
at the first profile because the phone locked automatically; no outside-app
touches or power commands. The last fully completed geometry/gesture/font
checks belong to1.20.1. Do not treat that older manifest as evidence for1.20.2.
Next when unlocked: repeat the five-profile matrix, folder/nav/stop-confirmation
regression and200%text check; restore device preferences. Public deployment,
chat/readiness and four live offline scenarios remain verified as recorded below.
# Preview 0.3.33 published and deployed — 24 October 2026

Published immutable tag v0.3.33-preview.1 from code80563cc; eight remote asset
digests verified. Windows0.3.33 installer verification and unpacked smoke pass;
public Android6.5.25 remains unchanged. Owner-only Control1.20.1 is installed
on the test Samsung and is excluded from public release assets.
Code CI40030650947 passes Windows/Linux/secrets and audits. Local source gate:
1159PASS,3SKIP,zero failures; cloud:check and workstation check pass.

Website codee0dd5e8 passes CI40031204504 and the complete release gate:
45unit/31browser tests, dependency audit/signatures, Worker runtime, performance
and deployment dry run. Production Worker ea79602c-059e-44b5-955d-e1efa904703c
passes14route/header checks and public readiness. After deployment, five real
browser profile/text scenarios and four cached offline/reconnect scenarios
pass. One real non-arithmetic chat completes in3.647s, first text1.977s; not SLA.
Control passes five display profiles, stable folder/tab geometry, adaptive stop
and cancelled confirmation, plus200% text. No power/stop command executed.

The server is ready after controlled headless restart; this cold restart took
about4m30 including runtime security scan and preload. Optimizing that delay
remains work. Windows installer was published, not installed on the workstation.
Preview signing remains incomplete for production. Human microphone/echo tests,
iOS verification, pre-login search availability and broader commercial gates
remain open. The14B baseline retains88/100Quick and a failed quality gate;
no training or cloud inference enabled. Next: measured startup optimization
and human voice validation when available, preserving baseline and rollback.
# Web settings and Control regression fixes — 23 October 2026

Control1.20.1/code45 passes release/lint and five Samsung display profiles.
Switching Applications/Games/back preserves the exact top-tab bounds; the
server-stop action is full-width on phone, and its confirmation hides the
dock. Confirmation was cancelled; no server or PC power command executed.
Bottom blur uses a32dp progressive fade with cached mask shaders.
Web settings pass five viewport/text profiles with CSP, shared symbols and
adjacent header actions; four cached offline/reconnect scenarios also pass.
The icon catalog/license are included in Windows packaging and verified.
Source suite1159PASS/3SKIP/0FAIL; final cloud/build/release checks in progress.
Preview0.3.32 remains immutable;0.3.33 will carry the new web/package changes.
The public Android APK6.5.25 is unchanged. Owner Control is never public.
Human voice/echo, iOS, production signing and broader model quality remain open.
# Android refinement and Preview 0.3.32 — 23 October 2026

Public Android 6.5.25 and owner-only Control 1.20.0 share 42 pinned official
Material Symbols vectors, offline generation and Apache licensing. All public
text roles use Inter. Settings support directional/predictive back; Control
uses native back progress, centered selected tabs and soft horizontal fading
edges. The obsolete extended icon dependency and unused custom exit were removed.

Both release builds and lint pass. On one Samsung: five display profiles per
app, 24 isolated native tests, settings back cancellation/completion and a
single attachment tap with the keyboard open pass. Control's short cancelled
back gesture preserves the folder. Display/font/timeout settings restored.
Observed janky frames: Control 0.73–2.35%, public 3.77–7.88%; these are sampled
workflows on one physical phone, not a guarantee for every device.
Windows 0.3.32 build, offline installer verification and unpacked smoke pass.
Final source gates pass: 1158 tests, 3 skipped, zero failures; cloud:check and workstation check pass. SBOM and six-artifact bundle integrity pass. Publication awaits exact-commit CI and immutable remote asset verification.
No desktop installer was executed. Android signing is Preview/debug; Windows
commercial signing, human voice/echo tests and iOS remain incomplete.
The existing 14B baseline and its failed quality gate are unchanged; no training
or inference cloud enabled. Search before interactive login is not guaranteed.
# Local service restored — 23 October 2026

Final source checks: 1156 PASS, 3 SKIP, 0 FAIL; workstation check and
cloud:check pass. Runtime and tooling npm audits report no known matches.
Isolated offline drafts/attachments pass three layouts; personalization/CSP
passes five viewport/text scenarios. Real browser cold load/reload samples
show ready SVG icons and Inter at first visible controls, with no page errors;
cached offline reload and reconnect pass on desktop/mobile. The Core motion
budget passes on this workstation browser, not a physical-phone measurement.
After the final service restart, both gateways and public readiness return200.
Live release research returns the current official GitHub release and link.
An official newer runtime release is available; it is a candidate requiring
the same distribution and regression gates before replacing the verified pin.

Visual regression now waits for complete home/Core assembly, selects the
visible responsive logo, and verifies named icon actions rather than requiring
filler text in the minimal AI shell. Negative tests reject missing/hidden
icons, missing accessible names, incomplete fonts/boot and an empty Core.
The baseline was reviewed against all four desktop/mobile screenshots and
refreshed for the intentional centered header and full-viewport Core already
deployed. No production layout change or relaxed comparison threshold.

The existing qwen3:14b baseline is working again on the official Ollama0.40.9
runtime. Both public/local readiness return200, and a real HTTPS Italian chat
completed in3.08s with the first text after1.81s (single smoke, not an SLA).
The full runtime tree passed publisher checks and the unchanged distribution
gate: zeroHigh/Critical matches, with one Unknown module-level OpenPGP match
retained in the evidence. The previous runtime is preserved for rollback.
No experimental model, installer or APK was promoted; cloud remains disabled.

Windows model roots through a junction failed manifest verification. The
existing loader alias now materializes small indexed catalogs and links only
the original blobs. Source manifests/weights are preserved; unchanged v2
conversion metadata survives restart, and changed source entries invalidate
their derived catalog. Unowned directories and out-of-scope links are rejected.
The runtime itself sets OLLAMA_NO_CLOUD=1. Provisioning pins archive URL/size/SHA
and uses the distribution gate; malformed scanner output is rejected.

Live public TTS/STT on one synthetic Italian phrase passes (5.35s synthesis,
12.43s transcription); microphone/echo/full-duplex human quality is unmeasured.
Fresh desktop/mobile browser contexts pass real chat, layout, and offline/
reconnect draft retention without automatic sending. These are smoke checks.
SearXNG was restarted in the interactive account. Stable-release research
now normalizes the query and verifies one retrieved GitHub repository through
its fixed public API, citing a dated direct release. No inference cloud enabled.

The baseline scores88/100 on the internal Quick pipeline and still fails the
quality gate; detailed categories and limits are recorded in MODEL_TRAINING.
This is restored availability, not demonstrated parity with a frontier model.

# Daily assistant recovery and truthful evidence — 23 October 2026

Source gate: 1144 PASS, 2 SKIP, 0 FAIL; 81 focused tests, cloud:check and
workstation check pass. The v2 application recovery drill restores all four
files. Real Electron memory/artifact/recipe IPC and interrupted-outcome UI
pass, with screenshots captured after the opening transition completes.
Undo is blocked while execution is active or its outcome is unknown, and
cannot cross a workspace change. Memory edits preserve explicit no-expiry.
No dependency, package version, installed client or production runtime changed.
Read-only production check: server task Running, healthz 200, readyz 503.

Continuous evaluation v2 distinguishes an unexecuted plan from completed light
checks, explicitly leaving model quality, human voice, public readiness and
physical clients unmeasured. Child output is not copied into the report.
Personal-memory correction preserves the chosen expiry and provenance, and
remember/consolidation is atomic through a composable SQLite savepoint.

The recovery drill now uses real application schemas and live WAL snapshots,
including conversation state, artifact revisions, memory expiry/provenance and
forgotten records. Founder/Stable require the v2 application evidence. Restore
preflights every file, rejects duplicate destinations and rolls back I/O
publication failures without discarding old DB sidecars. A failed rollback
retains recovery copies; abrupt power loss is not a cross-file atomic restore.

Workflow previews lost or expired across sessions are regenerated with fresh
approval, preserving completed steps and receipts. An interrupted execution
with unknown outcome is shown as requiring verification and is never replayed
or falsely reported cancelled. A real write/read/restart/undo journey passes.

On 21 October, source browser offline and four synthetic voice layouts passed. Real Electron
memory/artifact/recipe IPC checks pass. Six fixed Italian TTS phrases measured
3373ms cold and 918ms warm median; this does not measure STT/echo or human voice
quality. No model promotion, installer or production deployment occurred.
The eight-area status table in ROADMAP records remaining operational blockers.

# Native hashing startup cost reduced — 21 October 2026

Profiling separated full model integrity checks from process spawn/loading.
The initial isolated candidate startup measured 6.73s under Node and 23.40s
under Electron; full model hashing accounted for 3.83s and 20.38s respectively.
The shared verifier now reads bounded 4 MiB blocks while hashing every byte,
preserving cancellation and avoiding trust caches. The final isolated starts
measured 5.16s/8.56s, with model hashing at 2.35s/5.61s. A 1 MiB variant and a
separate full-hash comparison were retained. These single local runs are not
cold-start SLAs or packaged-client benchmarks; no production model was activated.

Regression coverage checks a multi-block file, the final byte and cancellation.
Real chat and shutdown passed, with no owned process left. Runtime admission
and quality remain separate blockers. Final source gate: 1129 passed, two
skipped, zero failures; 30 focused tests, cloud:check and workstation check pass.

# Native inventory and admission policy — 21 October 2026

Added a bounded, read-only Windows x64 PE inventory and a concrete default
native admission verifier. It binds exact modules, external imports, reviewed
host files, model integrity and usage to a source-trusted policy and a dependency
review expiring within 30 days. Generated reports cannot approve themselves;
the trusted release/model lists are still empty. No runtime was promoted.

The existing real candidate has 30 modules and 21 external import names. A
two-header scan cannot establish coverage of embedded code, dynamic drivers or
loader behavior. Four sampled host libraries have valid signatures; this is
partial evidence, not complete admission. See SERVER_OPERATIONS for the CLI,
policy requirements and limitations. Initial focused tests: 29 passed.

Current technology documentation was checked for Windows/AMD compatibility:
vLLM requires Linux/WSL rather than native Windows, and WinML is an evaluation
option for ONNX voice acceleration. No additional stack or model was installed.
Final source gates: 1128 passed, two skipped, zero failures; all 29 focused
inventory/admission/lifecycle tests, cloud:check and workstation check pass.
Publication safety covers 950 candidate files. No renderer or dependency change.
Production readiness and physical-device/voice/Apple tests remain separate
requirements.

# Final source verification — 21 October 2026

Full suite: 1,119 passed, two skipped, zero failures. All 64 focused
runtime/provider tests, cloud:check, workstation check and the isolated
Electron renderer/IPC smoke pass. Browser source checks cover offline and
reconnection, personalization and history deletion during generation. Both
Android clients pass offline lintPreview compilation. Physical Samsung tests
are postponed by the owner; iOS has not been compiled or tested on Apple.

This is a source update only. No installer, APK, web deployment, model
promotion or production service restart was performed. Public inference
remains blocked by runtime admission and quality requirements. The next
operational step is a concrete native distribution verifier and capability
integration, followed by isolated quality and recovery gates before promotion.

# Native lifecycle and cancellation boundaries — 21 October 2026

Added an isolated native process manager with authenticated model probes,
single-flight startup/recovery, bounded admission and shutdown, immutable local
configuration and no reuse or termination of foreign listeners. It reuses the
existing environment filter and owned-process termination helper. There is no
default native admission implementation: a trusted verifier must explicitly
bind its verdict to the executable, model, alias and usage. Evaluation admission
cannot satisfy the public distribution gate. Production registration is still
absent; this is not a public-service recovery announcement.

The final Vulkan smoke passed under Node (6.57s startup/6.65s recovery) and
Electron utilityProcess (21.83s/25.60s), including fresh integrity checks,
unauthenticated rejection, chat, cancellation, subsequent chat and shutdown
without an owned process remaining. These are isolated lifecycle
measurements, not intelligence or voice benchmarks. The initial Deep attempt
with 768 total tokens stopped without a valid final answer. A declared variant
with the same total and a separate 512-token reasoning cap completes 100 raw
and 100 pipeline cases: 88/100 and 89/100, with about 6.7s median latency. Both
still fail mandatory/category gates; no promotion. Quick and Deep change both
mode and budget, so this does not isolate the cap's effect or compare competitors.

A private owner channel now closes the native child when its owner disappears.
A real parent SIGKILL test verifies the listener disappears; standalone launch
without the owner channel is rejected. Node uses IPC; Electron uses its utility
process and MessagePort API, preserving RunAsNode:false. Final checks exposed
and fixed delayed port release and shutdown waiting for a close event after
exit had already confirmed termination. Binary/dependency admission remains
separate. Failed smokes are retained alongside the final successful probes.

AIRuntime now discards results and callbacks after cancellation/session
replacement, frees external abort listeners and prevents an old finally or
error from clearing a new request or changing its circuit breaker. Focused
runtime/provider checks pass; see the final verification checkpoint for totals.
Model Factory still has zero approved training examples/preferences: SFT/DPO
remain blocked. No private conversation, vote or holdout is training data.

# Current native technology and shared evaluation — 21 October 2026

The existing eval lab now shares one network-free inference core across trusted
isolated transports. Its Ollama CLI retains endpoint/RAM/CPU checks. Raw mode
does not use deterministic replies or repair; pipeline reports keep those
separate from first-pass model quality. Three new source tests cover this
contract without network, private data or models. Native MinP/presence penalty
are explicit and validated; live defaults remain unchanged.

A real native HTTP500 during internal response review was reproduced: current
templates require an initial system message. Chat/stream payloads now join only
existing system instructions at the beginning, preserving their order and all
user/assistant content. The regression includes malicious-looking system tags
in user text and verifies they are never promoted to system instructions.

Tested the21October llama.cpp b11789 build with a pinned Qwen3.5-9B quantization.
Official runtime provenance, archive and extracted-file integrity pass; the
publisher's commit is recorded separately from the compiled-source commit.
Downloaded one hash-addressed candidate weight, no aliases or production model
changes, no vision projector. Full repeated holdout results: raw73/100,
pipeline76/100 (nine deterministic cases,25 reviews), official-sampling raw77/100.
Every variant fails a quality gate. The corrected pipeline completes without
the original500. One Deep text stream finishes in4.33s with separate reasoning,
matching final tokens, real cancellation and successful next request. This is
not a voice or competitor benchmark. No automatic promotion or training.

Fresh npm audits excluding optional dependencies report zero findings in both
repositories. Native C++ dependency coverage/admission and lifecycle still need
completion; signature checks and selected dependency advisories do not replace
them. Public readiness stays503, no production deployment and cloud stays off.
Final source gate after the template fix:1094 pass,2 skip,0 fail;39 focused
checks, cloud:check/check and publication safety pass. No renderer changes or
new dependencies; shell startup remains230565 bytes with deferred WebGL.

# Native inference candidate — 21 October 2026

Added an isolated llama.cpp adapter implementing the existing AIProvider
contract. Production configuration and bootstrap still exclude it; no runtime
admission, service update or cloud fallback is implied. Native unsupported
images/tools/embeddings/effort levels fail explicitly. Existing research/action
authorization is not replaced. Sixteen focused transport tests plus22 existing
runtime/admission tests pass. Review reproduced and fixed Deep request-timeout
compatibility and buffered SSE tokens arriving after cancellation.

Completed separate raw100-case Quick and Deep comparisons with the existing
14B weights and reviewed holdout:75/100 in each, below80% and failing five
must-pass cases. Quick median/p95184/868ms, Deep261/932ms in these short local
tasks. No repair, deterministic tools or training used. Exact final-format
failures remain failures. This is not a production-pipeline or competitor score.
Two real native streams confirm separate reasoning and matching final tokens;
time to final text on one small Deep prompt was about10.4–10.6s. Cancellation
works; the second recovery probe retains OK. rather than claiming exact OK.
Both owned candidate processes were stopped. No binary/model downloads.

Native dependency coverage and admission/ownership/recovery remain uncompleted;
zero C++ scanner matches and verified origin do not substitute for admission.
The selected candidate also fails quality. Public readiness is still503 and
distribution of updated services/website remains blocked. Cloud stays off.
See docs/SERVER_OPERATIONS.md and docs/STABILIZATION-STATUS.md for constraints.
Final source verification:1090 pass,2 skip,0 fail;38 focused runtime/transport
tests, cloud:check and check pass. Renderer startup remains230565 bytes with
deferred WebGL; the experimental adapter adds no renderer startup import.
Post-comparison loopback and public probes both return health200/ready503.

# Offline recovery and dependency patches — 21 October 2026

The canonical AI service worker now serves only root/index navigation, uses a
shell-content cache version, preserves unrelated caches, bounds stalled network
navigation and keeps successful responses usable if a cache write fails. API,
health and readiness responses are never cached. The website sync now exports
the same worker and manifest as the gateway; edge installation no longer
depends on the AI tunnel. Registration also works on secure loopback for real
source tests. Attachment notifications no longer imply active AI reasoning.

Four real-browser viewport/orientation cases pass for current source and four
for the existing production shell: offline reload, local history/deletion,
in-tab draft/attachment, font cache and reconnect without sending. The source
also verifies its expanded settings offline and503 warming-to-ready recovery.
Production still has the earlier settings; no new deployment is implied.
Unsent drafts and raw attachments intentionally do not persist after reload.
History reset tests also pass for active stream cancellation, late frames and
images, cross-tab reset and denied storage. Five settings/CSP/keyboard scenarios
pass. All data used in these checks is synthetic and isolated.

Fresh audits exposed Vite development-server advisories in both repositories.
Patched within the existing version lines:8.1.6 here and8.2.4 on website. No
other locked dependency version changed. Source suite1074 pass,2 skip,0 fail;
cloud:check/check and npm audit excluding optional packages pass. Website
release checks include registry signatures/attestations, vulnerability audit,
unit/browser tests, actual Workers runtime, budgets and deployment dry run.
The website's fresh Windows dependency install reproduces three npm extraneous
diagnostics for locked optional WASM helpers. Prune did not remove them; they
remain for platform compatibility, not as a claimed zero-warning tree.

The existing private search manager restored the already-provisioned SearXNG
container without pulling an image. A freshOnly query returned three HTTPS
sources with retrieval times through WebResearchService, in487ms for that one
sample. This is a working search probe, not end-to-end AI conversation quality.
The server task is enabled at boot with no configured delay and is running;
no PC restart or full cold-boot test was performed.

The latest checked official Ollama candidate0.40.7 is still refused by the
distribution gate, now63 High/Critical package matches. Only its signed audit
executable was probed, not activated. The alternative runtime is not admitted.
Public AI readiness remains503: source publication does not restore inference
or promote the website. Cloud remains disabled. Further QA-binary cleanup was
not applied because automatic approval rejected that deletion; do not retry it
through another command or tool. Current apps, models and rollback are retained.

# Control readiness reporting and physical checks — 17 October 2026

Private Control1.19.9/code43 was built, linted and installed as a data-preserving
Preview update. Five display/font profiles of the final APK on one physical
Samsung passed the Online visual/frame gate, including landscape and200% text. Observed gfxinfo
jank ranged0.35–0.95%; these measurements do not certify every device or zero
missed frames. Original display, density, font and rotation were restored.
The earlier Control42, intermediate43 and public114 evidence remains separate.
The final43 compatibility refinement was built/linted and installed; its code
hash matches the final APK. Its final physical matrix and eight interaction
checks pass against that exact artifact. Canonical Control evidence now refers
to the final APK; the previous matrix is preserved separately for rollback.

Physical checks passed for fixed section navigation during scrolling, scrolling
from the power dock, resetting scroll on section changes, both application
folders, and opening/cancelling both power confirmations. Dashboard navigation
and dock are hidden in confirmations. The new version also passed read-only
server verification and returned to Overview. No PC restart/shutdown, application
launch/close command, voice recording or personal chat submission was executed.

The dashboard exposed a real reporting bug: telemetry labelled AI online simply
because its gateway was alive. Source telemetry now uses the existing bounded,
cached readiness probe. The service-check endpoint retains its liveness status
and separately exposes aiReady. Control labels the private connection as
PC connected, and distinguishes known AI unavailability in the detail and check
result. When an older server omits the readiness boolean, the final client
displays AI unverified instead of treating its liveness as AI availability.
HTTP regression tests cover cold start, recovery, provider failure,
authorization and a stalled readiness probe without invoking inference.

The shared neutral settings palette now comes from the existing design tokens:
Inter, readable fields,48px icon actions and18px backdrop blur. Five browser
viewport/text scenarios pass with enforced CSP,200% text, no header collision,
Escape focus return and save/reset. Site checks pass44 unit and31 browser tests,
actual local Workers runtime, dependency/signature audit and deployment dry run.
These local checks are not a production deployment.

The next settings revision adds collapsible conversation, voice/connection and
device-data sections, shared neutral native pickers where supported, and a
sticky accessible header. Voice status remains separate from AI readiness.
Status reads abort on close and ignore late replies. JSON export warns that the
download is unencrypted; confirmed deletion reuses the existing cancellation
and local-memory reset. Isolated browser checks cover real open pickers, narrow
and enlarged text, keyboard/CSP, late status replies and synthetic export/delete.
Source suite:1070 pass,2 skip,0 fail; cloud:check and check pass.

The portable scanner and fresh vulnerability database now work without changing
the host PATH. Explicit scanner/cache overrides remain authoritative. Both the
installed Ollama and the latest official candidate remain refused by the
distribution gate with62 High/Critical package matches. No exception was added.
Synthetic speech synthesis and transcription through the actual local gateway
both returned200 and the expected sentence, at about5.0s and10.9s respectively
for that single cold clip. This is not a human acoustic or conversational test.

A pinned llama.cpp Vulkan build has verified official Sigstore provenance and
recognizes the GPU. Existing weights were reused for an isolated local probe.
The selected raw-model checks exposed calculation/format errors; one privacy
assertion failed textually without an observed private-data disclosure. Neither
these selected cases nor zero binary-scanner matches provide production
admission or a full quality comparison. No model/runtime promotion occurred.
AI readiness remains503, so production promotion is still held. Cloud remains
disabled; human voice tests, complete runtime admission, signed Stable delivery
and the other documented product gates remain open.

Cleanup removed182981308 bytes of generated Android build output and four old
APKs, retaining current versions and rollback. Both repositories have no npm
dependency-tree problems, no unused TypeScript locals/parameters and no known
findings in npm audits with optional packages omitted. Referenced dependencies
remain; a newer version alone does not establish that a package is unused.

Final source suite:1068PASS/2SKIP/0FAIL, cloud:check/check and Gradle
assemblePreview/lintPreview PASS. An earlier full-suite execution failed at the
entire wake-relay test file without diagnostics; its8 isolated tests and the
subsequent complete suite pass. The earlier failure is retained in the QA log,
with no demonstrated root cause. Control remains a debug-signed private Preview; no Stable
signature or public binary release is claimed. Public Android114 is unchanged.
The active server has not loaded this backend fix: public health is200 but
readiness remains503. Until the runtime security gate is resolved and the server
can be safely updated, its older telemetry can still report AI online; the final
client treats missing aiReady as unverified. Website
production and Windows installers were not updated. Human acoustic voice tests
and the wider commercial requirements remain open.

# Physical Android offline checks — 17 October 2026

Public Android6.5.24/code114 passed24 native SQLite/Keystore, composer continuity
and assistant authorization tests in the separate QA sandbox. Five display/font
profiles on one physical Samsung passed the existing Offline visual/frame gate,
including landscape and200% text. Observed gfxinfo jank ranged1.61–6.62% across
those sessions; these are not GPU completion measurements or proof of zero jank.
Original display, density, font and rotation were restored. Existing Online
matrix evidence was preserved separately; today's Offline results do not replace
it or certify online readiness. No personal history was cleared or sent.

The release app opens its keyboard and retains focus while toggling reasoning.
Attachment selection remains disabled while offline, so a real online picker and
upload recovery are not claimed. Control's initial Offline screen was observed;
private dashboard actions remain unverified until the phone joins the private
network. The PC is online in that network with no online peers currently visible.
Phone touches were paused for the owner to enable Tailscale. No power command,
voice recording, inference, runtime replacement or production deployment occurred.

The public readiness endpoint still returns503. Restore the admitted runtime
before preparing another exact website candidate or promoting production. The
latest scheduled availability runs now complete successfully while preserving
outage observations, as intended; this does not mean inference is available.
# Slow-history refresh regression verified — 16 October 2026

Initial reveal also waits for local conversation restoration. This prevents an
idle toolbar flashing before a slower IndexedDB read restores the written chat.
The existing storage timeouts remain; no chat content is exposed by the startup
barrier. Source suite1066 passes,2 skips, zero failures. Browser tests under the
real Worker CSP pass at320px, landscape844px and1440px, plus a reload with local
synthetic history and an1100ms delayed database open. Blob image decoding and
reduced motion pass. These are isolated tests without inference or personal data.
# Web startup and availability notifications — 16 October 2026

Source candidate: the public UI stays inert and invisible until its controls,
layout and local font are ready, with an800ms font deadline and a short reveal
that respects reduced motion. This removes intermediate controls during a slow
HTML response. Loaded, rejected and stalled-font regressions pass. Browser
streaming tests cover320px, landscape844px and desktop1440px.

Scheduled availability checks now retain real503/timeout samples and an explicit
online/degraded summary without treating an endpoint outage as collection failure.
Manual checks remain strict; monitor IO failures and artifact errors still fail.
No release or security gate is relaxed. Source suite1065 passes with2 skips and
zero failures; cloud:check/check and synthetic offline recovery pass. This does
not prove acoustic voice quality, physical Android performance or readiness.

The active AI endpoint returns health200 but readiness503, with runtime security
scan errors in the workstation log. No runtime was replaced or safety gate
bypassed. Frontend production promotion remains subject to the existing gates.
# Preview0.3.31 published and graphics verified — 11 October 2026

Public prerelease v0.3.31-preview.1 has eight verified GitHub assets from source8bc6c388514e9094f9a27eb5f66d837ace4e4d6a; Windows/Ubuntu CI38138653842 passes. Installer/bundle/SBOM and packaged smoke pass. The settings contrast correction is now included in the desktop package; no new geometry, font or animation controller. Android114 is unchanged and Control is private. Previous previews remain available. Windows remains unsigned/manual-install; no installation or headless-server restart was performed.

Graphic evidence and proposals are in UI_SPECIFICATION.md. The workstation measurements and synthetic browsers do not certify every OS or phone. ADB found no devices. One native Node test-host abort remains recorded separately from passing Electron tests. Two interrupted QA profiles remain because automatic approval rejected their cleanup; no alternative deletion was attempted. Runtime audit, voice human tests and commercial gates remain open.

# Graphics review and Preview0.3.31 prepared — 11 October 2026

Settings helper text now reuses the shared mist token; no new font, geometry or motion controller. Web Core QA measures renderer draw deltas and rejects absent/nonfinite/frozen metrics. Motion cleanup retries only its own exclusive temporary profile. Focused9PASS; final cloud:check/check/source-smokePASS and isolated suite1061PASS/2SKIP/0FAIL. Three desktop Core/fullscreen/full-reduced motion, ten desktop captures, forty synthetic web states and26 site/web captures were checked; see UI_SPECIFICATION.md for limits and next refinements. ADB had no devices: no new Android physical test is claimed. Version0.3.31 is prepared for an immutable new Preview; prior Preview30 remains untouched until build/installer/packaged-smoke/bundle and publication complete. No server restart, runtime replacement or automatic installation.

# Preview0.3.30 published — 11 October 2026

Public prerelease v0.3.30-preview.1 contains eight GitHub-verified assets from source c65eac6f9feb3438797a44d93b650d8fc3b0d6b3. Desktop memory provenance/expiry/export, editable artifact copies and the bounded local document recipe are included. Android6.5.24/code114 is reused unchanged; private Control is excluded. Windows installer validation, three consecutive packaged smoke runs, SBOM and bundle checks pass; Windows/Ubuntu CI passes. Preview29 remains available for rollback. The smoke shutdown correction uses the normal cleanup barrier; one separate Node test-host abort is recorded in local QA and was not counted as success.

Windows Preview is unsigned and requires manual installation; no automatic installer or active headless-server update was performed. Runtime distribution admission is corrected in source, but the upstream runtime audit remains blocked. Human acoustic tests are postponed by the owner. Web/Android memory and artifact editing parity, further integrations, isolated model comparisons and commercial prerequisites remain open; this release does not complete them.

# Preview smoke shutdown correction — 11 October 2026

Packaged smoke exposed an intermittent native exit3221225477 after forced window destruction during pending service cleanup. The smoke window now uses the normal quit barrier; exit diagnostics retain code and signal. Behavioral lifecycle test8PASS, cloud:check/checkPASS, isolated suite1060PASS/2SKIP/0FAIL and source Electron smokePASS. Rebuild and repeated packaged smoke are required before publishing Preview0.3.30. No installer execution or server runtime replacement.

# Preview0.3.30 build prepared — 11 October 2026

Source version incremented for a new desktop Preview; prior Preview29 assets
remain immutable. New desktop memory/artifact/recipe capabilities reuse existing
components and stores. Android6.5.24/code114 and private Control42 are unchanged.
Release check/check/tests/smoke passed before the metadata-only version change.
Build and installer/bundle validation must complete before publication; this
checkpoint does not claim that new binaries have been published or installed.
No server runtime replacement is included; its upstream audit remains blocked.

# Runtime admission boundary corrected in source — 11 October 2026

Managed Ollama defaults to an immutable distribution security profile. Only
explicit local nonpackaged/nonserver development uses the loopback exception.
Public guest and paired public-ingress chat check admission before settings
adaptation or provider preparation; anonymous model metadata uses the same
guard. Failed admission now stops provider initialization. Health/startup/recovery
require the admitted owned process, including a post-await check when it exits.
Private inference with an external runtime remains supported; public metadata
and public/server Ollama require an admitted distribution-profile managed runtime.
The production server command now invokes the strict distribution CLI gate.

Independent prepatch investigation and postpatch review completed. Review found
a process-exit race, reproduced and corrected; its original trigger is rejected.
Focused96 tests pass. cloud:check/check pass; isolated suite1059 passes,2 skips,
zero failures. Electron smoke, synthetic voice sessions at four widths and
encrypted synthetic backup recovery pass. Human voice testing was postponed.
This fixes the source policy mismatch, not upstream runtime vulnerabilities:
the existing runtime audit findings remain open. No running service or runtime
was replaced, restarted or promoted; the deployed service retains its earlier
version. A source fix is not a claim of production remediation or a full audit.

# Desktop memory, artifact copies and local recipe — 10 October 2026

Source changes after Preview29: local memory scope/provenance/last use,
explicit expiry and native unencrypted JSON export; AI artifact originals plus
six bounded editable copies persisted transactionally with stale-save rejection;
finite document copy/read recipe through existing WorkflowRuntime/ActionRuntime,
separate approvals, receipts,2MiB cap and workspace binding. Revocation remains
possible after workspace changes. No project files are changed by artifact edits.
Electron/IPC tests on a disposable synthetic profile pass memory export/cancel,
artifact edit/reload/original/three layouts/conflict, and recipe preview/approvals/
checkpoint reload/copied text/two actual receipts. Focused store/workflow tests
pass. Final cloud:check and check pass; the isolated full suite passes1050tests,
with2intentional skips and zero failures. Publication, hygiene and section
checks including the newly tracked shared modules pass. No new packaged release.

Website website8bd340b is published, complete GitHub CI38051859828 passes.
Its Braces roots are removed through native React/Vite SSR while preserving
the existing product components and Worker boundaries. Full release gate passes
43tests/27browser, actual Workers runtime, budgets and zero known audit findings.
Candidate8b4e1ea9-4b8b-49b4-b3d8-6b90f3d79851 passes14 preview routes.
Production promotion completed through the standard release path, including
postdeployment route/header checks and independent AI health verification.
Production version9580fd57-7a33-4b0f-bc8c-f44703ff8750 uses website8bd340b.
AI readiness recovered to200 automatically after its existing scanner was
restored. The managed runtime uses a pre-existing development-loopback policy;
this recovery does not resolve the separate distribution gate: runtime0.32.15
and candidate0.40.2 still report60 High/Critical module-level findings.
Reachability and the appropriate security profile for a public gateway remain
open. Official signature/archive hash verified; no new runtime was installed
and no new security exception was introduced. Earlier503-blocked notes are
historical. Desktop sourcef1ac4f2 CI38052957705 completed successfully on both
Windows and Ubuntu with secret checks. These features are not in Preview29.

# Completion checks and release evidence — 10 October 2026

Source CI38045727001 at065440f completed successfully on Windows/Ubuntu with
secret and dependency checks. Additional synthetic voice-session checks pass
at four viewports; encrypted backup recovery passes on disposable synthetic
data. These do not certify human speech/echo or external recovery of real data.
Knowledge governance passes; the current training dataset validates with zero
approved examples and zero preference pairs, so SFT/DPO remain blocked.
The100-case evaluation suite validates without running inference. The aggregate
SLO report has six passes, zero failures and three unmeasured indicators:
complete model evaluation, deep quality and the historical availability window.

A release-tooling defect was reproduced and fixed: Founder/Stable readers
rejected the UTF-8 BOM emitted by Windows PowerShell Android matrix reports.
Both gates now accept the leading BOM while preserving malformed-JSON rejection,
APK hashes, timestamp, Online state, profile and frame/jank checks. Both actual
five-profile Android reports are recognized. Nine focused tests pass; the final
source gate and isolated full suite pass:1045PASS,2SKIP,0FAIL. No application
runtime or package changed; published Preview29 remains immutable.

Website dependency remediation remains blocked. Independent scoped review
reproduced the Braces overflow through fast-glob in a fresh local process,
without a concrete public HTTP-input path in the current application. No patched
upstream version is available; no advisory suppression or deployment performed.
This does not complete the separate application-wide partial security scan.
See docs/PROGRAMMA-PRODOTTO.md for measured state and remaining prerequisites.
Installed Windows remains0.3.27; manual29 installation is needed before installed
ASAR/smoke/shortcut verification. A prior automatic installation was policy-blocked
and must not be retried through an alternative mechanism. No PC restart/shutdown,
model training/download, cloud inference or private-data deletion performed.

# Published Preview 0.3.29 — 10 October 2026

Published v0.3.29-preview.1 from2dbf0d3086705ccaa518168c8567f4a3eba173e1, with eight assets verified on GitHub. CI38045046741 passes on Windows/Ubuntu with secrets and dependency checks. Windows build, installer inspection, packaged smoke, SBOM346components, six-artifact bundle and Founder package pass. The headless service was restarted without rebooting the PC; live home/health/readiness return200 and the public page exposes the new memory behavior and29 download URLs. Isolated production browser checks pass at390x844 and1440x900 for history reload/reset, offline cached navigation, font and reconnect. Windows automatic installation remains blocked; the published setup must be installed manually before installed smoke and shortcut refresh. Android114 is unchanged.

Account-free web conversations use bounded browser IndexedDB, restored after reload. Reset invalidates late stream frames, pending attachment reads and stale database writes, clears draft/preferences and propagates to other tabs. Storage denial is explicitly shown as temporary memory. Original attachments, images and unsent drafts are not persisted. See docs/LOCAL-DATA.md for deletion and offline limits: browser history alone does not clear site data, and remote inference still requires the server.

The public request ledger persists opaque idempotency metadata without answer text. Replay is bounded RAM with five-minute expiry checks and periodic cleanup; authenticated reset clears only its installation and aborts active work. A late completion cannot recreate forgotten output. Restart retains tombstones without regenerating or replaying lost text. Antiabuse metadata and existing external backups remain distinct. Common conversational guidance preserves calm, criticism, cancellation and honest limits without simulated suffering.

Final source gate PASS; full suite1045PASS2SKIP0FAIL after browser fallback and availability diagnostics. Eleven focused monitoring tests pass. Browser reload/cross-tab reset/stale write/denied storage/late attachments pass, as do offline three viewports, personalization four viewports, web state layout40 captures, accessibility six surfaces and desktop motion. Android public114 was installed and both public114/Control42 passed five physical Online display profiles; no new Android code or APK version is claimed. Voice echo/full-duplex with humans, system assistant-button invocation, full security coverage, production signing, external restore and commercial readiness remain open. Windows29 packaging/publication and service restart are now verified above. Availability monitoring preserves failures and prints each HTTP result; an insufficient historical window is explicitly unmeasured. The latest scheduled failure returned503 while the only local server was powered off; live health/readiness now return200 and automatic boot startup is ready. Alerts remain enabled. Automatic Windows installation remains policy-blocked; no alternate installer attempt or PC reboot is authorized by this checkpoint. Local default/cloud OFF; no model training or download.
# Public continuity checkpoint

Updated 6 October 2026. This file is safe for source collaboration. Private data, credentials, workstation configuration and logs remain outside GitHub.

## Published Preview 0.3.28 / Android 6.5.24

Image providers and signed feeds now share bounded, cancellable response consumption. OpenAI image JSON, Comfy queue/history metadata and binary downloads have separate limits before allocation/parsing; unsuccessful reads cancel their bodies and local output cleanup retains the descriptor boundary. Android provider metadata, attachment reads and backup operations use isolated bounded workers and deadlines. Cancelled composer imports cannot persist into another conversation. Preview decoding runs off the UI thread after dimension/pixel checks and sampling; original attachment bytes and the existing 16 MiB backup limit remain intact.

Published as v0.3.28-preview.1 from58531df, with eight GitHub assets verified by digest and byte count. Source gate passes; complete Windows source suite:1040PASS,2SKIP,0FAIL. Kotlin compilation, Preview lint, Windows build/installer/packaged smoke, six-artifact bundle, registry signatures and clean Windows/Ubuntu CI pass. Accessibility checks cover six surfaces; motion and four views at four DPI scales pass. Preview remains unsigned commercially and updates are manual.

Windows automatic installation was rejected by the approval policy before execution. The installed version remains0.3.27 with its original ASAR; do not claim installed smoke for0.3.28. Manual installation of the verified package is needed before comparing its ASAR and refreshing/testing the configured shortcut. Physical Android provider/decoder/lifecycle tests are pending: ADB currently has no devices. Historical113/Control42 checks do not certify114. An uncooperative provider can retain the two isolated IO workers; admission stays bounded and chat/UI workers are separate, but provider termination is not guaranteed.

The current dependency audit identified GHSA-68fv-2mgg-jv7q in development-only source-map-js1.2.1. The lockfile selects the patched1.2.2; runtime/tooling audits report zero known vulnerabilities and source check/full1040PASS suite pass again. Windows was rebuilt against58531df before publication. Android114 has a verified Preview build; physical tests remain pending.

Codex Security completed an explicitly partial report:50/930 files at immutable b903433, with three source-validated availability findings. Remaining880paths are recorded after the delegated review reached its usage limit; architecture mapping does not count as whole-file audit coverage. Released source differs from that immutable report; Android physical verification remains open. No full security or commercial readiness is claimed. The owner selected local-only automation preparation with no additional always-on node; PC-off availability is not provided.

Live web app HTTPS health/readiness and both0.3.28 download URLs pass. Real service-worker offline/draft/cached-font/reconnection checks pass at390x844 and1440x900. These observations do not certify a long availability window or human voice. Website source has verified0.3.28/6.5.24 metadata and the patched development dependency, but production remains blocked by the braces dependency gate. Existing rollback packages and personal data are preserved.

## Verified 0.3.27 delivery

Windows 0.3.27 is published as v0.3.27-preview.1 from add45bed, with eight GitHub assets verified by digest and byte count. Installation, identical ASAR, native installed smoke and the configured shortcut pass. Clean GitHub Windows/Ubuntu CI, registry signatures, secret scanning and dependency audits pass. The server and desktop bridge are running; boot/logon tasks are enabled and service startup opens neither UI nor pet. The PC was not rebooted.

Live HTTPS health/readiness/home and the current Windows/Android download links pass. Two synthetic input probes completed: chat first token 3347/1075 ms, total 3401/1105 ms; TTS returned valid WAV in 8211/656 ms after startup/warm-up. These are individual observations, not a general benchmark or human voice/echo validation. Six old recoverable Windows installer/blockmap outputs were removed after matching GitHub digests and sizes, freeing 335759902 bytes. Versions 0.3.25, 0.3.26 and 0.3.27 remain locally available.

Android public 6.5.23/code113 and Control 1.19.8/code42 passed five physical Online profiles each; public native QA passed 24 tests. Control's authorized application closure passed through the real authenticated bridge. ADB disconnected before the final power/service confirmation checks; these and invocation from the actual assistant button remain pending. No power action was executed. Website source now has verified 0.3.27/6.5.23 release metadata and 37 passing local tests, but production deployment remains blocked by the dependency security gate.

## Startup recovery evidence

Installation of 0.3.26 exposed a cold Windows DPAPI timeout during bridge startup. The candidate retries a killed timeout once, bounded to 4+8 seconds, while retaining CurrentUser protection and denying cryptographic failures. Shutdown now preserves a bootstrap failure exit code after cleanup, allowing the existing task supervisor to retry. Thirteen focused tests and an actual Electron cleanup/exit1 check pass. Source check and final Windows suite pass: 1033 PASS, 2 SKIP, 0 FAIL. Build, installer, packaged/installed smoke and the six-artifact bundle pass. Android 6.5.23 is unchanged.

## Verified 0.3.26 delivery

Windows 0.3.26 was published as v0.3.26-preview.1 with eight verified assets and installed with an identical ASAR and refreshed shortcut. Clean GitHub CI passes on Windows/Ubuntu for 0055930. Android public 6.5.23/code113 build, lint, Debug signing and five physical Online profiles pass; 24 native tests pass in the separate QA sandbox. Previous releases remain available for rollback. Control 1.19.8 also passes five physical Online profiles; authorized closure of the test-owned Note application succeeds through the real bridge.

Control capabilities now use the common action contract, including authorized application closure. Two behavioral tests cover late microphone acquisition after Stop and overlapping activations. Availability gates recompute the bounded observation coverage from raw samples, filter the requested window and deduplicate observations conservatively. Missing observations cannot certify availability.

Web offline/reconnection and history cancellation checks pass. Codex Security completed an explicitly partial review of revision 8e2925c: 65/929 files reviewed, 864 deferred, one medium finding on untrusted Android ASSIST entry. The candidate protects the assistant Activity with the system signature permission and rejects ASSIST on the public launcher; native regressions pass. This does not constitute full repository security coverage. Physical invocation from the actual assistant button remains pending; the OS rejects shell attempts correctly. The final isolated Windows suite passes: 1030 PASS, 2 SKIP, 0 FAIL. Source check, packaged smoke, installer and six-artifact bundle checks pass. The earlier DPAPI timeout during a concurrent build did not recur in the focused test or isolated full suite. The authorized test application closure and clean GitHub CI were verified; remaining physical button checks are recorded above.

## Previous 0.3.25 delivery

Windows 0.3.25 Founder Preview is published as v0.3.25-preview.1 and installed on the maintainer workstation. Source revision: 00c083e. Eight release assets were verified against GitHub hashes and sizes. Installed ASAR matches the package; installer, native smoke and configured desktop shortcut checks pass. Previous releases remain available for rollback. Android public 6.5.22/code112 is published with verified build, lint and Preview Debug signing; its new physical test is explicitly deferred by the owner. Control 1.19.8 is unchanged. This is a technical Preview, not a Stable or commercially approved Beta.

GitHub complete CI passes on clean Windows and Ubuntu with official Node 24: secret scan, source gate, tests, registry signatures, runtime and tooling audits. Latest local Windows suite: 1024 PASS / 2 SKIP / 0 FAIL. The builder downloader now uses native fetch without the vulnerable HTTP cache chain; valid/invalid checksum tests pass and 49 dependencies were removed.

## Changes and evidence

- Control desktop observations refresh asynchronously and share a bounded cache. Late observations cannot overwrite a completed action. Real authenticated bridge probes after restart pass: first request 286 ms including local decryption, next four 1–2 ms. These are IPC measurements, not mobile end-to-end latency. Bridge and full UI remain hidden on service startup.
- Artifact result/original downloads preserve exact content, with separate icon hitboxes and recovered focus at 100% and 200%. Task phases are compact and explicitly expandable, respecting reduced motion.
- Android assistant uses system dimming, optional supported blur, a readable gradient and one Core renderer. Two icons retain attachment/text access in the same conversation.
- Public download URLs and publisher tags follow one version contract. Published releases accept identical retries without mutation and reject replacement assets; compiled changes require a new version.
- Public personalization passes CSP and four viewport checks. Offline preserves draft/attachment state without automatic send; history reset cancels generation and discards late frames. Live HTTPS health/readiness/home and both download URLs pass on 0.3.25. A synthetic public response completed in 4609 ms (first token 4348 ms); local TTS returned valid WAV in 6379 ms after service startup. These are one-input observations, not a general benchmark or human echo test. Always recheck deployed links after each service restart.
- Nine old recoverable Windows outputs were removed only after matching remote hashes/sizes, freeing 554921279 bytes. Both Git histories have verified recovery bundles and archived branch tips; only three integrated obsolete branches were deleted. Unmerged Dependabot proposals remain for review.

Application/server/Android source is on main; the separate website tree is on website in the same repository. Cloud source checks need no models, private knowledge, production credentials or active service. Source collaboration does not enable product cloud inference.

## Remaining prerequisites

Website source build, performance and 37 tests pass, including clean GitHub execution. Production promotion remains blocked by the dependency security gate for GHSA-vfj7-8cjw-p6xm (braces); do not bypass it. Source publication is not deployment.

Real human voice, STT accuracy and echo tests remain deferred; synthetic TTS does not prove natural conversation quality. Cold boot has not been tested by restarting the PC. Full security coverage, production signing, signed update origin and external restore remain open. No approved training data or model promotion is available. Always-on automations need an owner-selected node; iOS requires macOS/Xcode and a device. A paying pilot needs a selected service and actual customer measurements.

## Window controls, settings and touch feedback (0.3.40 candidate)

- The desktop window no longer uses Windows caption buttons over the transparent bar. Minimize, maximize/restore (icon morphs with the real state, including full screen) and close are integrated controls with Italian labels, contained hover/press areas and a red close state; only three known actions pass through a trusted IPC handler. Real QA `npm run qa:desktop:overlay`: 5 widths, controls centred, no collisions, bar draggable. Windows 11 snap-layout flyout on hover is no longer available (Win+Z still works).
- Settings: the new UI had no Ctrl+, shortcut and the menu said only "Preferenze". Ctrl+, now toggles "Impostazioni e preferenze"; menu, palette and shortcut list show it. The Electron smoke used to exit 0 silently when the renderer closed mid-check and still looked for an old Control Center button; it now fails on socket close, keeps the window alive 12 s, measures settled layout and verifies Ctrl+, , the profile menu, Control Center and window controls in real Electron.
- Live agent chip: the icon pulse drew a square box-shadow around the SVG; replaced by a breathing sparkle with soft glow and a conic light travelling around the pill (reduced motion respected). Phones: browser tap highlight removed; `press.ts` (lazy) gives a contained spring press via Web Animations without touching component transitions.
- Server independence verified: NexusNXS Server, Desktop Bridge and Watchdog run from this source checkout and `.nexus-data`; nothing depends on the installed app under AppData\Local\Programs, so uninstalling it leaves server, phone control and notifications running.
- Gates: npm test 1279 pass / 0 fail, check:ui 39/39 + 15/15, startup bundle 408907 bytes, real Electron smoke pass, overlay QA pass.

- Release 0.3.40: release:public:preview passed (verify, smoke, SBOM 331 components), manifest refreshed, bundle verified (5 artefacts), Founder Preview prepared. Next: push main, publish-github-preview, coordinated server restart with maintenance.flag, readyz and live checks.

## Server Console and windowless background tasks (14 November 2026)

- Cause of the window flashing every 2 minutes: NexusNXS Watchdog (Interactive) launched pwsh with
  -WindowStyle Hidden, but Windows 11 delegates consoles to Windows Terminal, which ignores it. Owner-session
  tasks now run through `conhost.exe --headless` (New-OwnerSessionTaskAction). Watchdog re-registered and
  verified: run at 10:50, state updated, no new WindowsTerminal/OpenConsole process. Note: conhost does not
  propagate pwsh's exit code (LastTaskResult 0); the watchdog keeps its own log.
- NexusNXS Desktop Bridge was registered from an administrator session: the user registration gets Access
  denied. Owner action, administrator PowerShell:
  `pwsh -File scripts/manage-headless-server-task.ps1 -Action install-bridge` (and `-Action install-watchdog`
  to move the watchdog to S4U, active before login).
- New `scripts/server-console.ps1` (+ `open-server-console.ps1`, `npm run server:console`):
  - full-screen two-column TUI with:
    - state and private/public readiness;
    - uptime and boot time;
    - process tree with RAM/CPU;
    - autostart;
    - AI engine (model, P50/P95, queue, CPU/RAM/GPU);
    - watchdog (last/next check, failures, restarts/hour);
    - maintenance;
    - intentional stop;
    - network (site, public AI, Tailscale);
    - data (free space, encrypted backup, security log, errors in the last hour);
    - recent events.
  - Keys: R restart, A stop/start, M maintenance, L log (errors filter, server/watchdog), D diagnostics, W web
    app, C data folder, P power, H guide, Q exit. Every action goes through the coordinated manager.
  - Power: requires typing SPEGNI/RIAVVIA, stops the server cleanly first (the PC is never touched if the stop
    fails), then `shutdown /t 60` with X to cancel (cancelling restarts the server).
  - Single instance (mutex). A console error goes to logs/server-console.log, and the server is never touched.
- Task `NexusNXS Console` (Interactive, at logon +12 s, windowless; opens Windows Terminal) plus the Start menu
  shortcut "NexusNXS Server Console". Installed and opened on this workstation; screenshot checked. Closing the
  console does not stop the server.
- Intentional stop: `-Action stop` writes `.nexus-data/server-stopped.flag`; start/restart remove it. The
  watchdog does not intervene while the flag exists and discards it if it predates the PC's latest boot.
- Checks:
  - `tests/server-console.test.js` (static contract plus simulated flows with a fake manager and fake shutdown);
  - `server-watchdog.test.js` and `headless-server-startup.test.js` updated; focused tests 45/45 and 12/12.
  - `npm test` 1295/1298: the only failure is "NexusNXS Control offre controlli…" on the Android changes still
    in progress in another session.
  - `npm run check` is over budget (411,707 bytes) because of `web/src/Core.tsx` from the core session; not in
    this commit.
- Observed in the console: security log "integrity false" with 4 critical events in 24 h (one is the PC
  shutdown requested on 13/11). To verify separately.

## Server Console minimized at logon (14 November 2026)

- The owner ran `install-bridge` and `install-watchdog` from an administrator PowerShell. Verified state:
  - Watchdog is S4U and windowless.
  - Bridge is Interactive and windowless. Re-registering it closed the running instance; it was restarted, no
    new terminal window appeared, and the presence process is active.
- At logon `open-server-console.ps1` opens the console minimized to the taskbar without taking focus
  (SW_SHOWMINNOACTIVE). It insists until the window stays minimized for 1.5 s, because Windows Terminal shows it
  again at the end of initialization. Tested twice with the real task: 1 window, minimized, 1 instance.
- The Start menu shortcut (`-Normal`) opens the console, or brings back to the front the one already open,
  without a second window.
- At logon, from NexusNXS: Server and Watchdog run in session 0 (invisible), the Bridge is windowless, and only
  the Console opens, minimized. No recurring windows.
- Server: at 11:08 "Runtime AI non raggiungibile" followed by a coordinated stop requested by the local manager;
  at 11:11 a start from the Console; ready again at 11:15 (`readyz` 32145/32147). The source of the 11:08 stop
  has been asked of the Control session (rescue gateway work in progress).

## Server Console: grafica corretta, quadro fermo, consumi minimi (14 novembre 2026)

- Bug grafico corretto: `[Math]::Max(0, 0.55)` in PowerShell sceglie l'overload intero e arrotonda, quindi
  barre sempre piene, sfumature a due soli toni, indicatore che lampeggiava invece di respirare e CPU del server
  arrotondata a 0. Ora i limiti usano `0.0`/`1.0`; un test di regressione lo verifica.
- Niente ridisegni continui: nessun riflesso che scorre sul pannello di stato. Il quadro completo si ricostruisce
  solo quando cambiano dati, dimensioni o avviso; ogni secondo cambiano solo orologio e indicatore. Le righe
  vengono scritte solo se diverse, dentro un aggiornamento sincronizzato (`ESC[?2026h/l`), quindi senza sfarfallio.
- Dati più leggeri: stato dei task via COM `Schedule.Service` (~15 ms invece di ~700 ms con i cmdlet), disco via
  `DriveInfo`, controlli lenti ogni 30 s (60 s da ridotta a icona).
- La finestra dedicata è sempre a colori (`-Color` passato dall'opener; `NO_COLOR` ereditato da shell di
  automazione o da Windows Terminal non la spegne più). `-NoColor` resta per i test.
- Misure reali: 5,9-6% di un core aperta, 1,5% ridotta a icona (prima 5-12%). Screenshot verificato: barre
  proporzionali, chip di stato con sfondo, colori corretti.
- Verifiche: `node --test tests/server-console.test.js tests/server-watchdog.test.js
  tests/headless-server-startup.test.js`: 24/24.
- Alle 15:39 il watchdog ha fatto un riavvio coordinato dopo 3 controlli falliti (server non pronto dalle 15:35).
  Era dentro la policy (1/2 l'ora) e il server è tornato pronto alle 15:41. La causa del blocco va analizzata a
  parte.
## Server Console: schermate secondarie al livello del quadro (15 novembre 2026)

- Registro (L):
  - stesso motore del quadro: scrittura delle sole righe cambiate, sincronizzata, invece di cancellare e
    ridisegnare tutto ogni 2 s;
  - le voci si decodificano solo quando il file cambia;
  - scheda con ore, glifi ✕ ▲ • e ripetizioni consecutive raggruppate (×N);
  - tasti a pillola E/S/Esc.
- Eventi recenti nel quadro: ripetizioni consecutive raggruppate (×N). Si leggono le ultime 40 voci, così le
  8 righe mostrate restano varie.
- Guida (H): scheda con testo a capo per parole, niente frasi troncate.
- Alimentazione (P):
  - scheda "SCEGLI" con tasti a pillola e conferma scritta indicata;
  - stesso flusso protetto: parola esatta, arresto del server, 60 s per annullare.
- Conferme (S/N) e ritorno alla console con tasti a pillola. La testata di ogni schermata ha marchio, orologio e
  titolo con barra d'accento.
- Verifiche:
  - `node --test tests/server-console.test.js tests/server-watchdog.test.js tests/headless-server-startup.test.js`:
    24/24;
  - `npm run check:sections` ok;
  - schermate rese in modalità scriptata e quadro dal vivo con screenshot (v0.3.41, ×14 visibile);
  - CPU 6,5% di un core con la finestra aperta.
## Security log: concurrent writers, benign forks and integrity (15 November 2026)

- Diagnosis of "Sicurezza: da verificare" (integrity false):
  - `security-audit.jsonl` had 7 breaks in its hash chain.
  - All of them are benign forks. Every line has an intact hash, and every orphan `previousHash` points to an
    existing event 2–3 lines earlier.
  - Cause: more than one process (headless server, installed desktop app) wrote the same file, each chaining
    from its own last hash in memory. No line was altered or removed.
- The 5 "critical" events in the last 24 h are all `availability.degraded` (a public ingress unavailable during
  restarts). They are not intrusions.
- Fix in `src/security/security-event-store.js`:
  - an exclusive cross-process lock (`.lock`, stale after 5 s) around load and append;
  - `syncFromDisk` before every append and summary, so the chain stays single and the summary includes the
    other processes' events;
  - at load, benign forks are repaired: the original is kept as `*.fork-repaired.<stamp>.jsonl`, the chain is
    rebuilt and a `journal.repaired` event is recorded;
  - a modified or removed line is never repaired and keeps integrity false;
  - integrity tolerates forks written by older code still running.
- Dry run on a copy of the real log: 7 forks repaired, integrity true, original kept.
- Checks:
  - `node --test tests/security-event-store.test.js tests/wake-relay.test.js`: 16/16.
  - `npm test`: 1310 tests, 1308 pass, 0 fail.
- Next: coordinated server restart with `maintenance.flag` to load the fix, then check `readyz` and integrity
  from `/internal/observability`.
## Watchdog: no restart while the server is repairing itself (15 November 2026)

- Cause of the 14/11 stall (15:35–15:41):
  - the AI runtime (Ollama) went down twice, at 15:34 and 15:37 local time;
  - the server recovered it automatically both times ("Runtime AI ripristinato automaticamente"), but the model
    was still warming up;
  - `/readyz` returned only `not_ready`, so the watchdog counted the warm-up as a failure and ran a coordinated
    restart at 15:39. That added another 2–3 minutes of warm-up.
- Fix:
  - `bootstrap.js` passes the AI phase (`ready` and `status`) to the gateway;
  - `/readyz` answers 503 `{status:'warming'}` during preload or self-repair (still 503, so clients behave the
    same);
  - `server-watchdog.ps1` reads the body even with a 503 and waits for `warming` for up to 15 minutes (persisted
    in `warmingSince`), then counts it as a failure again. Other statuses are unchanged: 3 failures, a server
    older than 10 minutes, at most 2 restarts per hour.
- Checks:
  - `npm test`: 1312 tests, 1310 pass, 0 fail, including new tests for the gateway phase and the watchdog wait;
  - `server-watchdog.ps1 -DryRun` against the live server: "Server pronto".
- Deployment: the watchdog is active at its next check. The gateway and bootstrap parts load at the next
  coordinated server restart (for example the next release).
- Open: why Ollama dropped twice on 14/11 at 15:34–15:37. Likely concurrent GPU/VRAM load from the parallel
  sessions; not confirmed.
## AI runtime: the 14/11 Ollama "crashes" were kills by NexusNXS itself (15 November 2026)

- Cause, from the server log of 14/11 (14:34:55 and 14:37:37 UTC):
  - "Runtime AI non raggiungibile" comes before "Runtime AI NEXUSNXS terminato" (SIGKILL / taskkill), so Ollama
    was still alive;
  - `ensureHealthy` runs before every AI request and keep-warm, and called `/api/version` with a 1.5 s timeout;
  - a single slow answer (Ollama under load: model loading, busy GPU or CPU with parallel sessions) was enough
    to kill it and reload it, causing minutes of warm-up and then the watchdog restart.
  - Ollama's output was discarded (`stdio: 'ignore'`), so its own error was impossible to see.
- Fix in `src/ai/managed-ollama-runtime.js`:
  - if the process is still alive, it is killed only after 3 confirmations, 2 s apart with a 5 s timeout
    (~20 s in total);
  - the confirmation is shared by concurrent requests;
  - a slow but active process logs "Runtime AI lento ma attivo: nessun riavvio." and stays up;
  - an exited process restarts immediately as before;
  - Ollama's stderr is saved to `.nexus-data/logs/ollama-runtime.log` (local only, rotates at 10 MB), with a
    marker at each start.
- Checks:
  - `node --test tests/managed-ollama-runtime.test.js`: 14/14, with a new slow-but-alive versus truly blocked
    test;
  - `npm test`: 1313 tests, 1308 pass, 3 fail. The failures are in the web core tests ("nucleo non chiuso in un
    box", shared breath, visual contracts), from the App web/desktop session's work in progress in
    `web/src`; they are not in these files.
- Deployment: coordinated restart with `maintenance.flag` to load this fix and the `/readyz` "warming" fix.
## Server: AI runtime health panel (15 November 2026)

- `ManagedOllamaRuntime` keeps a short history of missed health checks (type and time only, at most 200 entries):
  - `slow`: slow but alive, not restarted;
  - `blocked`: blocked after the confirmations;
  - `recovered` and `recovery-failed`: outcome of an automatic recovery.
- `healthReport()` returns the 24-hour counts, the last recovery and the models resident in VRAM. The models come
  from Ollama `/api/ps`: name, size and VRAM only, no prompts.
- `/internal/observability` (loopback only, never through the public ingress) has a new `runtime` section:
  - `phase`: `ready`, `warming` or `not_ready`;
  - the counts above, `vramBytes` and `models`;
  - the watchdog state: failures, restarts in the last hour and last check.
  A failing provider leaves only `phase` and does not break the response.
- The server console's "MOTORE AI" card has new "Salute" and "VRAM" rows.
- GPU guard (`OLLAMA_GPU_OVERHEAD`) not applied:
  - on 16 GB it would push part of the model to the CPU and make every answer slower;
  - first collect data from the panel (VRAM and slowdowns), then decide with numbers.
- Checks:
  - focused tests: runtime and gateway 91/91, console 10/10;
  - `npm test`: 1316 tests, 1314 pass, 0 fail;
  - console parser: 0 errors;
  - `check:sections` reports only `scripts/visual/lib/*`, which belong to the visual-tests session in progress.
- Deployment: loads at the next coordinated server restart (`maintenance.flag`).
## Server: coordinated restart to load the health panel (15 November 2026)

- Operation: restart requested by the owner, run through `manage-headless-server-task.ps1 restart` with
  `maintenance.flag` set.
- Revision: `main` at `3801bd8`, plus the Control session's uncommitted gateway change that sends runtime health to
  Control. Its gateway, runtime and watchdog tests pass on this tree (96/96).
- Expected check:
  - `/readyz` ready;
  - the `runtime` section appears in `/internal/observability`;
  - the "Salute" and "VRAM" rows appear in the console.
## Server restart result and GPU lesson (15 November 2026)

- Result:
  - restart at 18:04 local time; server ready only at 18:12 instead of about 1 minute, so the manager hit its
    360 s timeout;
  - the `runtime` section is live in `/internal/observability`: `ready`, with `qwen3:14b` fully in VRAM (14.4 GB).
- Cause of the delay: the Android emulator (qemu, Control session) held 10 GB of VRAM. Ollama loaded the model on the
  CPU only (`size_vram: 0` in `/api/ps`) and the warm-up timed out until the emulator was closed.
- Rules:
  - on this PC (16 GB GPU) the Android emulator runs with `-gpu swiftshader_indirect` (software rendering);
  - otherwise it runs only when the server is in maintenance;
  - the health panel's VRAM row shows the problem at once (`vramBytes` 0 while a model is resident).
## Control 1.29.0: "Console server" button (15 November 2026)

- What changed:
  - The "Le tue app" section of Control has a new "Console server" tile.
  - Tapping it opens the server console on the PC, or brings it to the front; it never closes it.
  - Closing the console never stops the server.
- Server (`desktop-application-catalog.js`):
  - the `server-console` entry starts `pwsh` hidden with `open-server-console.ps1 -Normal` (single instance,
    foreground);
  - it is "open" only if the PID in `.nexus-data/runtime/server-console.pid` still belongs to a `pwsh` or
    `powershell` process;
  - closing (API only) is limited to that PID.
  - The console writes the PID at start and removes it on exit.
  - The contract accepts `server-console`, and "Apri" is always a change for it, so it works even when the console
    is minimized after logon.
- Checks:
  - catalog, contract, headless and bridge tests: 42/42;
  - `npm test`: 1338 tests, 1335 pass, 1 fail, from the runtime test fixed in parallel by `fa870f6`, which then
    passes;
  - Control build 1.29.0 (versionCode 57), SHA-256 E53DA8DB…DCE9A, installed on the phone via ADB.
- Deployment: active after the coordinated restart of the server and the Desktop Bridge, and after the console is
  reopened (it must write the PID).
## PC shutdown requested by the owner (15 November 2026, evening)

- State before shutdown:
  - `.AI` main at `ff962b3` and `.SITE` website at `77b3fcf`, both clean and pushed;
  - no release running;
  - all secondary sessions archived.
- Open at the next start:
  - Preview 0.3.43 not published; resume steps in the 0.3.43 section (`4002816`);
  - delete the `Z:\[AI]\NexusNXS\.AI-release-0342` folder, now that its Ollama is stopped;
  - `?nxs-qa-time` sub-pixel repeatability on the site (`.SITE/CONTINUITA.md`);
  - check from the phone the Control 1.29.0 "Console server" tile, once the server and bridge are back on the new
    code and the console has written its PID at logon.
- Procedure: the server is stopped through the manager (`stop`), then Windows shuts down.
  - At the next start the "NexusNXS Server" task starts the server; the owner-stop flag expires at the PC restart.
## Release 0.3.43 resumed (16 November 2026)

- Operation: `release:public:preview` run directly from the `.AI` checkout on `main`.
  - At the start the checkout is clean and no other session is working, so no worktree is needed.
  - `NEXUS_SERVICE_URL=https://ai.nexusnxs.com`, with `.toolchains` and git on PATH.
- Then:
  - manifest refresh, verify-bundle, founder:package;
  - push and `publish-github-preview` → v0.3.43-preview.1;
  - coordinated restart with `maintenance.flag`;
  - site: sync, prepare and promote.
- Log: scratchpad `release-0343.log` (local only).
- Expected check: `/updates/preview` serves 0.3.43, signed and verified.
- Done before the release: the leftover `.AI-release-0342` folder (0.26 GB, no file in use) was deleted.
## Release 0.3.43 published (16 November 2026)

- Release run:
  - `release:public:preview` from the clean `.AI` checkout on `a1c8fba`;
  - npm test 1338 tests, 1336 pass, 0 fail;
  - installer built and verified, SBOM with 331 components.
- Manifest refresh (5 artefacts), `release:verify-bundle` PASS, `founder:package` OK.
- `publish-github-preview` → v0.3.43-preview.1: 9 assets, each verified on GitHub.
- Site:
  - sync-ai-shell had nothing to change, and sync-public-release reported Windows 0.3.43;
  - commit `a8f9c15`, then `release:prepare` produced the candidate (downloads 0.3.43);
  - `release:promote` → production `a9feafc9`: 13 routes, navbar, headers and AI health verified;
  - `website` pushed.
- Live feed:
  - `verifyRemoteReleaseFeed` on nexusnxs.com/updates/preview returns 0.3.43, channel preview, 5 artefacts;
  - the signature verifies with the app's Preview key (`nxs-preview-1`).
- Coordinated restart with `maintenance.flag`: ready in 24 s, `qwen3:14b` in VRAM (13.4 GB).
- Earlier the same day: the leftover `.AI-release-0342` folder was deleted.
- Next: installed desktops update themselves to 0.3.43. Also observe the first real update, with its toast and the
  boot-health check.
## Control: Terminale e Console server riparati (16 novembre 2026)

- Cause osservate sul PC:
  - Terminale: Node non vede l'alias `WindowsApps\wt.exe`, un reparse point che risponde EACCES a `existsSync`.
    - Il catalogo ripiegava su `pwsh.exe` lanciato staccato e senza console, che usciva subito senza finestra.
    - Il bridge rispondeva comunque OK dopo 3 s.
  - Console server: l'opener lanciato staccato usciva senza aprire nulla.
    - La chiusura uccideva solo il PID e lasciava in Terminal una scheda morta con lo stesso titolo.
    - Chiudere il Terminale (`taskkill WindowsTerminal.exe`) chiudeva anche la Console.
  - Tray: «Esci da NexusNXS» terminava il Desktop Bridge.
    - Control perdeva così le app del PC e il ripristino del server fino all'accesso successivo.
- Correzioni:
  - `desktop-application-catalog`:
    - `pathExists` (lstat) riconosce gli alias delle app;
    - pwsh/powershell di riserva partono via `cmd /c start`, in una console visibile;
    - la Console si apre direttamente con `wt` (titolo fisso, ambiente pulito), oppure torna in primo piano se è già aperta;
    - la Console si chiude con WM_CLOSE sulla sua finestra; il PID forzato resta come riserva;
    - con la Console aperta, Terminale chiude solo le altre finestre di Windows Terminal;
    - il primo piano riconosce la Console dal titolo.
  - `presence-bootstrap`:
    - apertura e chiusura confermate sullo stato reale entro 8 s, altrimenti un errore esplicito a Control;
    - in modalità bridge «Esci» chiude l'app e l'icona, ma il ponte resta attivo.
  - Control 1.29.1 (versionCode 58): tocco sulla Console = apri/chiudi, come per le altre app. Installato via ADB.
- Verifiche:
  - test: catalogo, contratto, headless, bridge, lifecycle e gateway 142/142; `npm test` 1337 pass, 0 fail;
  - dal vivo, sul bridge riavviato (solo il task Desktop Bridge, il server non è stato toccato):
    - chiudi/apri Console, apri/chiudi Terminale con la Console aperta, chiudi Console: tutti confermati in 1,3–2,9 s;
    - nessuna finestra residua.
- Da fare: un tocco reale dal telefono su Terminale e Console quando l'utente usa Control.
## Tray NexusNXS: l'icona segue l'app (16 novembre 2026)

- Problema: chiudendo NexusNXS (X, tray o Control) l'icona restava nel tray perché il Desktop Bridge la creava all'apertura della UI e non la toglieva più.
- Correzione in `presence-bootstrap` (solo modalità bridge):
  - l'icona esiste solo mentre la UI è aperta: chiusa la UI la rimuove `closeFullUi`, e `syncVisibility` la rimuove anche dopo la X;
  - tolta la voce «Riduci al tray», ormai equivalente a chiudere.
  - Il ponte resta invisibile in background per Control e per il ripristino del server, e il server dei modelli non viene toccato.
  - Il log presence registra quando l'icona viene mostrata e quando viene rimossa.
- Operazione: riavviato solo il task «NexusNXS Desktop Bridge»; il server (S4U) è rimasto attivo con lo stesso PID.
- Verifiche:
  - test presence 38/38; `npm test` 1337 pass, 0 fail;
  - dal vivo: apri/chiudi da bridge (Control) e chiusura con la X della finestra; ogni volta l'icona viene mostrata e poi rimossa.

## Accessibilità axe al massimo livello (16 novembre 2026)

- `check:ui` ora fa girare axe con tag wcag2a/aa, wcag21a/aa, wcag22aa e best-practice, e fallisce su qualunque gravità (prima: solo gravi o critiche).
- Corretti i quattro avvisi emersi:
  - heading-order: il Markdown normalizza i titoli di ogni risposta (il più alto diventa h2, nessun salto di livello);
  - target-size: le citazioni [n] sono a 6 px di distanza (centri ≥ 24 px, eccezione di spaziatura di WCAG 2.5.8);
  - landmark-unique: il piano di lavoro è un `role="group"`, non più una `section` regione ripetuta;
  - region / modale: il menu `Select` resta nel DOM dentro il dialogo `aria-modal` e si disegna nel livello superiore con l'API Popover.
    - Senza Popover usa ancora il portale nel body.
    - Prima era fuori dal dialogo modale, irraggiungibile per VoiceOver.
- Verifiche:
  - `check:ui` 39/39 scenari e 15/15 risoluzioni, zero violazioni axe;
  - typecheck ok; `npm test` 1337 pass, 0 fail;
  - `qa:visual` web 24/24 e core 90/90.

## Code-splitting della web app (16 novembre 2026)

- Prima: un solo bundle da 478 kB, incorporato nel documento a ogni richiesta (mai in cache).
- Ora:
  - Il CSS resta incorporato.
  - Il modulo d'ingresso (360 kB, gzip 117 kB) è `/assets/index-<hash>.js`:
    - porta il nonce;
    - è in cache permanente tra una visita e l'altra.
  - Su richiesta arrivano: Centro di controllo 46 kB, motion-features 37 kB, Panel, UpdateCard, Select, ConfirmDialog, WindowControls e press.
  - L'ingresso non può restare incorporato: i chunk lo importano per URL, e una copia inline verrebbe eseguita due volte.
  - CSP del gateway e dell'edge: `script-src 'nonce-…' 'strict-dynamic'`.
- 250 kB non è raggiungibile restando su React: react-dom pesa da solo circa 180 kB minificati.
  - Servirebbe passare a Preact, che non è autorizzato.
  - Il budget dell'ingresso è < 380 kB (test `public-web-app` e budget del sito).
- Conversazione: resta agganciata al fondo anche quando l'altezza cresce dopo il montaggio (ResizeObserver).
  - Prima, su telefono, le azioni dell'ultimo messaggio finivano sotto la barra di scrittura.
  - Riapprovate le baseline web conversation-390-dark/light.
  - `run-web.mjs` attende `networkidle`.
- Verifiche:
  - `npm test` 1337 pass, 0 fail; `check:ui` 39/39 e 15/15 con axe completo;
  - `qa:visual` web 24/24 e core 90/90, due esecuzioni consecutive;
  - pagina reale del gateway con la CSP vera in Chrome: chunk dell'avvio e ConfirmDialog su richiesta caricati, 0 violazioni CSP.
- Edge (`.SITE`):
  - `sync-ai-shell` copia la build in `public/ai-assets`, sostituendo quella precedente;
  - il worker serve `/assets/<nome>` da lì con cache immutabile, e i nomi sconosciuti vanno ancora al PC;
  - pagina e codice restano coerenti anche con il PC su un'altra build o offline;
  - test 50/50, e2e 40/40 (app avviata dall'edge con il PC offline).
- Operazione in corso:
  1. commit;
  2. riavvio coordinato del server con `maintenance.flag` (`manage-headless-server-task.ps1 -Action restart`);
  3. `release:prepare`/`release:promote` del sito.
  - L'ordine è sicuro: la vecchia pagina dell'edge è autonoma.

## Chat: scorrimento libero durante la risposta (29 novembre 2026)

- Problema: mentre arrivava la risposta, scorrendo verso l'alto la chat tornava in fondo a ogni token.
  - Causa: rotella fluida e inerzia del touch salgono a piccoli passi; il primo passo resta entro 12 px dal fondo e la vecchia regola riagganciava.
- Correzione: `web/src/follow-scroll.ts` (`nextFollowState`) decide con direzione e gesto recente (rotella, dito, tasti, barra di scorrimento): salire stacca, solo scendere fino in fondo riaggancia.
  - Test `tests/web-follow-scroll.test.js`; verificato nel preview con crescita simulata.
- Pubblicato: commit a5beff0, server riavviato in modo coordinato (pronto in 168 s), sito cee8dac promosso (versione 30d56202), `ai.nexusnxs.com` serve `index-CIDw1qBg.js`.
  - Nel primo `verify:release` un test e2e Firefox delle particelle è fallito sotto carico (motore AI in avvio); isolato 9/9 su tre motori e verifica completa ripetuta 118/118.

## Avvio, ripresa delle risposte, coda Control, CSP (29 novembre 2026)

- Avvio misurato (riavvio delle 12:57):
  - runtime pronto in 56 s, di cui 48 s nella scansione Grype;
  - modello qwen3:14b caricato in 105,6 s.
  - Causa comune: database Grype (3,5 GB) e modelli stanno su Z:, SSD esterno USB.
- Correzione operativa:
  - la cache Grype veloce prevista da `runtime/scanner-cache.json` (sul disco NVMe di sistema) non esisteva, quindi il launcher ricadeva sulla cache USB;
  - preparata copiando il database ufficiale (costruito il 29/11, valido); la cache portatile resta per il rollback;
  - stessi risultati sul binario reale: GO-2026-6860 High (eccezione revisionata, scade il 7/12), più due Medium e uno Unknown.
- Modelli su NVMe: non fatto, serve la decisione del proprietario (la portabilità su Z: è voluta).
- Web (`web/src/stream-retry.ts`, `api.ts`):
  - un calo di rete (fetch o lettura falliti, stream chiuso senza esito, 502/504, 503 offline dell'edge) riprende dallo stesso cursore con pause crescenti, circa 90 s in tutto;
  - durante la preparazione del motore (503 not_ready, prima del primo token) il messaggio aspetta fino a 5 min e parte da solo.
- Control 1.33.2 (versionCode 72): un'immagine che non è arrivata al server (-1 in meno di 20 s, 502/503/504) riparte da sola con 6 tentativi in circa 2 min; un timeout lungo non si ripete.
- Gateway:
  - `/api/csp-report` (`src/remote/csp-report.js`) registra `csp.violation` come info;
  - niente query, niente estensioni, al massimo 3 rapporti per richiesta;
  - limiti: 12 al minuto per indirizzo, 120 al minuto in totale.
  - CSP del gateway e dell'edge con `report-uri`/`report-to` e `Reporting-Endpoints`.
  - Pulizia ogni 5 min delle sessioni ospite scadute, prima tolte solo al tetto di 5.000.
- Sito: test e2e delle particelle senza attese fisse (18/18 con 6 esecuzioni parallele).
- Verifiche: `npm test` 1397 test, 0 falliti; typecheck, sections, build web ok.
  - Control installato via ADB (versionName verificato); prova visiva non fatta, telefono bloccato.
  - Percorso di ritentativo di Control coperto solo da test statico e revisione: non simulabile senza staccare la rete del telefono.
- Pubblicato:
  - commit 7def75b, tag `control-1.33.2`;
  - APK archiviato (SHA-256 37e3810b…) e installato;
  - server riavviato: Grype da 48 s a 3,2 s, gateway su circa 10 s dopo l'avvio, pronto in 119 s (prima 168), il resto è il modello da USB;
  - sito cfec6cf promosso (versione 2b03f0f2), `verify:release` 118/118;
  - live: `index-CU6QgCB-.js`, CSP con `report-uri`, nessun errore in console.
  - Il rapporto di prova `probe.invalid` resta nel registro di sicurezza come info (catena hash, non si rimuove).

## Modelli su NVMe (29 novembre 2026, autorizzato dal proprietario)

- Copia della libreria portatile `.ollama` (solo `blobs`, `manifests`, `manifests-v2`) su un disco NVMe locale:
  - 41 file, 62,16 GB, robocopy senza errori in 3 min;
  - 32/32 blob verificati contro il nome `sha256-…`, manifest identici byte per byte.
- Selezione: `runtime/model-library.json` nella radice dati privata (fuori da Git), letto da `Initialize-NexusModelLibrary` in `run-headless-server.ps1`.
  - Imposta `NEXUS_OLLAMA_MODELS` solo se la directory e le sue `blobs`/`manifests` sono directory reali.
  - Con file invalido o disco assente torna alla libreria portatile; la copia su Z: resta per il rollback.
  - Test in `headless-server-startup.test.js`, documentazione in `docs/SERVER_OPERATIONS.md`.
- Attenzione: i modelli scaricati dopo finiscono nella copia locale; vanno rispecchiati su Z: prima di usare il disco esterno da solo.
- Riavvio coordinato:
  - server pronto in 33 s (prima 119, all'inizio della giornata 168);
  - qwen3:14b letto dalla copia NVMe in 13,6 s (prima 105,6 dall'USB), confermato dal log del runtime;
  - risposta reale dalla pagina pubblica ok.
- Rollback: rimuovere `runtime/model-library.json` e riavviare in modo coordinato; il server torna alla libreria su Z:.

## Pesi immagini su NVMe, archivio in Control, riallineamento (29 novembre 2026)

- Copiati su NVMe solo i tre componenti attivi di z-image turbo (18,3 GB): dimensioni e SHA-256 corrispondono a `config/local-image-runtime.json`.
  - Il vecchio SDXL di rollback resta solo su Z:.
- `runtime/model-library.json` ha il campo facoltativo `imageModelDirectory`:
  - il gestore immagini lo usa solo se tutti i componenti attivi hanno la dimensione esatta;
  - in quel caso scrive `runtime/comfyui-model-paths.yaml` (`is_default: true`), altrimenti lo toglie;
  - a ogni avvio scrive `runtime/image-model-storage.json` (etichetta e pid, nessun percorso).
- Server: `src/ai/model-storage.js` confronta copia veloce e portatile (manifest per contenuto, pesi per nome e dimensione) al massimo ogni 10 min. Il rapporto passa da `runtime.storage` (solo etichette e conteggi).
- Control 1.33.3 (versionCode 73): riga «Archivio modelli» in Sistema › Runtime AI, evidenziata se la riserva portatile è indietro.
- `npm run models:mirror` (`-WhatIf` per l'anteprima): aggiunge alla libreria portatile ciò che manca, attraverso un file `.partial` verificato per SHA-256, senza cancellare nulla. Oggi: 0 da copiare.
- Verifiche: `npm test` 1404 test, 0 falliti; typecheck e sections ok; test dedicati in `tests/model-storage.test.js`.
- Riavvio coordinato (servizio immagini fermato prima):
  - server pronto in 22 s, generatore immagini attivo a 62 s;
  - ComfyUI registra i percorsi extra su NVMe per diffusion_models, text_encoders e vae;
  - stato `fast` legato al pid attivo; `runtime.storage` = chat fast, immagini fast, riserva allineata.
  - Prima immagine a freddo: 54,6 s. Il gestore indicava circa 2 min dall'USB; non misurato oggi.
- Rollback immagini: togliere `imageModelDirectory`, fermare il servizio immagini e riavviare in modo coordinato.
- Pubblicato: commit 3bbff2e, tag `control-1.33.3`, APK archiviato (SHA-256 c92b23bd…) e installato.
  - versionName verificato; riga «Archivio modelli» non vista sul telefono (bloccato).

## Resume

Read AGENTS.md, this file, docs/STABILIZATION-STATUS.md and docs/ROADMAP.md; on the workstation read the parent operational checkpoint and RIPRESA.md. Inspect Git, process state, release hashes and logs before repeating an interrupted operation. Keep local inference as default and cloud disabled. Do not restart or shut down the PC without current explicit authorization.

## 2026-12-12 — Open source AGPL-3.0, avvisi legali e Control 1.33.4 (in corso)

- Licenza scelta dal proprietario: AGPL-3.0-only (testo ufficiale gnu.org, SHA-256 0d96a4ff…). LICENSE e NOTICE in .AI e .SITE, CODE_OF_CONDUCT, CONTRIBUTING con DCO, THIRD_PARTY_NOTICES.md generato da scripts/generate-third-party-notices.mjs (80 pacchetti npm, 0 licenze fuori lista) e controllato da check:publication.
- Web/desktop: impostazioni con link a codice sorgente, licenza, terze parti, privacy, termini (AGPL §13). Desktop: i link HTTPS con target _blank ora si aprono nel browser di sistema (prima venivano bloccati in silenzio).
- Sito: privacy riscritta (titolare, basi giuridiche, conservazione 24 h / 30 giorni, Cloudflare, diritti, Garante), termini con licenza e contenuti AI, footer con codice sorgente.
- Control 1.33.4 (versionCode 74): gruppo Sistema › Open source. Operazione in corso: build APK, prova su emulatore (ADB del telefono non disponibile), poi commit e pubblicazione.

- Verifiche 12/12: npm test 1409 (1407 pass, 0 fail, 2 saltati); typecheck, check:sections e check:publication OK; Control 1.33.4 installato su emulatore (versionCode 74 verificato), matrice visiva Offline PASS su 5 profili senza crash. Sistema › Open source non visibile sull'emulatore perché non è associato al PC: coperto da test statico. Web: impostazioni spostate in un modulo a richiesta (Settings, 3,7 kB), modulo d'ingresso da 360,2 a 357,0 kB; link legali verificati nel browser anche a 375 px. Corretti lo script della matrice (etichetta «NEXUS · OFFLINE») e il banco di prova della finestra. Prossimo passo: commit, tag control-1.33.4, sincronizzazione shell e rilascio del sito.

## 2026-12-12 — Incidente: runtime AI bloccato, aggiornamento Ollama 0.40.22 (in corso)

- Causa: l'eccezione revisionata per GO-2026-6860 (x/net v0.61.0, pacchetto html non compilato) è scaduta il 7/12; dal 12/12 il gate Grype blocca Ollama 0.40.9 e il server resta not_ready (chat pubblica ferma, promozione del sito fermata dal controllo di salute AI).
- Esiste Ollama v0.40.22 ufficiale (x/net v0.63.0). Il proprietario ha autorizzato download (base 1.770.695.005 byte, rocm 282.148.504 byte), installazione e riavvio coordinato del solo server. Operazione: prepare:ollama -ReplaceBlocked -KeepBackup, poi rimozione dell'eccezione scaduta, riavvio coordinato, readyz 200, release:promote del sito.
- Risolto 12/12: Ollama 0.40.22 installato con prepare:ollama (firma Ollama Inc valida, gate Grype superato tre volte, 0 High/Critical, SHA-256 ollama.exe 617acbf6…; backup 0.40.9 conservato in vendor/ollama). Eccezione GO-2026-6860 rimossa. Riavvio coordinato: server pronto in 59 s, qwen3:14b in VRAM, readyz locale e pubblico 200.
- 12/12 in corso: avviso scadenza eccezioni di sicurezza del runtime (reviewedExceptionStatus nel pannello salute, src/remote/runtime-security-watch.js con evento opaco runtime-security al massimo 1/giorno, Control 1.33.5 vc75 con riga «Eccezioni sicurezza» e notifica che apre Sistema). Test mirati 31/31; seguono npm test, build APK, emulatore, commit, tag control-1.33.5, riavvio coordinato del server.
- 12/12 verificato: npm test 1412 pass/0 fail/2 skip, check:publication OK, APK Control 1.33.5 (vc75, SHA-256 F94BECCA…95AB) avviato su emulatore in 626 ms senza crash e installato sul telefono via ADB wireless (solo installazione). Notifica runtime-security coperta da test statici: emulatore non abbinato al PC. Segue commit, tag control-1.33.5 e riavvio coordinato del server per attivare il controllo periodico.
- 12/12 chiuso: commit e4dfc1d su main, tag control-1.33.5 pubblicato, APK archiviato (SHA-256 b9234368…) reinstallato sul telefono. Riavvio coordinato del server: pronto in 34 s, flag rimosso, readyz pubblico ready. Stato eccezioni attuale: nessuna (nessun avviso atteso).
- 12/12 base grafica comune: config/nexus-design-tokens.json genera ora anche web/src/design-tokens.css e .ts (colori, curve, 8 durate); styles.css e motion.ts li usano (154 durate sparse portate sui token), colore pericolo unico #FF9A91 su web e Control. npm test 1416/0/2, check:publication OK, Control compila. Prossimo: restyle completo web/desktop (Jarvis cosmica) e Control (centro di comando).
- 12/12 web: formule LaTeX leggibili (web/src/math-text.ts: \text{}, spaziature, greche, pedici, frazioni annidate; prima uscivano '\textm^3'), nucleo in conversazione attenuato a 0.14 per la leggibilita. Suite 1418+1 pass/0 fail. Segue pubblicazione sito (sync-ai-shell, verify:release, prepare, promote).
- 12/12 restyle web 1: telemetria olografica attorno al nucleo in home (web/src/CoreTelemetry.tsx: stato, latenza misurata, modalita, ora; controscala su --hero-scale, solo >=1100x680, ferma con movimento ridotto). Nucleo p50 4,2 ms / p95 4,3 ms con telemetria. Suite 1423/0/2. Segue pubblicazione sito.
