package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.TextPaint;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.Locale;

/**
 * L'equalizzatore di un canale: una linea di luce che passa per le bande, la stessa su telefono e orologio. Ogni punto si
 * alza e si abbassa col dito (due tocchi lo riportano a zero) o con la corona; il resto del riquadro lascia scorrere la pagina.
 */
@SuppressLint("ViewConstructor")
public final class EqualizerView extends NexusCanvasView {
    public interface Listener { void onBand(int band, double gain); }

    private static final float RANGE = 12f;
    private static final long TWICE_MS = 320L, FLICK_MS = 130L;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final TextPaint words = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final Path curve = new Path(), area = new Path();
    private final Listener listener;
    private final float label, value;
    private final int slop;
    private float[] goal = {}, shown = {};
    private String[] names = {};
    private String title = "";
    private int chosen = -1, height, side;
    private float downX, downY, from;
    private long pressedAt;
    private long tappedAt;
    private boolean dragging, held, dimmed, whole;
    private float glow;
    private Shader light;

    public EqualizerView(NexusUi ui, Listener listener) {
        super(ui.context(), ui.motion());
        this.listener = listener;
        float scale = getResources().getDisplayMetrics().scaledDensity;
        words.setTypeface(ui.medium());
        words.setFontFeatureSettings("tnum");
        words.setTextAlign(Paint.Align.CENTER);
        label = 11f * scale;
        value = 13f * scale;
        slop = ViewConfiguration.get(getContext()).getScaledTouchSlop();
        height = dp(168);
        side = dp(24);
        setFocusable(true);
        setDefaultFocusHighlightEnabled(false);
    }

    /** Al polso il riquadro è tutto dell'equalizzatore: si afferra la banda più vicina, e una è sempre scelta per la corona. */
    public EqualizerView wrist(int height, int side) { whole = true; this.height = height; this.side = side; return this; }

    public boolean dragging() { return dragging || held; }
    public int chosen() { return chosen; }
    public int bands() { return goal.length; }

    public void show(String channel, float[] gains, String[] labels, boolean on) {
        title = channel;
        names = labels;
        if (goal.length != gains.length) { goal = gains.clone(); shown = gains.clone(); chosen = whole ? 0 : -1; }
        else for (int band = 0; band < gains.length; band++) if (!dragging() || band != chosen) goal[band] = gains[band];
        dimmed = !on;
        if (!motion.enabled()) shown = goal.clone();
        describe();
        invalidate();
    }

    public void choose(int band) {
        if (goal.length == 0) return;
        chosen = (band + goal.length) % goal.length;
        describe();
        invalidate();
    }

    /** Un passo sulla banda scelta: corona, tastiera o lettore di schermo. */
    public void step(double by) {
        if (goal.length == 0) return;
        if (chosen < 0) chosen = 0;
        move((float) (goal[chosen] + by), .3f);
    }

    private void describe() {
        StringBuilder text = new StringBuilder("Equalizzatore di ").append(title);
        if (chosen >= 0 && chosen < goal.length) text.append(", ").append(names[chosen]).append(' ').append(decibels(goal[chosen]));
        setContentDescription(text);
    }

    private static String decibels(float gain) {
        return (gain > 0 ? "+" : "") + String.format(Locale.ITALIAN, gain == Math.rint(gain) ? "%.0f" : "%.1f", gain).replace('-', '−') + " dB";
    }

    /** @param catches quanto vicino allo zero ci si ferma a zero. */
    private void move(float wanted, float catches) {
        float next = Math.max(-RANGE, Math.min(RANGE, Math.round(wanted * 2f) / 2f)), before = goal[chosen];
        if (Math.abs(wanted) < catches) next = 0f;
        if (next == before) return;
        if (next == 0f || Math.abs(next) == RANGE || before < 0f != next < 0f && before != 0f) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        goal[chosen] = next;
        dimmed = false;
        describe();
        listener.onBand(chosen, next);
        invalidate();
    }

    // #region Dito

    private float top() { return dp(26); }
    private float bottom() { return height - dp(whole ? 24 : 28); }
    private float middle() { return (top() + bottom()) / 2f; }
    private float at(int band) { return goal.length < 2 ? getWidth() / 2f : side + band * (getWidth() - 2f * side) / (goal.length - 1); }
    private float level(float gain) { return middle() - gain / RANGE * (bottom() - top()) / 2f; }

    private int near(float x) {
        int best = 0;
        for (int band = 1; band < goal.length; band++) if (Math.abs(at(band) - x) < Math.abs(at(best) - x)) best = band;
        return best;
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        if (!isEnabled() || goal.length == 0) return false;
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                int band = near(event.getX());
                if (!whole && Math.abs(event.getY() - level(goal[band])) > dp(30)) return false;
                boolean twice = band == chosen && SystemClock.uptimeMillis() - tappedAt < TWICE_MS;
                held = true;
                choose(band);
                downY = event.getY();
                from = goal[band];
                getParent().requestDisallowInterceptTouchEvent(true);
                downX = event.getX();
                pressedAt = event.getEventTime();
                if (twice) { tappedAt = 0L; move(0f, 1f); from = 0f; }
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!held) return true;
                if (!dragging) {
                    float up = Math.abs(event.getY() - downY);
                    float across = Math.abs(event.getX() - downX);
                    // Di traverso è un gesto della scena: Indietro.
                    if (whole && across > slop && across > up) {
                        held = false;
                        getParent().requestDisallowInterceptTouchEvent(false);
                        invalidate();
                        return true;
                    }
                    if (up < (whole ? slop / 2f : slop) || up < across) return true;
                    // Un colpo rapido è per la pagina, che scorre: regolare è un gesto che comincia fermo.
                    if (!whole && event.getEventTime() - pressedAt < FLICK_MS) {
                        held = false;
                        getParent().requestDisallowInterceptTouchEvent(false);
                        invalidate();
                        return true;
                    }
                    dragging = true;
                    getParent().requestDisallowInterceptTouchEvent(true);
                    downY = event.getY();
                }
                move(from + (downY - event.getY()) / (bottom() - top()) * 2f * RANGE, .8f);
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                if (held && !dragging) tappedAt = SystemClock.uptimeMillis();
                held = dragging = false;
                invalidate();
                return true;
            default: return held;
        }
    }

    // #endregion

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.SeekBar");
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
        info.addAction(new AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, "Banda successiva"));
    }

    @Override public boolean performAccessibilityAction(int action, Bundle arguments) {
        if (action == AccessibilityNodeInfo.ACTION_CLICK) { choose(chosen + 1); return true; }
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) { step(1); return true; }
        if (action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) { step(-1); return true; }
        return super.performAccessibilityAction(action, arguments);
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(MeasureSpec.getSize(widthSpec), height); }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        light = new LinearGradient(0, top(), 0, bottom(), new int[] { Color.argb(150, 101, 221, 218), Color.argb(26, 101, 221, 218), Color.argb(150, 101, 221, 218) }, null, Shader.TileMode.CLAMP);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (goal.length == 0) return;
        boolean moves = false;
        for (int band = 0; band < goal.length; band++) {
            shown[band] += (goal[band] - shown[band]) * (dragging && band == chosen ? 1f : .28f);
            if (Math.abs(goal[band] - shown[band]) < .02f) shown[band] = goal[band]; else moves = true;
        }
        float lit = dimmed ? .3f : 1f;
        glow += (lit - glow) * .22f;
        if (!motion.enabled() || Math.abs(lit - glow) < .01f) glow = lit; else moves = true;
        float unit = getResources().getDisplayMetrics().density, zero = middle();
        paint.setShader(null);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(unit);
        for (int band = 0; band < goal.length; band++) {
            paint.setColor(band == chosen ? Color.argb(90, 120, 226, 223) : Color.argb(30, 120, 226, 223));
            canvas.drawLine(at(band), top(), at(band), bottom(), paint);
        }
        paint.setColor(Color.argb(56, 120, 226, 223));
        canvas.drawLine(side / 2f, zero, getWidth() - side / 2f, zero, paint);
        trace(zero);
        paint.setStyle(Paint.Style.FILL);
        paint.setShader(light);
        paint.setAlpha(Math.round(150 * glow));
        canvas.drawPath(area, paint);
        paint.setShader(null);
        paint.setStyle(Paint.Style.STROKE);
        paint.setColor(NexusUi.ACCENT);
        paint.setAlpha(Math.round(44 * glow));
        paint.setStrokeWidth(7f * unit);
        canvas.drawPath(curve, paint);
        paint.setAlpha(Math.round(70 + 185 * glow));
        paint.setStrokeWidth(2f * unit);
        canvas.drawPath(curve, paint);
        for (int band = 0; band < goal.length; band++) node(canvas, band, unit);
        if (moves) postInvalidateOnAnimation();
    }

    private void trace(float zero) {
        float left = side / 2f, right = getWidth() - side / 2f;
        curve.rewind();
        curve.moveTo(left, level(shown[0]));
        curve.lineTo(at(0), level(shown[0]));
        for (int band = 1; band < shown.length; band++) {
            float half = (at(band - 1) + at(band)) / 2f;
            curve.cubicTo(half, level(shown[band - 1]), half, level(shown[band]), at(band), level(shown[band]));
        }
        curve.lineTo(right, level(shown[shown.length - 1]));
        area.set(curve);
        area.lineTo(right, zero);
        area.lineTo(left, zero);
        area.close();
    }

    private void node(Canvas canvas, int band, float unit) {
        float x = at(band), y = level(shown[band]);
        boolean picked = band == chosen && (whole || dragging() || isFocused());
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(NexusUi.BG);
        canvas.drawCircle(x, y, (picked ? 9f : 7f) * unit, paint);
        paint.setColor(picked ? Color.rgb(226, 253, 252) : NexusUi.ACCENT);
        paint.setAlpha(Math.round(110 + 145 * glow));
        canvas.drawCircle(x, y, (picked ? 6.5f : 4.5f) * unit, paint);
        words.setTextSize(label);
        words.setColor(picked ? NexusUi.TEXT : NexusUi.MUTED);
        canvas.drawText(names[band], x, height - dp(6), words);
        if (!picked) return;
        // Il numero sta sopra il punto; se il punto è in cima, sotto.
        words.setTextSize(value);
        words.setColor(NexusUi.TEXT);
        String text = decibels(goal[band]);
        float half = words.measureText(text) / 2f, place = Math.max(half + unit, Math.min(getWidth() - half - unit, x));
        canvas.drawText(text, place, y - 14f * unit > words.getTextSize() ? y - 14f * unit : y + 14f * unit + words.getTextSize(), words);
    }
}