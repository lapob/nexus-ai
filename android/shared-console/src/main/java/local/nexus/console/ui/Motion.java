package local.nexus.console.ui;

import local.nexus.console.R;
import local.nexus.motion.NexusCoreBreath;
import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.ActivityManager;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.LinearInterpolator;
import android.view.animation.PathInterpolator;

import java.util.function.BooleanSupplier;

/**
 * Profilo di movimento condiviso da tutte le schermate di Control.
 *
 * Durate e curve vengono dai token di {@link NexusMotion}; qui si decide
 * soltanto se animare (movimento ridotto di sistema, app in background) e
 * quanto alleggerire il lavoro grafico (RAM ridotta, risparmio energetico,
 * frame lenti misurati da FrameBudgetMonitor).
 */
public final class Motion {
    /** Vero finché l'Activity è viva e in primo piano. */
    public interface Presence { boolean active(); }

    private static final float BREATH_FRAME_RATE = 30f;
    private static final long BREATH_FRAME_MS = 32L;

    private final Presence presence;
    private float scale = 1f;
    private boolean baselineLowBudget;
    private boolean frameConstrained;
    private boolean blurWorthIt = true;

    public Motion(Presence presence) {
        this.presence = presence;
    }

    // #region Riposo

    /** Da qui in poi nessuno tocca lo schermo: i movimenti continui rallentano fino a fermarsi. */
    private static final long REST_AFTER_MS = 12_000L;
    private final android.os.Handler idle = new android.os.Handler(android.os.Looper.getMainLooper());
    private final java.util.List<Runnable> asleep = new java.util.ArrayList<>();
    private java.util.function.Consumer<Boolean> restListener = value -> { };
    private boolean resting;
    private final Runnable rest = () -> { resting = true; restListener.accept(true); };

    /** Chi legge dati dal vivo può diradarli mentre nessuno guarda da vicino. */
    public void onRest(java.util.function.Consumer<Boolean> listener) { restListener = listener; }

    public boolean resting() { return resting; }

    /** A riposo le letture periodiche passano da una a un terzo. */
    public long pace(long periodMs) { return resting ? periodMs * 3L : periodMs; }

    /** Un tocco, la corona o il ritorno in primo piano: tutto riprende da dove si era fermato. */
    public void stir() {
        idle.removeCallbacks(rest);
        idle.postDelayed(rest, REST_AFTER_MS);
        if (!resting) return;
        resting = false;
        java.util.List<Runnable> waking = new java.util.ArrayList<>(asleep);
        asleep.clear();
        for (Runnable wake : waking) wake.run();
        restListener.accept(false);
    }

    /** Un movimento che si è fermato lascia qui come ripartire. */
    void sleep(Runnable wake) { asleep.add(wake); }

    // #endregion

    /** Legge RAM e risparmio energetico. */
    public void configure(Activity activity, boolean constrained) {
        ActivityManager activityManager = activity.getSystemService(ActivityManager.class);
        boolean lowRam = activityManager != null && activityManager.isLowRamDevice();
        PowerManager powerManager = activity.getSystemService(PowerManager.class);
        boolean powerSave = powerManager != null && powerManager.isPowerSaveMode();
        baselineLowBudget = lowRam || powerSave;
        // Memoria ridotta dichiarata dal sistema: la sfocatura non si prova nemmeno.
        blurWorthIt = !lowRam;
        frameConstrained = constrained;
        scale = NexusMotion.profileScale(lowRam, powerSave);
    }

    /** Aggiorna il budget dai frame reali; restituisce true se è cambiato. */
    public boolean setFrameConstrained(boolean constrained) {
        boolean before = lowBudget();
        frameConstrained = constrained;
        return before != lowBudget();
    }

    private boolean minimal;

    /** Telefono che non tiene il passo nemmeno con gli effetti ridotti: niente sfocature, solo velature. */
    public boolean minimal() { return minimal || !blurWorthIt; }

    public boolean setMinimal(boolean value) { boolean changed = minimal != value; minimal = value; return changed; }

    public boolean lowBudget() { return baselineLowBudget || frameConstrained; }

    public float scale() { return scale; }

    /** Movimento ridotto rispettato: animatori di sistema spenti = nessuna animazione. */
    public boolean enabled() {
        return presence.active() && ValueAnimator.areAnimatorsEnabled();
    }

    public long duration(int baseMs) {
        return NexusMotion.duration(baseMs, scale, enabled());
    }

    public PathInterpolator standard() {
        return new PathInterpolator(NexusMotion.STANDARD_X1, NexusMotion.STANDARD_Y1, NexusMotion.STANDARD_X2, NexusMotion.STANDARD_Y2);
    }

    public PathInterpolator emphasized() {
        return new PathInterpolator(NexusMotion.EMPHASIZED_X1, NexusMotion.EMPHASIZED_Y1, NexusMotion.EMPHASIZED_X2, NexusMotion.EMPHASIZED_Y2);
    }

    public android.animation.TimeInterpolator spring() { return NexusMotion::spring; }

    /**
     * Entrata a onda: ogni blocco sale, si posa (scala .965 -> 1) e si accende in
     * sequenza con un passo che accelera. Con animazioni ridotte tutto e subito
     * nello stato finale; una rete di sicurezza impedisce blocchi trasparenti.
     */
    public void waveChildren(ViewGroup parent, int leadMs, BooleanSupplier current) {
        int count = Math.min(parent.getChildCount(), NexusMotion.WAVE_LIMIT);
        boolean moving = enabled();
        boolean low = lowBudget();
        float density = parent.getResources().getDisplayMetrics().density;
        float travel = Math.round((low ? NexusMotion.CASCADE_TRAVEL_DP / 2 : NexusMotion.CASCADE_TRAVEL_DP) * density);
        float scale = low ? 1f - (1f - NexusMotion.WAVE_START_SCALE) / 2f : NexusMotion.WAVE_START_SCALE;
        long step = duration(NexusMotion.CASCADE_STEP) + (low ? 0 : 18);
        for (int index = 0; index < parent.getChildCount(); index++) {
            View child = parent.getChildAt(index);
            child.animate().cancel();
            if (!moving || index >= count) {
                settle(child);
                continue;
            }
            child.setAlpha(0f);
            child.setTranslationY(travel);
            child.setScaleX(scale);
            child.setScaleY(scale);
            child.animate()
                .alpha(1f)
                .translationY(0f)
                .scaleX(1f)
                .scaleY(1f)
                .setStartDelay(duration(leadMs) + NexusMotion.waveDelay(index, step))
                .setDuration(duration(NexusMotion.SPRING))
                .setInterpolator(spring())
                .withEndAction(() -> settle(child))
                .start();
        }
        if (!moving) return;
        // Rete di sicurezza: anche se un'animazione viene interrotta (vista
        // riutilizzata da un refresh), nessun blocco resta trasparente.
        View[] animated = new View[count];
        for (int index = 0; index < count; index++) animated[index] = parent.getChildAt(index);
        parent.postDelayed(() -> {
            for (View child : animated) {
                if (current.getAsBoolean() && child.getAlpha() >= 1f) continue;
                // Fermata davvero: altrimenti un'entrata in ritardo lo farebbe sparire e ricomparire.
                child.animate().cancel();
                settle(child);
            }
        }, 1_600L);
    }

    /**
     * Numero che scorre fino al nuovo valore come un contatore (es. "51%" -> "66%") invece di cambiare
     * di colpo. Riparte dal valore mostrato in quel momento; con movimento ridotto il testo cambia subito.
     */
    public void countTo(android.widget.TextView view, int value, String suffix) {
        Object previous = view.getTag(R.id.nexus_count_animator);
        if (previous instanceof ValueAnimator) ((ValueAnimator) previous).cancel();
        int from = leadingNumber(view.getText());
        if (!enabled() || resting || from == Integer.MIN_VALUE || from == value || !view.isShown()) {
            view.setText(value + suffix);
            return;
        }
        ValueAnimator counter = ValueAnimator.ofInt(from, value);
        counter.setDuration(duration(Math.min(720, 260 + Math.abs(value - from) * 12)));
        counter.setInterpolator(standard());
        counter.addUpdateListener(animation -> view.setText(animation.getAnimatedValue() + suffix));
        view.setTag(R.id.nexus_count_animator, counter);
        counter.start();
    }

    /** Parole nuove al posto delle vecchie: si spengono e si riaccendono sul posto. Se cambia solo un numero, cambia e basta. */
    public void reword(android.widget.TextView view, CharSequence value) {
        Object last = view.getTag(R.id.nexus_words);
        if (android.text.TextUtils.equals(last == null ? view.getText() : (CharSequence) last, value)) return;
        if (!enabled() || !view.isShown() || view.length() == 0) { say(view, value); return; }
        if (last == null && shape(view.getText()).equals(shape(value))) { view.setText(value); return; }
        view.setTag(R.id.nexus_words, value);
        if (view instanceof android.widget.Button) { swap(view); return; }
        // Sta già svanendo: riaccendendosi dirà l'ultima parola.
        if (last != null && view.getAlpha() < 1f) return;
        view.animate().alpha(0f).setStartDelay(0L).setDuration(duration(NexusMotion.PRESS)).setInterpolator(standard()).withEndAction(() -> {
            view.setText((CharSequence) view.getTag(R.id.nexus_words));
            view.setTag(R.id.nexus_words, null);
            if (view.getTag(R.id.nexus_words_color) != null) view.setTextColor((int) view.getTag(R.id.nexus_words_color));
            view.setTag(R.id.nexus_words_color, null);
            view.animate().alpha(1f).setDuration(duration(NexusMotion.RELEASE)).start();
        }).start();
    }

    /** In un pulsante si danno il cambio solo le parole: la superficie resta ferma, e la sua trasparenza dice se è attivo. */
    private void swap(android.widget.TextView button) {
        if (button.getTag(R.id.nexus_count_animator) instanceof ValueAnimator) return;
        android.content.res.ColorStateList ink = button.getTextColors();
        ValueAnimator turn = ValueAnimator.ofFloat(-1f, 1f);
        turn.setDuration(duration(NexusMotion.PRESS + NexusMotion.RELEASE));
        turn.setInterpolator(standard());
        button.setTag(R.id.nexus_count_animator, turn);
        turn.addUpdateListener(animation -> {
            float at = (float) animation.getAnimatedValue();
            if (at >= 0f) change(button);
            button.setTextColor(ink.withAlpha(Math.round(Math.abs(at) * android.graphics.Color.alpha(ink.getDefaultColor()))));
        });
        turn.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(android.animation.Animator animation) {
                button.setTag(R.id.nexus_count_animator, null);
                change(button);
                button.setTextColor(ink);
            }
        });
        turn.start();
    }

    private static void change(android.widget.TextView button) {
        Object words = button.getTag(R.id.nexus_words);
        if (words == null) return;
        button.setTag(R.id.nexus_words, null);
        button.setText((CharSequence) words);
    }

    /** Anche il colore cambia con le parole nuove, non su quelle vecchie. */
    public void reword(android.widget.TextView view, CharSequence value, int color) {
        reword(view, value);
        if (view.getTag(R.id.nexus_words) == null) view.setTextColor(color); else view.setTag(R.id.nexus_words_color, color);
    }

    /** Le stesse parole subito, senza passaggio: per una riga che cambia proprietario. */
    public void say(android.widget.TextView view, CharSequence value) {
        view.animate().cancel();
        view.setTag(R.id.nexus_words, null);
        if (view instanceof android.widget.Button) {
            if (view.getTag(R.id.nexus_count_animator) instanceof ValueAnimator) ((ValueAnimator) view.getTag(R.id.nexus_count_animator)).cancel();
            view.setText(value);
            return;
        }
        view.setTag(R.id.nexus_words_color, null);
        if (!android.text.TextUtils.equals(view.getText(), value)) view.setText(value);
        view.setAlpha(1f);
    }

    private static String shape(CharSequence words) { return words.toString().replaceAll("[\\d.,]+|MB|GB", ""); }

    private static int leadingNumber(CharSequence text) {
        int index = 0, value = 0;
        while (index < text.length() && Character.isDigit(text.charAt(index))) value = value * 10 + (text.charAt(index++) - '0');
        return index == 0 ? Integer.MIN_VALUE : value;
    }

    public static void settle(View child) {
        child.setAlpha(1f); child.setTranslationY(0f); child.setScaleX(1f); child.setScaleY(1f);
    }

    /** Chi pulsa supera di poco i suoi bordi: né la riga né la scheda, margini compresi, lo devono tagliare. */
    static void free(View view) {
        android.view.ViewParent around = view.getParent();
        for (int level = 0; level < 2 && around instanceof android.view.ViewGroup && !(around instanceof FoldView); level++, around = around.getParent()) {
            ((android.view.ViewGroup) around).setClipChildren(false);
            ((android.view.ViewGroup) around).setClipToPadding(false);
        }
    }

    /**
     * Respiro dell'indicatore di presenza allineato al nucleo web/desktop: stessa
     * inspirazione di {@link NexusCoreBreath}, calcolata dal tempo reale (identica a
     * 60/120 Hz). Si ferma da sola quando la vista esce o le animazioni si spengono.
     */
    public void breathe(View view) {
        view.animate().cancel();
        Object previous = view.getTag(R.id.nexus_breath_animator);
        if (previous instanceof ValueAnimator) ((ValueAnimator) previous).cancel();
        if (!enabled()) {
            view.setAlpha(1f); view.setScaleX(1f); view.setScaleY(1f);
            return;
        }
        free(view);
        // Tempo respirato: a riposo si ferma con il punto e poi prosegue, senza salti.
        long[] lastApplied = { SystemClock.uptimeMillis() };
        float[] lived = { 0f };
        // Un respiro di ~14 s su un punto di pochi dp non ha bisogno di 120 Hz:
        // a riposo la dashboard ridisegnava 120 frame al secondo solo per lui.
        // Su Android 15+ il sistema può anche abbassare la frequenza dello schermo.
        if (Build.VERSION.SDK_INT >= 35) view.setRequestedFrameRate(BREATH_FRAME_RATE);
        ValueAnimator clock = ValueAnimator.ofFloat(0f, 1f);
        clock.setDuration(NexusCoreBreath.CYCLE_MS);
        clock.setRepeatCount(ValueAnimator.INFINITE);
        clock.setInterpolator(new LinearInterpolator());
        clock.addUpdateListener(animation -> {
            if (!enabled() || !view.isAttachedToWindow()) {
                animation.cancel();
                view.setAlpha(1f); view.setScaleX(1f); view.setScaleY(1f);
                return;
            }
            long now = SystemClock.uptimeMillis();
            if (now - lastApplied[0] < BREATH_FRAME_MS) return;
            lived[0] += Math.min(100L, now - lastApplied[0]) / 1000f;
            lastApplied[0] = now;
            float seconds = lived[0];
            float inhale = NexusCoreBreath.inhale(seconds);
            float zoom = NexusCoreBreath.zoom(seconds);
            view.setAlpha(.46f + .54f * inhale);
            view.setScaleX(zoom * (.94f + .1f * inhale));
            view.setScaleY(zoom * (.94f + .1f * inhale));
            if (resting && !animation.isPaused()) { animation.pause(); sleep(animation::resume); }
        });
        view.setTag(R.id.nexus_breath_animator, clock);
        clock.start();
    }
}
