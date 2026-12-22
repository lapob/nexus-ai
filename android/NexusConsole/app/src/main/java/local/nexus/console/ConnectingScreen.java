package local.nexus.console;

import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.graphics.Color;
import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;

/**
 * Collegamento: primo stato della scena d'ingresso ({@link GateStage}). Nucleo che respira, nome dell'app e
 * tappe reali del collegamento (rete privata, abbinamento, lettura del PC) con una barra a segmenti. Se la
 * risposta tarda compare un avviso calmo, mai un errore finto: il varco offline, che prende la stessa
 * scena sul posto, resta l'unico a dichiarare il PC irraggiungibile.
 */
final class ConnectingScreen {
    static final String OWNER = "connecting";
    static final int STAGE_LINK = 0, STAGE_PAIR = 1, STAGE_READ = 2;
    private static final String[] STAGES = {
        "Collegamento privato al PC",
        "Abbinamento sicuro di questo telefono",
        "Lettura dello stato del PC",
    };
    private static final long SLOW_AFTER_MS = 8_000L;

    private final GateStage stage;
    private final NexusUi ui;
    private final Motion motion;
    private final Handler main;
    private final View[] segments = new View[STAGES.length];
    private ObjectAnimator pulse;
    private int current = -1;
    private final Runnable showSlowHint = this::slowHint;

    private void slowHint() {
        if (onScreen()) stage.setFootnote("Ci vuole più del solito: rete o PC lenti. Continuo a provare.");
    }

    ConnectingScreen(ConsoleShell shell, NexusUi ui, Handler main) {
        this.stage = shell.stage();
        this.ui = ui;
        this.motion = ui.motion();
        this.main = main;
    }

    /**
     * Mostra il collegamento. Dal varco o da «Scollegato» è un cambio sul posto; all'avvio la scena entra
     * senza velo di particelle, perché l'icona di avvio di Android si sta già dissolvendo.
     */
    void show(boolean materialize) {
        // Già a schermo: le tappe proseguono, nessun nuovo disegno.
        if (onScreen()) return;
        GateStage.Spec spec = new GateStage.Spec();
        spec.emblem = GateStage.EMBLEM_CORE;
        spec.emblemDescription = "Connessione privata in corso";
        spec.title = "NexusNXS Control";
        spec.detail = STAGES[STAGE_LINK];
        spec.accessory = track();
        spec.accessoryKey = "stages";
        current = -1;
        stage.present(OWNER, spec, materialize);
        applyStage(STAGE_LINK, false);
        main.removeCallbacks(showSlowHint);
        main.postDelayed(showSlowHint, SLOW_AFTER_MS);
    }

    /** Avanza alla tappa indicata (mai indietro) se il collegamento è ancora a schermo. */
    void advance(int next) {
        if (!onScreen() || next <= current) return;
        applyStage(next, true);
    }

    /** Ferma l'avviso di lentezza quando un altro stato prende la scena. */
    void dispose() {
        main.removeCallbacks(showSlowHint);
        if (pulse != null) pulse.cancel();
    }

    private boolean onScreen() { return stage.ownedBy(OWNER); }

    private LinearLayout track() {
        LinearLayout track = new LinearLayout(ui.context());
        track.setOrientation(LinearLayout.HORIZONTAL);
        track.setGravity(Gravity.CENTER);
        track.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        for (int index = 0; index < segments.length; index++) {
            View segment = new View(ui.context());
            segment.setBackground(ui.rounded(NexusUi.ACCENT, 99, Color.TRANSPARENT));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ui.dp(28), ui.dp(3));
            params.setMargins(ui.dp(3), 0, ui.dp(3), 0);
            track.addView(segment, params);
            segments[index] = segment;
        }
        String last = ControlWidget.lastKnown(ui.context());
        if (last.isEmpty()) return track;
        // Anteprima: l'ultimo stato visto, con la sua età, finché non arrivano i dati veri.
        LinearLayout column = new LinearLayout(ui.context());
        column.setOrientation(LinearLayout.VERTICAL);
        column.addView(track, new LinearLayout.LayoutParams(-1, -2));
        android.widget.TextView preview = ui.text(last, 12, NexusUi.MUTED);
        preview.setGravity(Gravity.CENTER);
        preview.setLineSpacing(ui.dp(3), 1f);
        preview.setPadding(ui.dp(18), ui.dp(26), ui.dp(18), 0);
        column.addView(preview, new LinearLayout.LayoutParams(-1, -2));
        return column;
    }

    private void applyStage(int next, boolean animate) {
        current = Math.min(next, STAGES.length - 1);
        if (pulse != null) pulse.cancel();
        for (int index = 0; index < segments.length; index++) {
            float target = index < current ? .85f : index == current ? 1f : .16f;
            View segment = segments[index];
            segment.animate().cancel();
            if (animate && motion.enabled()) {
                segment.animate().alpha(target).scaleX(index == current ? 1f : .92f)
                    .setDuration(motion.duration(NexusMotion.SECTION_SWAP)).setInterpolator(motion.emphasized()).start();
            } else {
                segment.setAlpha(target);
                segment.setScaleX(index == current ? 1f : .92f);
            }
        }
        // Il segmento attivo pulsa piano finché la tappa non si chiude.
        if (motion.enabled()) {
            View active = segments[current];
            pulse = ObjectAnimator.ofFloat(active, View.ALPHA, 1f, .45f);
            pulse.setStartDelay(motion.duration(NexusMotion.SECTION_SWAP));
            pulse.setDuration(NexusMotion.THINKING_PULSE);
            pulse.setRepeatCount(ValueAnimator.INFINITE);
            pulse.setRepeatMode(ValueAnimator.REVERSE);
            pulse.setInterpolator(motion.standard());
            pulse.addUpdateListener(animation -> { if (!active.isAttachedToWindow() || !motion.enabled()) { animation.cancel(); active.setAlpha(1f); } });
            pulse.start();
        }
        if (animate) stage.updateDetail(STAGES[current]);
    }
}
