package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.CornerPathEffect;
import android.graphics.Paint;
import android.graphics.Path;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Tasto del telecomando audio: brano precedente, riproduci o pausa, successivo, muto, uscita, equalizzatore. Il triangolo si apre nelle due
 * barre della pausa seguendo lo stato vero del PC.
 */
@SuppressLint("ViewConstructor")
public final class MediaKeyView extends NexusCanvasView {
    public static final int PREVIOUS = 0, PLAY = 1, NEXT = 2, MUTE = 3, OUTPUT = 4, EQUALIZER = 5;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final int kind;
    private float shown = -1f, power = -1f;
    private boolean on, glass;
    private int tone = NexusUi.ACCENT;

    public MediaKeyView(Context context, Motion motion, int kind) {
        super(context, motion);
        this.kind = kind;
        setClickable(true);
        setFocusable(true);
        setDefaultFocusHighlightEnabled(false);
        paint.setPathEffect(new CornerPathEffect(dp(2)));
    }

    /** Un disco di vetro dietro al segno, come gli altri comandi lungo la cornice dell'orologio. */
    public MediaKeyView glass() { glass = true; return this; }

    /** Colore della luce attorno al tasto. */
    public void setTone(int value) {
        if (value == tone) return;
        tone = value;
        invalidate();
    }

    private int light(int alpha) { return tone & 0xffffff | alpha << 24; }

    /** Quanto un tasto spento resta visibile: si riconosce, ma non chiama il dito. */
    private static final float ASLEEP = .3f;

    private int glassOf(float amount) { return ControlCoreView.blend(NexusUi.BG, tone, amount); }

    /** In riproduzione (PLAY), silenziato (MUTE) o con un mixer da regolare (OUTPUT). */
    public void setOn(boolean value) {
        if (shown < 0 || !motion.enabled()) shown = value ? 1f : 0f;
        if (value == on) return;
        on = value;
        invalidate();
    }

    @Override public void setEnabled(boolean enabled) {
        if (enabled == isEnabled()) return;
        super.setEnabled(enabled);
        invalidate();
    }

    @Override protected void drawableStateChanged() { super.drawableStateChanged(); invalidate(); }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.Button");
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(dp(48), dp(48)); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float goal = on ? 1f : 0f;
        // Un tasto che adesso non serve si spegne piano, insieme alla sua luce.
        float awake = isEnabled() ? 1f : 0f;
        if (power < 0 || !motion.enabled()) power = awake;
        if (Math.abs(awake - power) > .01f) { power += (awake - power) * .2f; postInvalidateOnAnimation(); } else power = awake;
        if (Math.abs(goal - shown) > .01f) { shown += (goal - shown) * .3f; postInvalidateOnAnimation(); } else shown = goal;
        float x = getWidth() / 2f, y = getHeight() / 2f, unit = getResources().getDisplayMetrics().density * (isPressed() ? .92f : 1f);
        paint.setStyle(Paint.Style.FILL);
        if (kind == PLAY || isPressed() || isFocused()) {
            paint.setColor(glassOf(kind == PLAY ? mix(.07f, .26f, power) : .16f));
            canvas.drawCircle(x, y, 22 * unit, paint);
        }
        if (glass && !isFocused()) {
            boolean lit = kind == MUTE && on;
            if (!isPressed()) {
                paint.setColor(lit ? Color.rgb(50, 36, 22) : glassOf(.12f));
                canvas.drawCircle(x, y, 22 * unit, paint);
            }
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1.2f * unit);
            paint.setColor(lit ? Color.argb(150, 246, 205, 160) : light(Math.round(mix(34, 84, power))));
            canvas.drawCircle(x, y, 21.4f * unit, paint);
            paint.setStyle(Paint.Style.FILL);
        }
        // Un filo di luce attorno al tasto: qualcosa sta suonando.
        if (kind == PLAY && shown > .01f && !isFocused()) {
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(1.4f * unit);
            paint.setColor(light(Math.round(210 * shown * power)));
            canvas.drawCircle(x, y, (17 + 5 * shown) * unit, paint);
            paint.setStyle(Paint.Style.FILL);
        }
        if (isFocused()) {
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(dp(2));
            paint.setColor(light(220));
            canvas.drawCircle(x, y, 21 * unit, paint);
            paint.setStyle(Paint.Style.FILL);
        }
        int alpha = Math.round(255 * mix(ASLEEP, 1f, power));
        paint.setColor(kind == MUTE && on ? Color.argb(alpha, 246, 205, 160) : Color.argb(alpha, 222, 252, 251));
        path.rewind();
        if (kind == PLAY) play(x, y, unit);
        else if (kind == MUTE) mute(canvas, x, y, unit);
        else if (kind == EQUALIZER) tones(canvas, x, y, unit);
        else if (kind == OUTPUT && on) faders(canvas, x, y, unit);
        else if (kind == OUTPUT) headphones(canvas, x, y, unit);
        else skip(x, y, unit * (kind == NEXT ? 1 : -1), unit);
        paint.setStyle(Paint.Style.FILL);
        canvas.drawPath(path, paint);
    }

    /** Due metà: triangolo a riposo, due barre in riproduzione. */
    private void play(float x, float y, float unit) {
        // A riposo è un triangolo solo: due metà accostate lascerebbero vedere la giunta.
        if (shown < .01f) {
            path.moveTo(x - 6 * unit, y - 8.5f * unit);
            path.lineTo(x + 9 * unit, y);
            path.lineTo(x - 6 * unit, y + 8.5f * unit);
            path.close();
            return;
        }
        float half = 8.5f * unit, left = x - mix(6, 7, shown) * unit, right = x + mix(9, 7, shown) * unit;
        float middle = x + mix(1.5f, 0, shown) * unit, gap = 2.2f * unit * shown, slope = half / 2f * (1f - shown);
        path.moveTo(left, y - half);
        path.lineTo(middle - gap, y - half + slope);
        path.lineTo(middle - gap, y + half - slope);
        path.lineTo(left, y + half);
        path.close();
        path.moveTo(middle + gap, y - half + slope);
        path.lineTo(right, y - half * shown);
        path.lineTo(right, y + half * shown);
        path.lineTo(middle + gap, y + half - slope);
        path.close();
    }

    private void skip(float x, float y, float side, float unit) {
        path.moveTo(x - 7 * side, y - 7.5f * unit);
        path.lineTo(x + 4 * side, y);
        path.lineTo(x - 7 * side, y + 7.5f * unit);
        path.close();
        path.addRect(Math.min(x + 5 * side, x + 7.4f * side), y - 7.5f * unit, Math.max(x + 5 * side, x + 7.4f * side), y + 7.5f * unit, Path.Direction.CW);
    }

    private void mute(Canvas canvas, float x, float y, float unit) {
        path.moveTo(x - 9 * unit, y - 3.4f * unit);
        path.lineTo(x - 5 * unit, y - 3.4f * unit);
        path.lineTo(x, y - 8 * unit);
        path.lineTo(x, y + 8 * unit);
        path.lineTo(x - 5 * unit, y + 3.4f * unit);
        path.lineTo(x - 9 * unit, y + 3.4f * unit);
        path.close();
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(1.8f * unit);
        if (on) {
            canvas.drawLine(x + 4 * unit, y - 3.2f * unit, x + 10 * unit, y + 3.2f * unit, paint);
            canvas.drawLine(x + 10 * unit, y - 3.2f * unit, x + 4 * unit, y + 3.2f * unit, paint);
        } else {
            canvas.drawArc(x - 3.5f * unit, y - 4.5f * unit, x + 5.5f * unit, y + 4.5f * unit, -45, 90, false, paint);
            canvas.drawArc(x - 7 * unit, y - 8.5f * unit, x + 10 * unit, y + 8.5f * unit, -45, 90, false, paint);
        }
    }

    private void headphones(Canvas canvas, float x, float y, float unit) {
        for (int side = -1; side <= 1; side += 2) {
            float inner = x + side * 4.6f * unit, outer = x + side * 9.4f * unit;
            path.addRect(Math.min(inner, outer), y + .6f * unit, Math.max(inner, outer), y + 8.2f * unit, Path.Direction.CW);
        }
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(1.8f * unit);
        canvas.drawArc(x - 8.4f * unit, y - 8 * unit, x + 8.4f * unit, y + 8.8f * unit, 180, 180, false, paint);
    }

    /** Una linea che sale e scende, con i due punti da muovere. */
    private void tones(Canvas canvas, float x, float y, float unit) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(1.8f * unit);
        path.moveTo(x - 10 * unit, y + 1.5f * unit);
        path.cubicTo(x - 7 * unit, y + 1.5f * unit, x - 7 * unit, y - 5 * unit, x - 4 * unit, y - 5 * unit);
        path.cubicTo(x, y - 5 * unit, x, y + 5 * unit, x + 4 * unit, y + 5 * unit);
        path.cubicTo(x + 7 * unit, y + 5 * unit, x + 7 * unit, y - 1.5f * unit, x + 10 * unit, y - 1.5f * unit);
        canvas.drawPath(path, paint);
        path.rewind();
        path.addCircle(x - 4 * unit, y - 5 * unit, 2.7f * unit, Path.Direction.CW);
        path.addCircle(x + 4 * unit, y + 5 * unit, 2.7f * unit, Path.Direction.CW);
    }

    /** Tre cursori: i canali del mixer. */
    private void faders(Canvas canvas, float x, float y, float unit) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(1.8f * unit);
        for (int index = -1; index <= 1; index++) {
            float at = x + index * 6.6f * unit, knob = y + (index == 0 ? 3.4f : -2.8f - index * .8f) * unit;
            canvas.drawLine(at, y - 8 * unit, at, y + 8 * unit, paint);
            path.addCircle(at, knob, 2.9f * unit, Path.Direction.CW);
        }
    }

    private static float mix(float from, float to, float at) { return from + (to - from) * at; }
}
