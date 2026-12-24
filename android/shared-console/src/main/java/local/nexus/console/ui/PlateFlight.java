package local.nexus.console.ui;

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
 * volo resta giusto anche se la pagina si sta ancora assestando.
 */
public final class PlateFlight extends Drawable {
    private static final int TRAVEL_MS = 520;
    private final AppPlateDrawable plate;
    private final Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float reach;
    private float x, y, lift;

    private PlateFlight(NexusUi ui, AppPlateDrawable plate, int tone) {
        this.plate = plate;
        reach = ui.dp(46);
        glow.setShader(new RadialGradient(0f, 0f, reach, Color.argb(120, Color.red(tone), Color.green(tone), Color.blue(tone)), Color.TRANSPARENT, Shader.TileMode.CLAMP));
    }

    /** {@code from}: centro di partenza nella finestra. {@code target} resta nascosto finché l'icona non gli arriva sopra. */
    public static void fly(NexusUi ui, ViewGroup stage, AppPlateDrawable plate, int tone, int[] from, View target) {
        Motion motion = ui.motion();
        if (!motion.enabled() || !stage.isLaidOut()) return;
        PlateFlight flight = new PlateFlight(ui, plate, tone);
        int[] home = new int[2], goal = new int[2];
        stage.getLocationInWindow(home);
        float startX = from[0] - home[0], startY = from[1] - home[1];
        flight.setBounds(0, 0, stage.getWidth(), stage.getHeight());
        stage.getOverlay().add(flight);
        target.setAlpha(0f);
        ValueAnimator run = ValueAnimator.ofFloat(0f, 1f);
        run.setDuration(motion.duration(TRAVEL_MS));
        run.setInterpolator(null);
        android.view.animation.Interpolator across = motion.standard(), up = motion.emphasized();
        run.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            stage.getLocationInWindow(home);
            target.getLocationInWindow(goal);
            // Le due direzioni hanno curve diverse: il percorso è un arco, non una riga dritta.
            flight.x = startX + (goal[0] - home[0] + target.getWidth() / 2f - startX) * across.getInterpolation(t);
            flight.y = startY + (goal[1] - home[1] + target.getHeight() / 2f - startY) * up.getInterpolation(t);
            flight.lift = (float) Math.sin(Math.PI * t);
            flight.setBounds(0, 0, stage.getWidth(), stage.getHeight());
            flight.invalidateSelf();
        });
        run.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                stage.getOverlay().remove(flight);
                target.setAlpha(1f);
            }
        });
        flight.x = startX;
        flight.y = startY;
        run.start();
    }

    @Override public void draw(Canvas canvas) {
        canvas.save();
        canvas.translate(x, y);
        glow.setAlpha(Math.round(255 * lift));
        canvas.drawCircle(0f, 0f, reach, glow);
        float scale = 1f + .16f * lift;
        canvas.scale(scale, scale);
        canvas.translate(-plate.getIntrinsicWidth() / 2f, -plate.getIntrinsicHeight() / 2f);
        plate.draw(canvas);
        canvas.restore();
    }

    @Override public void setAlpha(int alpha) { plate.setAlpha(alpha); }
    @Override public void setColorFilter(ColorFilter filter) { plate.setColorFilter(filter); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
}
