package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;

/**
 * Emblema accanto al nome del PC: il nucleo di stelle di Control, col corpo luminoso che avanza sull'orbita quanto lavora il PC e la tinta che
 * passa da ciano ad ambra a rosso. Si muove solo quando il carico cambia: a schermo fermo non costa un fotogramma.
 */
@SuppressLint("ViewConstructor")
public final class LoadEmblemView extends NexusCanvasView {
    private final StarBody body = StarBody.of(70, 0, 6);
    private final StarBody.Look look = new StarBody.Look();
    private final Sparks sparks = new Sparks(76);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), grain = new Paint(Paint.ANTI_ALIAS_FLAG), glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF orbit = new RectF();
    private float load, from, target = -1f;
    private int tone = NexusUi.ACCENT, toneFrom = tone, toneTarget = tone, glowTone, glowSize;
    private ValueAnimator change;

    public LoadEmblemView(Context context, NexusUi ui) {
        super(context, ui.motion());
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        setClickable(true);
        setFocusable(true);
        setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 16, Color.TRANSPARENT), Color.rgb(9, 30, 32), 16, false));
    }

    /** Variazioni minime ignorate: l'orbita non trema a ogni lettura. */
    public void setLoad(float value, int color) {
        if (target >= 0f && Math.abs(value - target) < .03f && near(color, toneTarget)) return;
        boolean first = target < 0f;
        from = load;
        toneFrom = tone;
        target = value;
        toneTarget = color;
        if (change != null) change.cancel();
        if (first || !motion.enabled() || !isShown()) { settle(); return; }
        ValueAnimator run = change = ValueAnimator.ofFloat(0f, 1f);
        run.setDuration(motion.duration(NexusMotion.AMBIENT_PULSE));
        run.setInterpolator(motion.standard());
        run.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            load = from + (target - from) * t;
            tone = ControlCoreView.blend(toneFrom, toneTarget, t);
            invalidate();
        });
        run.start();
    }

    private static boolean near(int a, int b) {
        return Math.abs(Color.red(a) - Color.red(b)) + Math.abs(Color.green(a) - Color.green(b)) + Math.abs(Color.blue(a) - Color.blue(b)) < 36;
    }

    private void settle() {
        load = Math.max(0f, target);
        tone = toneTarget;
        invalidate();
    }

    @Override protected void onDetachedFromWindow() {
        if (change != null) { change.cancel(); settle(); }
        super.onDetachedFromWindow();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float cx = getWidth() / 2f, cy = getHeight() / 2f, radius = dp(15);
        if (tone != glowTone || getWidth() != glowSize) {
            glowTone = tone;
            glowSize = getWidth();
            glow.setShader(new RadialGradient(cx, cy, radius, tone, tone & 0x00FFFFFF, Shader.TileMode.CLAMP));
        }
        glow.setAlpha(Math.round(56 + 74 * load));
        canvas.drawCircle(cx, cy, radius, glow);
        look.dust = 0f;
        look.tone = tone;
        look.cool = StarBody.cool(tone);
        look.spun = .4f;
        sparks.begin(canvas);
        body.draw(sparks, cx, cy, radius * .64f, 0f, dp(1) * .95f, look);
        sparks.end();
        line.setColor(tone);
        line.setStrokeWidth(dp(1));
        line.setAlpha(58);
        canvas.drawCircle(cx, cy, radius, line);
        float swept = 360f * Math.min(1f, load);
        orbit.set(cx - radius, cy - radius, cx + radius, cy + radius);
        line.setStrokeWidth(dp(2));
        line.setAlpha(235);
        if (load >= .01f) canvas.drawArc(orbit, -90f, swept, false, line);
        double head = Math.toRadians(swept - 90f);
        grain.setColor(ControlCoreView.blend(tone, Color.WHITE, .9f));
        canvas.drawCircle(cx + (float) Math.cos(head) * radius, cy + (float) Math.sin(head) * radius, dp(5) / 2f, grain);
    }
}
