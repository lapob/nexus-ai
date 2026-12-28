package local.nexus.console;

/**
 * I due flussi del PC, separati: il motore AI (spegni, riavvia, accendi) e il server intero, che porta con sé
 * anche il collegamento di Control. Spegnere l'AI lascia Control collegato: alimentazione, app e file restano.
 */
interface ServiceControls {
    /** Arresta tutto il server: Control passa al varco offline finché non lo riaccendi. */
    void planServerStop();

    /** "ai-stop" o "ai-restart": conferma con l'emblema e sblocco del telefono, poi comando firmato. */
    void planAi(String action);

    /** Pausa a tempo del motore AI (60, 120 o 240 minuti): poi si riaccende da solo. Stessa conferma di Spegni. */
    void planAiPause(int minutes);

    /** Riaccende il motore AI subito: non toglie nulla, quindi niente schermata di conferma. */
    void startAi();

    /** "all-start" subito; "all-stop" con la conferma di Spegni AI: motore AI, ricerca e immagini insieme, mai il PC. */
    void planAll(String action);

    /** Apre l'AI agli altri per un'ora, con le sole parti scelte: telefono sbloccato e comando firmato. `settled` comunque finisca. */
    void openPublic(String[] parts, Runnable settled);

    /** Come sopra, scegliendo anche per quanto. */
    void choosePublic();

    /** Torna solo tua, subito; `settled` comunque finisca. */
    void closePublic(Runnable settled);

    /** Lascia usare agli altri una parte («search» o «images») quando è aperta, o la tiene solo per te. */
    void share(String part, boolean on, Runnable settled);

    /** Ferma lo spegnimento del PC in attesa dell'AI (o nel conto alla rovescia): sblocco del telefono, poi comando firmato. */
    void abortPcPower();
}
