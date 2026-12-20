/**
 * Novità pubbliche di NexusNXS AI (web e PC). Solo funzioni rilasciate e verificate;
 * niente strumenti privati del proprietario. Le più recenti in cima.
 */
export type SiteUpdate = { date: string; label: string; title: string; text: string; tag: "Nuovo" | "Migliorato" | "Sicurezza" };

const slug = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Ancora stabile di una novità: stessa nella pagina /novita, nel feed e nella ricerca rapida. */
export const updateAnchor = (item: SiteUpdate) => `${item.date}-${slug(item.title)}`;

export const SITE_UPDATES: readonly SiteUpdate[] = [
  { date: "2026-12-20", label: "20 dicembre 2026", tag: "Migliorato", title: "Ricerca sul web aggiornata", text: "Il motore di ricerca open source che gira sul server è passato alla versione di dicembre 2026, provata con ricerche reali prima del rilascio. Se non è disponibile, la risposta lo dice e usa Wikipedia." },
  { date: "2026-12-20", label: "20 dicembre 2026", tag: "Migliorato", title: "Immagini in pochi secondi", text: "Il generatore di immagini ora usa FLUX.2 [klein], open source: un’immagine 1024×1024 arriva in 7–12 secondi invece di oltre mezzo minuto, con le scritte dentro le immagini più nitide." },
  { date: "2026-12-20", label: "20 dicembre 2026", tag: "Nuovo", title: "Fonti in diretta e /fonti", text: "Con «Cerca sul web» le fonti compaiono sotto la risposta mentre si scrive. Il comando /fonti confronta cosa dicono siti diversi e indica dove concordano e dove no." },
  { date: "2026-12-20", label: "20 dicembre 2026", tag: "Nuovo", title: "Ricerca sul web dal vivo", text: "Accendi «Cerca sul web» dal menu della modalità: ogni risposta parte da una ricerca in tempo reale e mentre lavora vedi cosa cerca e quali siti sta leggendo, con le fonti citate." },
  { date: "2026-12-20", label: "20 dicembre 2026", tag: "Migliorato", title: "Il backup viene messo alla prova", text: "Una volta al mese il server ripristina per intero l’ultimo backup in una cartella separata e controlla che ogni database sia integro, senza toccare i dati in uso." },
  { date: "2026-12-20", label: "20 dicembre 2026", tag: "Nuovo", title: "Backup cifrato ogni settimana", text: "Il server salva ogni settimana una copia cifrata di conversazioni, memoria e impostazioni su un disco separato, ne verifica l’integrità e la può ripristinare. La chiave non lascia mai il server." },
  { date: "2026-12-20", label: "20 dicembre 2026", tag: "Migliorato", title: "Il motore AI si accende prima", text: "Quando il motore viene riacceso dopo una pausa, la verifica delle vulnerabilità già fatta sullo stesso identico programma viene riusata per qualche ora: firma, versione e impronta si ricontrollano comunque a ogni avvio." },
  { date: "2026-12-18", label: "18 dicembre 2026", tag: "Nuovo", title: "Nuovo modello: NexusNXS Apex", text: "Il server ora risponde con NexusNXS Apex, basato su Gemma 4 (open source, Apache 2.0). Scrive molto più in fretta e legge i testi lunghi in pochi secondi, con risposte più accurate nei nostri test." },
  { date: "2026-12-18", label: "18 dicembre 2026", tag: "Migliorato", title: "L’app desktop si aggiorna da sola", text: "Le nuove versioni verificate arrivano in background e si installano quando non stai usando l’app: la riapri e la trovi già aggiornata, senza controllare nulla." },
  { date: "2026-12-17", label: "17 dicembre 2026", tag: "Migliorato", title: "Stato “in pausa” onesto", text: "Quando il motore AI viene spento per manutenzione, la home e la pagina Stato lo dicono chiaramente: “in pausa”, non un guasto. Il resto del servizio resta raggiungibile." },
  { date: "2026-12-16", label: "16 dicembre 2026", tag: "Migliorato", title: "Feed più semplice da seguire", text: "Un tocco copia l’indirizzo del feed da incollare nel tuo lettore RSS. Se lo apri nel browser, ora lo leggi impaginato come il resto del sito." },
  { date: "2026-12-16", label: "16 dicembre 2026", tag: "Migliorato", title: "Nexo legge con te", text: "Quando scorri una risposta lunga, Nexo segue le righe con lo sguardo. I suoi movimenti non si sovrappongono più e le icone sono più nitide e decise in tutta l'app." },
  { date: "2026-12-16", label: "16 dicembre 2026", tag: "Nuovo", title: "Stato del servizio nella home", text: "Accanto alle novità vedi subito se NexusNXS AI è online; un clic apre la pagina Stato con lo storico a 90 giorni." },
  { date: "2026-12-16", label: "16 dicembre 2026", tag: "Migliorato", title: "Un link per ogni novità", text: "Ogni voce di questa pagina ha il suo collegamento diretto da copiare e condividere. La ricerca rapida trova anche le novità: scrivi “feed” o “immagini” e ci arrivi subito." },
  { date: "2026-12-16", label: "16 dicembre 2026", tag: "Nuovo", title: "Vai ovunque con Ctrl K", text: "Sul sito premi Ctrl K (o “/”) e scrivi dove vuoi andare. Se cerchi altro, la domanda passa alla chat già pronta: la rileggi e la invii tu." },
  { date: "2026-12-16", label: "16 dicembre 2026", tag: "Nuovo", title: "Cerca nelle chat per significato", text: "La ricerca trova una conversazione anche quando non ricordi le parole esatte: “viaggio in Asia” trova la chat su Kyoto. Il modello gira sul server NexusNXS e i testi non vengono conservati." },
  { date: "2026-12-16", label: "16 dicembre 2026", tag: "Sicurezza", title: "Motore AI verificato a ogni avvio", text: "Firma ufficiale, versione e vulnerabilità note vengono controllate prima di ogni avvio. Il motore accetta connessioni solo dal server stesso." },
  { date: "2026-12-15", label: "15 dicembre 2026", tag: "Nuovo", title: "Temi che seguono le stagioni", text: "Scegli “Stagioni” nell’aspetto: il colore del Core cambia da solo durante l’anno, con una sfumatura speciale nei giorni di festa." },
  { date: "2026-12-15", label: "15 dicembre 2026", tag: "Nuovo", title: "Condividi una conversazione come pagina", text: "Esporta una chat in un’unica pagina HTML leggibile ovunque, senza script e senza collegamenti esterni." },
  { date: "2026-12-12", label: "12 dicembre 2026", tag: "Migliorato", title: "Il Core si accende mentre risponde", text: "L’animazione del Core segue la risposta in tempo reale, con movimento ridotto quando il sistema lo richiede." },
  { date: "2026-11-17", label: "17 novembre 2026", tag: "Nuovo", title: "Immagini direttamente nella chat", text: "Chiedi “genera un’immagine di…” oppure usa /immagine: l’immagine resta nel tuo browser." },
  { date: "2026-11-17", label: "17 novembre 2026", tag: "Nuovo", title: "Storico di disponibilità a 90 giorni", text: "La pagina Stato mostra quante volte il servizio era raggiungibile, misurato ogni cinque minuti e mai arrotondato per eccesso." },
];
