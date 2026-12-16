package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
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
import android.widget.TextView;

/**
 * Schermata di collegamento: nucleo che respira, nome dell'app e tappe reali
 * del collegamento (rete privata, abbinamento, lettura del PC) con una barra a
 * segmenti. Se la risposta tarda compare un avviso calmo, mai un errore finto:
 * il varco offline resta l'unico a dichiarare il PC irraggiungibile.
 */
final class ConnectingScreen {
    static final int STAGE_LINK = 0, STAGE_PAIR = 1, STAGE_READ = 2;
    private static final String[] STAGES = {
        "Collegamento privato al PC",
        "Abbinamento sicuro di questo telefono",
        "Lettura dello stato del PC",
    };
    private static final long SLOW_AFTER_MS = 8_000L;

    private final ConsoleShell shell;
    private final NexusUi ui;
    private final Motion motion;
    private final Handler main;
    private final View[] segments = new View[STAGES.length];
    private TextView stageLabel;
    private TextView slowHint;
    private ObjectAnimator pulse;
    private int stage = -1;
    private int generation = -1;
    private final Runnable showSlowHint = () -> {
        if (!onScreen() || slowHint == null) return;
        slowHint.setVisibility(View.VISIBLE);
        reveal(slowHint);
    };

    ConnectingScreen(ConsoleShell shell, NexusUi ui, Handler main) {
        this.shell = shell;
        this.ui = ui;
        this.motion = ui.motion();
        this.main = main;
    }

    /** Costruisce la superficie dentro {@link ConsoleShell#swapContent}. */
    void build() {
        LinearLayout content = shell.content;
        content.setGravity(Gravity.CENTER);
        ControlCoreView core = new ControlCoreView(ui.context(), motion, false);
        // Connessione in corso: stessa energia dello stato "thinking" del core web.
        core.setEnergy(ControlCoreView.ENERGY_THINKING);
        core.setContentDescription("Connessione privata in corso");
        content.addView(core, new LinearLayout.LayoutParams(-1, ui.dp(220)));

        TextView name = ui.bold(ui.text("NexusNXS Control", 22, NexusUi.TEXT));
        name.setGravity(Gravity.CENTER);
        name.setLetterSpacing(.01f);
        name.setPadding(0, ui.dp(6), 0, ui.dp(8));
        content.addView(name, new LinearLayout.LayoutParams(-1, -2));

        stageLabel = ui.text(STAGES[STAGE_LINK], 14, NexusUi.MUTED);
        stageLabel.setGravity(Gravity.CENTER);
        stageLabel.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        stageLabel.setPadding(ui.dp(24), 0, ui.dp(24), ui.dp(16));
        content.addView(stageLabel, new LinearLayout.LayoutParams(-1, -2));

        LinearLayout track = new LinearLayout(ui.context());
        track.setOrientation(LinearLayout.HORIZONTAL);
        track.setGravity(Gravity.CENTER);
        track.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        for (int index = 0; index < segments.length; index++) {
            View segment = new View(ui.context());
            segment.setBackground(ui.rounded(NexusUi.ACCENT, 99, Color.TRANSPARENT));
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ui.dp(28), ui.dp(3));
            params.setMargins(ui.dp(3), 0, ui.dp(3), 0);
            track.addView(segment, params);
            segments[index] = segment;
        }
        content.addView(track, new LinearLayout.LayoutParams(-1, -2));

        slowHint = ui.text("Ci vuole più del solito: rete o PC lenti. Continuo a provare.", 13, NexusUi.MUTED);
        slowHint.setGravity(Gravity.CENTER);
        slowHint.setPadding(ui.dp(28), ui.dp(22), ui.dp(28), 0);
        slowHint.setVisibility(View.GONE);
        content.addView(slowHint, new LinearLayout.LayoutParams(-1, -2));

        // build() gira dentro swapContent, che ha già incrementato la generazione.
        generation = shell.contentGeneration();
        stage = -1;
        applyStage(STAGE_LINK, false);
        main.removeCallbacks(showSlowHint);
        main.postDelayed(showSlowHint, SLOW_AFTER_MS);
    }

    /** Avanza alla tappa indicata (mai indietro) se la schermata è ancora visibile. */
    void advance(int next) {
        if (!onScreen() || next <= stage) return;
        applyStage(next, true);
    }

    /** Ferma l'avviso di lentezza quando un'altra superficie prende il posto. */
    void dispose() {
        main.removeCallbacks(showSlowHint);
        if (pulse != null) pulse.cancel();
    }

    private boolean onScreen() {
        return stageLabel != null && generation == shell.contentGeneration();
    }

    private void applyStage(int next, boolean animate) {
        stage = Math.min(next, STAGES.length - 1);
        if (pulse != null) pulse.cancel();
        for (int index = 0; index < segments.length; index++) {
            float target = index < stage ? .85f : index == stage ? 1f : .16f;
            View segment = segments[index];
            segment.animate().cancel();
            if (animate && motion.enabled()) {
                segment.animate().alpha(target).scaleX(index == stage ? 1f : .92f)
                    .setDuration(motion.duration(NexusMotion.SECTION_SWAP)).setInterpolator(motion.emphasized()).start();
            } else {
                segment.setAlpha(target);
                segment.setScaleX(index == stage ? 1f : .92f);
            }
        }
        // Il segmento attivo pulsa piano finché la tappa non si chiude.
        if (motion.enabled()) {
            View active = segments[stage];
            pulse = ObjectAnimator.ofFloat(active, View.ALPHA, 1f, .45f);
            pulse.setStartDelay(motion.duration(NexusMotion.SECTION_SWAP));
            pulse.setDuration(NexusMotion.THINKING_PULSE);
            pulse.setRepeatCount(ValueAnimator.INFINITE);
            pulse.setRepeatMode(ValueAnimator.REVERSE);
            pulse.setInterpolator(motion.standard());
            pulse.addUpdateListener(animation -> { if (!active.isAttachedToWindow() || !motion.enabled()) { animation.cancel(); active.setAlpha(1f); } });
            pulse.start();
        }
        String label = STAGES[stage];
        if (!animate || !motion.enabled()) { stageLabel.setText(label); return; }
        stageLabel.animate().cancel();
        stageLabel.animate().alpha(0f).translationY(-ui.dp(4)).setDuration(motion.duration(NexusMotion.EXIT))
            .setInterpolator(motion.standard())
            .withEndAction(() -> {
                stageLabel.setText(label);
                stageLabel.setTranslationY(ui.dp(4));
                stageLabel.animate().alpha(1f).translationY(0f).setDuration(motion.duration(NexusMotion.ENTER))
                    .setInterpolator(motion.emphasized()).start();
            }).start();
    }

    private void reveal(View view) {
        if (!motion.enabled()) return;
        view.setAlpha(0f);
        view.setTranslationY(ui.dp(6));
        view.animate().alpha(1f).translationY(0f).setDuration(motion.duration(NexusMotion.WAVE_ENTER))
            .setInterpolator(motion.emphasized()).start();
    }
}
