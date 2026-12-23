package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.view.View;
import android.view.animation.PathInterpolator;

import java.util.List;

/**
 * Uscita abbinata all'azione, uguale in tutta l'app: ciò che si toglie scivola via una riga dopo l'altra, poi il dato
 * sparisce davvero e il posto si chiude. La stessa grammatica della web app ({@code leave.ts}).
 */
public final class Sweep {
    private static final int STEP_MS = 38, OUT_MS = 210, WAVE = 7;

    private Sweep() {}

    /** {@code then} parte sempre, anche se le righe vengono tolte dallo schermo a metà. */
    public static void out(NexusUi ui, List<View> rows, Runnable then) {
        Motion motion = ui.motion();
        if (rows.isEmpty() || !motion.enabled() || !rows.get(0).isShown()) { then.run(); return; }
        PathInterpolator leaving = new PathInterpolator(.4f, 0f, 1f, 1f);
        long last = 0L;
        for (int index = 0; index < rows.size(); index++) {
            View row = rows.get(index);
            long delay = motion.duration(STEP_MS) * Math.min(index, WAVE) * (index == 0 ? 0 : 1);
            last = Math.max(last, delay + motion.duration(OUT_MS));
            row.animate().cancel();
            row.animate().setStartDelay(delay).alpha(0f).translationX(ui.dp(64)).setDuration(motion.duration(OUT_MS)).setInterpolator(leaving).start();
        }
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(then, last);
    }

    /** Il risultato si posa al posto di ciò che è uscito. */
    public static void settle(NexusUi ui, View view) {
        Motion motion = ui.motion();
        if (!motion.enabled()) return;
        view.setAlpha(0f);
        view.setTranslationY(ui.dp(10));
        view.animate().setStartDelay(motion.duration(NexusMotion.FADE_DELAY)).alpha(1f).translationY(0f)
            .setDuration(motion.duration(NexusMotion.SPRING)).setInterpolator(motion.spring()).start();
    }
}