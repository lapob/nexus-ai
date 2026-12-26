package local.nexus.console;

/**
 * Collegamento: primo stato della scena d'ingresso ({@link GateStage}). C'è solo il nucleo e la sua orbita si chiude un
 * tratto alla volta con le tappe reali (rete privata, abbinamento, lettura del PC): nessuna parola, perché non c'è nulla da
 * fare. Solo il varco offline dichiara il PC irraggiungibile.
 */
final class ConnectingScreen {
    static final String OWNER = "connecting";
    static final int STAGE_LINK = 0, STAGE_PAIR = 1, STAGE_READ = 2;
    private static final int STAGES = 3;

    private final GateStage stage;
    private int current = -1;

    ConnectingScreen(ConsoleShell shell) { stage = shell.stage(); }

    /** Mostra il collegamento. Dal varco o da «Scollegato» è un cambio sul posto. */
    void show(boolean entrance) {
        // Già a schermo: le tappe proseguono, nessun nuovo disegno.
        if (onScreen()) return;
        GateStage.Spec spec = new GateStage.Spec();
        spec.emblemDescription = "Collegamento al PC in corso";
        spec.steps = STAGES;
        current = STAGE_LINK;
        stage.present(OWNER, spec, entrance);
    }

    /** Primo collegamento: il numero al centro del nucleo è lo stesso che compare a chi deve dire sì. */
    void approval(String code) {
        GateStage.Spec spec = new GateStage.Spec();
        spec.mood = GateStage.Mood.READY;
        spec.emblemDescription = "Numero di conferma " + code;
        spec.counter = code;
        spec.title = "Approva questo dispositivo";
        spec.detail = "Sul PC, o in un Control già collegato, consenti se vedi lo stesso numero.";
        stage.present(OWNER, spec, false);
    }

    /** Avanza alla tappa indicata (mai indietro) se il collegamento è ancora a schermo. */
    void advance(int next) {
        if (!onScreen() || next <= current) return;
        current = Math.min(next, STAGES - 1);
        stage.setSteps(current, STAGES);
    }

    /** PC appena acceso: l'orbita prosegue con ciò che risponde. */
    void warming(FreshStart fresh) {
        if (onScreen()) stage.setSteps(fresh.done(), FreshStart.STEPS);
    }

    private boolean onScreen() { return stage.ownedBy(OWNER); }
}
