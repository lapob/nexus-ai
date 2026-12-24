package local.nexus.console;

import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Tasto tondo di vetro: stessa materia dei pulsanti di Control, con la forma dell'orologio. Rosso se spegne. Può portare
 * attorno un anello di luci, una per ogni cosa che comanda: accesa, spenta o, mentre cambia, una luce che la percorre.
 */
@SuppressLint("ViewConstructor")
final class WatchKey extends NexusCanvasView {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final NexusUi ui;
    private final int size;
    private NexusGlyphDrawable glyph;
    private String name = "";
    private boolean danger, strong;
    static final int OFF = 0, MOVING = 1, ON = 2;
    private static final int WARM = Color.rgb(246, 205, 160);
    private static final long LAP_MS = 1_800L;
    private int[] lamps = { };
    private float[] lit = { };
    private long lastFrame;

    WatchKey(NexusUi ui, int size) {
        super(ui.context(), ui.motion());
        this.ui = ui;
        this.size = size;
        setClickable(true);
        setFocusable(true);
        setDefaultFocusHighlightEnabled(false);
    }

    WatchKey set(String icon, String description, boolean red, boolean primary) {
        setContentDescription(description);
        if (icon.equals(name) && red == danger && primary == strong) return this;
        name = icon;
        danger = red;
        strong = primary;
        if (glyph != null) glyph.setCallback(null);
        glyph = new NexusGlyphDrawable(motion, icon, red ? NexusUi.DANGER_TEXT : primary ? Color.rgb(211, 242, 241) : Color.rgb(153, 188, 189), Math.round(size * .42f));
        glyph.setCallback(this);
        paint.setShader(null);
        invalidate();
        return this;
    }

    /** Stato delle luci attorno al tasto, in senso orario da in basso a sinistra. */
    WatchKey lamps(int... states) {
        if (java.util.Arrays.equals(states, lamps)) return this;
        if (states.length != lamps.length) {
            lit = new float[states.length];
            for (int index = 0; index < states.length; index++) lit[index] = states[index] == ON ? 1f : 0f;
        }
        lamps = states.clone();
        invalidate();
        return this;
    }

    @Override public void onVisibilityAggregated(boolean visible) { super.onVisibilityAggregated(visible); if (visible) invalidate(); }

    /** Le luci accese crescono dal loro centro; quella in attesa è un tratto che va avanti e indietro. Ferme non chiedono fotogrammi. */
    private void drawLamps(Canvas canvas, float center) {
        long now = android.os.SystemClock.uptimeMillis();
        float ease = motion.enabled() ? 1f - (float) Math.exp(-7f * (lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f))) : 1f;
        float stroke = size * (lamps.length > 1 ? .034f : .05f), inset = stroke / 2f + ui.dp(1), part = 360f / lamps.length, gap = lamps.length > 1 ? 16f : 0f;
        ring.set(inset, inset, getWidth() - inset, getHeight() - inset);
        paint.setShader(null);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(stroke);
        boolean waits = false, moves = false;
        for (int index = 0; index < lamps.length; index++) {
            float goal = lamps[index] == ON ? 1f : 0f, middle = 210f + part * index, full = part - gap;
            lit[index] += (goal - lit[index]) * ease;
            if (Math.abs(goal - lit[index]) < .004f) lit[index] = goal; else moves = true;
            paint.setColor(Color.rgb(16, 40, 42));
            canvas.drawArc(ring, middle - full / 2f, full, false, paint);
            if (lit[index] > 0f) {
                paint.setColor(NexusUi.ACCENT);
                canvas.drawArc(ring, middle - full * lit[index] / 2f, full * lit[index], false, paint);
            }
            if (lamps[index] != MOVING) continue;
            waits = true;
            float place = motion.enabled() ? (float) Math.sin(now % LAP_MS * Math.PI * 2 / LAP_MS) : 0f, dash = Math.min(70f, full * .4f);
            paint.setColor(WARM);
            canvas.drawArc(ring, middle + (full - dash) / 2f * place - dash / 2f, dash, false, paint);
        }
        paint.setStrokeCap(Paint.Cap.BUTT);
        lastFrame = moves || waits ? now : 0L;
        if (motion.enabled() && isShown()) { if (moves) postInvalidateOnAnimation(); else if (waits) postInvalidateDelayed(33L); }
    }

    private final android.graphics.RectF ring = new android.graphics.RectF();

    @Override protected boolean verifyDrawable(Drawable who) { return who == glyph || super.verifyDrawable(who); }

    @Override protected void drawableStateChanged() {
        super.drawableStateChanged();
        if (glyph != null) glyph.setState(getDrawableState());
        float scale = isPressed() ? .93f : 1f;
        if (motion.enabled()) animate().scaleX(scale).scaleY(scale).setDuration(motion.duration(isPressed() ? NexusMotion.PRESS : NexusMotion.RELEASE)).start();
        invalidate();
    }

    @Override public void setEnabled(boolean enabled) {
        if (enabled == isEnabled()) return;
        super.setEnabled(enabled);
        float shown = enabled ? 1f : .44f;
        if (motion.enabled() && isShown()) animate().alpha(shown).setDuration(motion.duration(NexusMotion.QUICK)).start(); else setAlpha(shown);
    }

    @Override public boolean performClick() {
        WatchTouch.feel(WatchTouch.PRESS);
        return super.performClick();
    }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.Button");
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(size, size); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (glyph == null) return;
        float center = getWidth() / 2f, radius = center - ui.dp(1) - (lamps.length == 0 ? 0f : size * (lamps.length > 1 ? .085f : .09f));
        int fill = danger ? Color.rgb(40, 18, 16) : strong ? Color.rgb(9, 44, 45) : Color.rgb(7, 23, 24);
        if (paint.getShader() == null) paint.setShader(new LinearGradient(0, 0, 0, getHeight(), NexusUi.lighten(fill, 12), fill, Shader.TileMode.CLAMP));
        paint.setStyle(Paint.Style.FILL);
        paint.setAlpha(255);
        canvas.drawCircle(center, center, radius, paint);
        Shader glass = paint.getShader();
        paint.setShader(null);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(ui.dp(isFocused() ? 2 : 1));
        paint.setColor(isFocused() || isPressed() ? danger ? Color.argb(190, 244, 170, 150) : Color.argb(190, 120, 236, 233)
            : danger ? Color.argb(84, 232, 153, 132) : Color.argb(strong ? 84 : 44, 120, 226, 223));
        canvas.drawCircle(center, center, radius, paint);
        if (lamps.length > 0) drawLamps(canvas, center);
        paint.setStyle(Paint.Style.FILL);
        paint.setShader(glass);
        int half = Math.round(size * .21f);
        glyph.setBounds(Math.round(center) - half, Math.round(center) - half, Math.round(center) + half, Math.round(center) + half);
        glyph.draw(canvas);
    }
}