package local.nexus.console.ui;

import local.nexus.motion.NexusSpring;

import android.animation.ValueAnimator;
import android.os.Build;
import android.os.SystemClock;
import android.view.animation.AnimationUtils;

/**
 * Un numero che si muove come una cosa vera. Se la meta cambia a metà strada curva verso quella nuova; se lo lascia andare
 * il dito prosegue alla sua velocità. Si spegne appena è arrivato: fermo non chiede fotogrammi.
 */
public final class Glide {
    public interface Step { void to(float value); }

    /** Un fotogramma in ritardo allunga il passaggio di un soffio invece di farlo saltare avanti. */
    private static final long LONGEST_FRAME_MS = 34L;
    /** Dito fermo da più di così prima di alzarsi: non c'è velocità da portarsi dietro. */
    private static final long HELD_MS = 70L;

    private final Motion motion;
    private final boolean calm;
    private final float fine;
    private final Step step;
    private final NexusSpring spring = new NexusSpring();
    private ValueAnimator clock;
    private Runnable arrived;
    private float value, goal, elapsed, length, thrown, heldValue;
    private long last, heldAt;

    /** {@code calm}: non supera mai la meta; {@code fine}: differenza che a schermo non si vede più. */
    public Glide(Motion motion, boolean calm, float fine, Step step) {
        this.motion = motion;
        this.calm = calm;
        this.fine = fine;
        this.step = step;
    }

    public boolean running() { return clock != null; }
    public float value() { return value; }
    public float goal() { return goal; }

    public void stop() {
        ValueAnimator old = clock;
        clock = null;
        arrived = null;
        if (old != null) old.cancel();
    }

    /** È qui, fermo. Non avvisa nessuno. */
    public void place(float at) {
        stop();
        value = goal = at;
        thrown = 0f;
        heldAt = 0L;
    }

    /** È sotto il dito: ne impara la velocità per quando lo lascerà. */
    public void follow(float at) {
        stop();
        long now = SystemClock.uptimeMillis(), passed = now - heldAt;
        value = goal = at;
        if (heldAt == 0L || passed > HELD_MS) thrown = 0f;
        else if (passed < 4L || at == heldValue && passed < 24L) return;
        else {
            float speed = (at - heldValue) / passed;
            thrown = thrown == 0f ? speed : thrown * .35f + speed * .65f;
        }
        heldValue = at;
        heldAt = now;
    }

    public void to(float target, int baseMs) { to(target, baseMs, null); }

    public void to(float target, int baseMs, Runnable then) {
        if (clock != null && target == goal) { arrived = then; return; }
        float pace = clock != null ? spring.speedAt(elapsed / length) / length : SystemClock.uptimeMillis() - heldAt <= HELD_MS ? thrown : 0f;
        heldAt = 0L;
        thrown = 0f;
        goal = target;
        arrived = then;
        if (!motion.enabled() || Math.abs(value - target) < fine) { settle(); return; }
        length = motion.duration(baseMs) * slowed();
        elapsed = 0f;
        spring.aim(value, pace * length, target, calm);
        if (clock != null) return;
        last = AnimationUtils.currentAnimationTimeMillis();
        ValueAnimator run = clock = ValueAnimator.ofFloat(0f, 1f);
        run.setDuration(1_000L);
        run.setRepeatCount(ValueAnimator.INFINITE);
        run.start();
        // Aggiunto dopo la partenza: il primo passo è del fotogramma che viene, mai dentro la misura in corso.
        run.addUpdateListener(animation -> { if (clock == run) tick(); });
    }

    /** Rispetta la velocità delle animazioni scelta nel telefono. */
    private static float slowed() { return Build.VERSION.SDK_INT >= 33 ? Math.max(.1f, ValueAnimator.getDurationScale()) : 1f; }

    private void tick() {
        long now = AnimationUtils.currentAnimationTimeMillis();
        elapsed += Math.max(0L, Math.min(LONGEST_FRAME_MS, now - last));
        last = now;
        float time = elapsed / length;
        value = spring.at(time);
        if (!motion.enabled() || time >= 1f || Math.abs(goal - value) < fine && Math.abs(spring.speedAt(time)) < fine * 20f) { settle(); return; }
        step.to(value);
    }

    private void settle() {
        Runnable then = arrived;
        stop();
        value = goal;
        step.to(value);
        if (then != null) then.run();
    }
}