package local.nexus.console;

/**
 * Avvio: primo stato della scena d'ingresso ({@link GateStage}). Il nucleo si forma e la sua orbita si chiude un tratto
 * alla volta con le tappe reali ({@link Opening}): nessuna parola, perché non c'è nulla da fare. Solo il varco offline
 * dichiara il PC irraggiungibile.
 */
final class ConnectingScreen {
    static final String OWNER = "connecting";
    private final GateStage stage;
    private int current = -1;
    private boolean approving;

    ConnectingScreen(ConsoleShell shell) { stage = shell.stage(); }

    /** Mostra l'avvio con le tappe già fatte. Dal varco o da «Scollegato» è un cambio sul posto. */
    void show(int done, boolean entrance) {
        // Già a schermo: le tappe proseguono, nessun nuovo disegno.
        if (onScreen() && !approving) return;
        approving = false;
        GateStage.Spec spec = new GateStage.Spec();
        spec.emblemDescription = "Collegamento al PC in corso";
        spec.steps = Opening.STEPS;
        spec.done = current = done;
        spec.awakens = true;
        stage.present(OWNER, spec, entrance);
    }

    /** Primo collegamento: il numero al centro del nucleo è lo stesso che compare a chi deve dire sì. */
    void approval(String code) {
        approving = true;
        GateStage.Spec spec = new GateStage.Spec();
        spec.mood = GateStage.Mood.READY;
        spec.emblemDescription = "Numero di conferma " + code;
        spec.counter = code;
        spec.pc = local.nexus.console.ui.ControlCoreView.PC_SOUGHT;
        spec.title = "Approva questo dispositivo";
        spec.detail = "Sul PC, o in un Control già collegato, consenti se vedi lo stesso numero.";
        stage.present(OWNER, spec, false);
    }

    /** Segna la tappa indicata (mai indietro) se l'avvio è ancora a schermo; dopo il sì del proprietario l'orbita prende il posto del numero. */
    void advance(int done) {
        if (!onScreen()) return;
        if (approving) { show(done, false); return; }
        if (done <= current) return;
        current = done;
        stage.setSteps(current, Opening.STEPS);
    }

    private boolean onScreen() { return stage.ownedBy(OWNER); }
}
