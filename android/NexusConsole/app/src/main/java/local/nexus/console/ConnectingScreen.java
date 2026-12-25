package local.nexus.console;

import local.nexus.console.ui.LinkPathView;
import local.nexus.console.ui.NexusUi;

import android.os.Handler;

/**
 * Collegamento: primo stato della scena d'ingresso ({@link GateStage}). Il nucleo che respira e il percorso
 * telefono, PC, server che si accende con le tappe reali (rete privata, abbinamento, lettura del PC). Se la risposta
 * tarda compare un avviso calmo, mai un errore finto: solo il varco offline dichiara il PC irraggiungibile.
 */
final class ConnectingScreen {
    static final String OWNER = "connecting";
    static final int STAGE_LINK = 0, STAGE_PAIR = 1, STAGE_READ = 2;
    private static final String[] STAGES = { "Collegamento privato al PC", "Abbinamento sicuro di questo telefono", "Lettura dello stato del PC" };
    private static final long SLOW_AFTER_MS = 8_000L, QUIET_MS = 700L;

    private final GateStage stage;
    private final NexusUi ui;
    private final Handler main;
    private int current = -1;
    private final Runnable showSlowHint = this::slowHint;

    private void slowHint() {
        if (onScreen()) stage.setFootnote("Ci vuole più del solito: rete o PC lenti. Continuo a provare.");
    }

    ConnectingScreen(ConsoleShell shell, NexusUi ui, Handler main) {
        this.stage = shell.stage();
        this.ui = ui;
        this.main = main;
    }

    /** Mostra il collegamento. Dal varco o da «Scollegato» è un cambio sul posto. */
    void show(boolean entrance) {
        // Già a schermo: le tappe proseguono, nessun nuovo disegno.
        if (onScreen()) return;
        GateStage.Spec spec = new GateStage.Spec();
        spec.emblemDescription = "Connessione privata in corso";
        spec.title = "NexusNXS Control";
        spec.detail = STAGES[STAGE_LINK];
        spec.pc = LinkPathView.TRYING;
        spec.server = LinkPathView.WAITING;
        // Anteprima: l'ultimo stato visto, con la sua età, finché non arrivano i dati veri.
        spec.note = ControlWidget.lastKnown(ui.context());
        // Con il PC che risponde subito si passa dal nucleo alla dashboard, senza una schermata che lampeggia in mezzo.
        if (!entrance) spec.quietMs = QUIET_MS;
        current = STAGE_LINK;
        stage.present(OWNER, spec, entrance);
        main.removeCallbacks(showSlowHint);
        main.postDelayed(showSlowHint, SLOW_AFTER_MS);
    }

    /** Primo collegamento: il numero al centro del nucleo è lo stesso che compare a chi deve dire sì. */
    void approval(String code) {
        main.removeCallbacks(showSlowHint);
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
        current = Math.min(next, STAGES.length - 1);
        stage.updateStep(STAGES[current], LinkPathView.OK, LinkPathView.TRYING);
    }

    /** Ferma l'avviso di lentezza quando un altro stato prende la scena. */
    void dispose() { main.removeCallbacks(showSlowHint); }

    private boolean onScreen() { return stage.ownedBy(OWNER); }
}
