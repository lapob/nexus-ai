package local.nexus.console;

import android.app.Activity;
import android.content.Context;
import android.hardware.display.DisplayManager;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.FrameMetrics;
import android.view.Window;

/**
 * Misura quanto lavoro costa ogni fotogramma e adatta il budget, senza acquisire contenuti o input. Conta il lavoro, non
 * la distanza tra un fotogramma e l'altro: lo schermo che rallenta da solo per risparmiare non è un telefono in affanno,
 * e i fotogrammi si misurano solo quando ci sono, senza tenere sveglio lo schermo. Due gradini: prima si
 * tolgono gli effetti in più, poi, se non basta, anche il vetro sfocato. Oltre non si scende: resta tutto leggibile.
 */
final class FrameBudgetMonitor implements Window.OnFrameMetricsAvailableListener {
    interface Listener { void onBudgetChanged(boolean constrained, float slowRatio); }

    private final Context context;
    private final Window window;
    private final Listener listener;
    private boolean running, watching;
    private boolean constrained;
    private boolean minimal;
    private boolean hasSmoothedSample;
    private int healthyWindows;
    private long windowFrames;
    private long windowSlowFrames;
    private long slowFrameThresholdNanos = 32_000_000L;
    private float smoothedSlowRatio;
    /** Se tutto scorre bene si misura a campione. */
    private static final long REST_MS = 4_000L;
    private final Handler rest = new Handler(Looper.getMainLooper());
    private final Runnable resume = () -> watch(running);

    FrameBudgetMonitor(Activity activity, Listener listener) {
        context = activity.getApplicationContext();
        window = activity.getWindow();
        this.listener = listener;
    }

    boolean isConstrained() { return constrained; }

    /** Gli effetti ridotti non sono bastati: via anche la sfocatura, che è la parte più pesante per la GPU. */
    boolean isMinimal() { return minimal; }

    void start() {
        if (running) return;
        running = true;
        updateFrameBudget();
        watch(true);
    }

    void stop() {
        running = false;
        rest.removeCallbacks(resume);
        watch(false);
        if (windowFrames >= WINDOW / 3) completeWindow();
    }

    private void watch(boolean wanted) {
        if (wanted == watching) return;
        watching = wanted;
        if (wanted) window.addOnFrameMetricsAvailableListener(this, rest); else window.removeOnFrameMetricsAvailableListener(this);
    }

    void refreshBudget() { updateFrameBudget(); }

    private static final int WINDOW = 90;

    @Override public void onFrameMetricsAvailable(Window from, FrameMetrics metrics, int dropped) {
        // Il primo disegno di una finestra costa sempre di più: non dice nulla di come scorre il resto.
        if (!running || !watching || metrics.getMetric(FrameMetrics.FIRST_DRAW_FRAME) == 1L) return;
        windowFrames++;
        if (metrics.getMetric(FrameMetrics.TOTAL_DURATION) > slowFrameThresholdNanos) windowSlowFrames++;
        if (windowFrames < WINDOW) return;
        completeWindow();
        if (!constrained && smoothedSlowRatio < .05f) { watch(false); rest.postDelayed(resume, REST_MS); }
    }

    private void updateFrameBudget() {
        DisplayManager manager = context.getSystemService(DisplayManager.class);
        Display display = manager == null ? null : manager.getDisplay(Display.DEFAULT_DISPLAY);
        float refreshRate = display == null ? 60f : Math.max(30f, display.getRefreshRate());
        slowFrameThresholdNanos = Math.max(24_000_000L, (long) ((1_000_000_000d / refreshRate) * 2d));
    }

    private void completeWindow() {
        float measured = windowFrames == 0 ? 0f : (float) windowSlowFrames / (float) windowFrames;
        smoothedSlowRatio = hasSmoothedSample ? smoothedSlowRatio * .65f + measured * .35f : measured;
        hasSmoothedSample = true;
        boolean previous = constrained, wasMinimal = minimal;
        if (constrained && measured >= .12f) minimal = true;
        if (!constrained && smoothedSlowRatio >= .12f) {
            constrained = true;
            healthyWindows = 0;
        } else if (constrained) {
            healthyWindows = smoothedSlowRatio <= .05f ? healthyWindows + 1 : 0;
            if (healthyWindows >= 3) {
                // Si risale di un gradino alla volta.
                if (minimal) minimal = false; else constrained = false;
                healthyWindows = 0;
            }
        }
        context.getSharedPreferences("nexus_console", Context.MODE_PRIVATE).edit()
            .putFloat("frameHealth.recentSlowRatio", smoothedSlowRatio)
            .putBoolean("frameHealth.constrained", constrained)
            .apply();
        windowFrames = 0;
        windowSlowFrames = 0;
        if ((previous != constrained || wasMinimal != minimal) && listener != null) listener.onBudgetChanged(constrained, smoothedSlowRatio);
    }
}
