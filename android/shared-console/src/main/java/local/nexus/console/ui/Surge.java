package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.graphics.Color;
import android.widget.TextView;

import local.nexus.console.R;

/** Un valore che sale in fretta si fa notare da sé: due battiti morbidi di luce, poi torna fermo. */
public final class Surge {
    /** Di quanti punti supera il suo solito, da quale valore in su, e quanto riposa tra un avviso e l'altro. */
    private static final int JUMP = 15, FLOOR = 30;
    private static final long REST_MS = 9_000L;
    private final float[] usual;
    private final long[] beatAt;

    public Surge(int count) {
        usual = new float[count];
        java.util.Arrays.fill(usual, -1f);
        beatAt = new long[count];
        java.util.Arrays.fill(beatAt, -REST_MS);
    }

    /** Vero nel momento in cui il valore scappa verso l'alto. Il solito insegue in fretta chi sale e piano chi scende: un carico che va e viene non batte di continuo. */
    public boolean rises(int index, int percent, long now) {
        float before = usual[index];
        usual[index] = before < 0f ? percent : before + (percent - before) * (percent > before ? .5f : .12f);
        if (before < 0f || percent < FLOOR || percent - before < JUMP || now - beatAt[index] < REST_MS) return false;
        beatAt[index] = now;
        return true;
    }

    /** Un battito solo, senza luce: chi è sotto sforzo lo ripete a ogni lettura. */
    public static void throb(Motion motion, android.view.View sign) {
        if (!motion.enabled() || motion.resting() || !sign.isShown()) return;
        Motion.free(sign);
        sign.animate().cancel();
        sign.animate().scaleX(1.1f).scaleY(1.1f).setDuration(motion.duration(NexusMotion.RELEASE)).setInterpolator(motion.standard())
            .withEndAction(() -> sign.animate().scaleX(1f).scaleY(1f).setDuration(motion.duration(NexusMotion.SPRING)).setInterpolator(motion.standard()).start()).start();
    }

    public static void beat(Motion motion, TextView value) {
        if (!motion.enabled() || motion.resting() || !value.isShown() || value.getTag(R.id.nexus_surge) != null) return;
        Motion.free(value);
        // Cresce da dove sta il numero, non dal centro della riga: altrimenti scivolerebbe di lato.
        android.text.Layout words = value.getLayout();
        if (words != null && words.getLineCount() > 0) {
            value.setPivotX(value.getTotalPaddingLeft() + (words.getLineLeft(0) + words.getLineRight(0)) / 2f);
            value.setPivotY(value.getTotalPaddingTop() + words.getHeight() / 2f);
        }
        float density = value.getResources().getDisplayMetrics().density;
        ValueAnimator beat = ValueAnimator.ofFloat(0f, 2f);
        beat.setDuration(motion.duration(NexusMotion.BEATS));
        beat.setInterpolator(new android.view.animation.LinearInterpolator());
        value.setTag(R.id.nexus_surge, beat);
        beat.addUpdateListener(animation -> {
            float at = (float) animation.getAnimatedValue(), wave = (float) Math.sin(Math.PI * (at % 1f)), light = wave * wave * (at < 1f ? 1f : .6f);
            value.setScaleX(1f + .09f * light);
            value.setScaleY(1f + .09f * light);
            value.setShadowLayer(Math.max(.01f, 11f * density * light), 0f, 0f, Color.argb(Math.round(230 * light), Color.red(NexusUi.ACCENT), Color.green(NexusUi.ACCENT), Color.blue(NexusUi.ACCENT)));
        });
        beat.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(android.animation.Animator animation) {
                value.setTag(R.id.nexus_surge, null);
                value.setScaleX(1f);
                value.setScaleY(1f);
                value.setShadowLayer(0f, 0f, 0f, Color.TRANSPARENT);
            }
        });
        beat.start();
    }
}