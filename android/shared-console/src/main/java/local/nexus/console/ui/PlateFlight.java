package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.view.ViewGroup;

/**
 * L'icona dell'app appena aperta attraversa la pagina, dalla tessera toccata al suo posto tra le aperte: si vede dove è
 * finita invece di vederla sparire da una parte e comparire dall'altra. La meta si rilegge a ogni fotogramma, così il
 * volo resta giusto anche se la pagina si sta ancora assestando. Chiudendo, la strada è la stessa al contrario.
 */
public final class PlateFlight extends Drawable {
    private static final int TRAVEL_MS = 520;
    private final AppPlateDrawable plate;
    private final Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float reach;
    private final Motion motion;
    private final ViewGroup stage;
    private float x, y, lift, size = 1f;
    private ValueAnimator rising;

    private PlateFlight(NexusUi ui, ViewGroup stage, AppPlateDrawable plate, int tone) {
        this.plate = plate;
        this.stage = stage;
        motion = ui.motion();
        reach = ui.dp(46);
        glow.setShader(new RadialGradient(0f, 0f, reach, Color.argb(120, Color.red(tone), Color.green(tone), Color.blue(tone)), Color.TRANSPARENT, Shader.TileMode.CLAMP));
    }

    /** {@code from}: centro di partenza nella finestra. {@code target} resta nascosto finché l'icona non gli arriva sopra. */
    public static void fly(NexusUi ui, ViewGroup stage, AppPlateDrawable plate, int tone, int[] from, View target) {
        Motion motion = ui.motion();
        if (!motion.enabled() || !stage.isLaidOut()) return;
        target.animate().cancel();
        target.setAlpha(0f);
        PlateFlight flight = new PlateFlight(ui, stage, plate, tone);
        flight.start(from);
        flight.travel(target, false);
    }

    /** L'app si è chiusa: l'icona si solleva dalla riga e resta lì finché {@link #land} non le dice dov'è la sua tessera. */
    public static PlateFlight rise(NexusUi ui, ViewGroup stage, AppPlateDrawable plate, int tone, View row) {
        if (!ui.motion().enabled() || !stage.isLaidOut() || !row.isShown()) return null;
        PlateFlight flight = new PlateFlight(ui, stage, plate, tone);
        int[] from = new int[2];
        row.getLocationInWindow(from);
        from[0] += row.getWidth() / 2;
        from[1] += row.getHeight() / 2;
        row.animate().cancel();
        row.setAlpha(0f);
        flight.start(from);
        flight.rising = ValueAnimator.ofFloat(0f, 1f);
        flight.rising.setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP));
        flight.rising.setInterpolator(ui.motion().standard());
        flight.rising.addUpdateListener(animation -> { flight.lift = (float) animation.getAnimatedValue(); flight.invalidateSelf(); });
        flight.rising.start();
        return flight;
    }

    /** Verso la sua tessera, dove l'app si riapre; se non è in vista ({@code null}) l'icona si scioglie dov'è. */
    public void land(View target) {
        if (rising != null) rising.cancel();
        if (target != null && target.isShown()) { travel(target, true); return; }
        float from = lift;
        ValueAnimator fade = ValueAnimator.ofFloat(1f, 0f);
        fade.setDuration(motion.duration(NexusMotion.PRESS));
        fade.addUpdateListener(animation -> {
            float left = (float) animation.getAnimatedValue();
            lift = from * left;
            size = .6f + .4f * left;
            plate.setAlpha(Math.round(255 * left));
            invalidateSelf();
        });
        fade.addListener(new AnimatorListenerAdapter() { @Override public void onAnimationEnd(Animator animation) { stage.getOverlay().remove(PlateFlight.this); } });
        fade.start();
    }

    private void start(int[] from) {
        int[] home = new int[2];
        stage.getLocationInWindow(home);
        x = from[0] - home[0];
        y = from[1] - home[1];
        setBounds(0, 0, stage.getWidth(), stage.getHeight());
        stage.getOverlay().add(this);
    }

    private void travel(View target, boolean back) {
        int[] home = new int[2], goal = new int[2];
        float startX = x, startY = y, startLift = lift;
        PlateFlight flight = this;
        // In una tessera l'icona sta all'inizio, in una riga è tutta la vista.
        float inset = back ? target.getPaddingLeft() + flight.plate.getIntrinsicWidth() / 2f : target.getWidth() / 2f;
        ValueAnimator run = ValueAnimator.ofFloat(0f, 1f);
        run.setDuration(motion.duration(TRAVEL_MS));
        run.setInterpolator(null);
        android.view.animation.Interpolator across = motion.standard(), up = motion.emphasized();
        run.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            stage.getLocationInWindow(home);
            target.getLocationInWindow(goal);
            // Le due direzioni hanno curve diverse: il percorso è un arco, non una riga dritta.
            flight.x = startX + (goal[0] - home[0] + inset - startX) * across.getInterpolation(t);
            flight.y = startY + (goal[1] - home[1] + target.getHeight() / 2f - startY) * up.getInterpolation(t);
            flight.lift = Math.max((float) Math.sin(Math.PI * t), startLift * (1f - t) * (1f - t));
            // Posandosi sulla tessera, che ha già la sua icona, si scioglie dentro di lei.
            if (back) flight.plate.setAlpha(Math.round(255 * Math.min(1f, (1f - t) * 6f)));
            flight.setBounds(0, 0, stage.getWidth(), stage.getHeight());
            flight.invalidateSelf();
        });
        run.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                stage.getOverlay().remove(flight);
                if (!back) target.setAlpha(1f);
            }
        });
        run.start();
    }

    @Override public void draw(Canvas canvas) {
        canvas.save();
        canvas.translate(x, y);
        glow.setAlpha(Math.round(255 * lift));
        canvas.drawCircle(0f, 0f, reach, glow);
        float scale = size + .16f * lift;
        canvas.scale(scale, scale);
        canvas.translate(-plate.getIntrinsicWidth() / 2f, -plate.getIntrinsicHeight() / 2f);
        plate.draw(canvas);
        canvas.restore();
    }

    @Override public void setAlpha(int alpha) { plate.setAlpha(alpha); }
    @Override public void setColorFilter(ColorFilter filter) { plate.setColorFilter(filter); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
}
