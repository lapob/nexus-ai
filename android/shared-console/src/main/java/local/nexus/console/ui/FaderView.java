package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.os.Bundle;
import android.text.TextPaint;
import android.text.TextUtils;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.accessibility.AccessibilityNodeInfo;

/**
 * Un canale in una riga sola: nome, livello e valore dentro la stessa capsula. Si regola trascinando da un punto qualsiasi,
 * senza salti; il tocco fermo resta libero per altro. Il gesto orizzontale è suo, quello verticale della pagina.
 */
@SuppressLint("ViewConstructor")
public final class FaderView extends NexusCanvasView {
    public interface Listener {
        /** `settled` è vero quando il dito si alza: l'ultimo valore va sempre inviato. */
        void onLevel(int level, boolean settled);
    }

    private final TextPaint words = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG), small, digits;
    private final FaderDrawable fader;
    private final Listener listener;
    private final int slop;
    private String name = "", note = "", value = "";
    private CharSequence fitted = "";
    private float fittedFor = -1f, downX, downY, from;
    private int level, detent = -1;
    private boolean dragging, dimmed;

    public FaderView(NexusUi ui, Listener listener) {
        super(ui.context(), ui.motion());
        this.listener = listener;
        fader = new FaderDrawable(ui, 15);
        fader.setCallback(this);
        slop = ViewConfiguration.get(getContext()).getScaledTouchSlop();
        float scale = getResources().getDisplayMetrics().scaledDensity;
        words.setTypeface(ui.medium());
        words.setTextSize(13.5f * scale);
        small = new TextPaint(words);
        small.setTextSize(11f * scale);
        digits = new TextPaint(words);
        digits.setTextSize(12.5f * scale);
        digits.setFontFeatureSettings("tnum");
        setFocusable(true);
        setDefaultFocusHighlightEnabled(false);
    }

    /** Nome del canale e, accanto e più tenue, un'aggiunta breve. */
    public void setName(String title, String extra) {
        if (title.equals(name) && extra.equals(note)) return;
        name = title;
        note = extra;
        fittedFor = -1f;
        invalidate();
    }

    public void setValue(String text) { if (text.equals(value)) return; value = text; fittedFor = -1f; invalidate(); }

    /** Punto notevole (il livello naturale): passandoci sopra il dito lo sente. */
    public void setDetent(int percent) { detent = percent; }

    public boolean dragging() { return dragging; }

    public int level() { return level; }

    public void setLevel(int next, boolean silent) {
        if (dragging) return;
        level = Math.max(0, Math.min(100, next));
        if (silent != dimmed) { dimmed = silent; invalidate(); }
        fader.setGain(level, silent);
    }

    /** Il suono che passa adesso, tra 0 e 100. */
    public void setLive(int percent) { fader.setLive(percent); }

    @Override protected boolean verifyDrawable(Drawable who) { return who == fader || super.verifyDrawable(who); }

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        if (!isEnabled()) return false;
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = event.getX();
                downY = event.getY();
                from = level;
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!dragging) {
                    float across = Math.abs(event.getX() - downX);
                    if (across < slop || across < Math.abs(event.getY() - downY)) return true;
                    dragging = true;
                    // Si parte da dove il dito ha cominciato a tirare: nessuno scatto iniziale.
                    downX = event.getX();
                    fader.setLit(true);
                    getParent().requestDisallowInterceptTouchEvent(true);
                }
                drag(event.getX());
                return true;
            case MotionEvent.ACTION_UP:
                if (dragging) { release(); return true; }
                if (Math.hypot(event.getX() - downX, event.getY() - downY) >= slop) return true;
                if (hasOnClickListeners()) performClick();
                else { move(Math.round(100f * event.getX() / Math.max(1f, getWidth())), true); fader.setGain(level, dimmed); }
                return true;
            case MotionEvent.ACTION_CANCEL:
                if (dragging) release();
                return true;
            default: return true;
        }
    }

    private void drag(float x) {
        float exact = Math.max(0f, Math.min(100f, from + 100f * (x - downX) / Math.max(1f, getWidth())));
        fader.hold(exact);
        move(Math.round(exact), false);
    }

    private void release() {
        dragging = false;
        fader.setLit(isFocused());
        listener.onLevel(level, true);
    }

    private void move(int wanted, boolean settled) {
        int next = Math.max(0, Math.min(100, wanted));
        if (next == level && !settled) return;
        if (next != level && (next == 0 || next == 100 || detent >= 0 && (level < detent) != (next < detent))) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        level = next;
        listener.onLevel(next, settled);
    }

    @Override public boolean performClick() {
        performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
        return super.performClick();
    }

    @Override protected void drawableStateChanged() { super.drawableStateChanged(); if (fader != null) fader.setLit(dragging || isFocused()); }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.SeekBar");
        info.setText(value);
        info.setRangeInfo(AccessibilityNodeInfo.RangeInfo.obtain(AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_PERCENT, 0, 100, level));
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
        info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
    }

    @Override public boolean performAccessibilityAction(int action, Bundle arguments) {
        int step = action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD ? 5 : action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD ? -5 : 0;
        if (step == 0) return super.performAccessibilityAction(action, arguments);
        setLevel(level + step, dimmed);
        listener.onLevel(level, true);
        return true;
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(MeasureSpec.getSize(widthSpec), dp(48)); }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        fader.setBounds(0, dp(3), width, height - dp(3));
        fittedFor = -1f;
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float middle = getHeight() / 2f, start = dp(15), end = getWidth() - dp(14), tail = digits.measureText(value);
        fader.setClear(end - tail - dp(3), end + dp(5));
        fader.draw(canvas);
        int alpha = !isEnabled() || dimmed ? 130 : 255;
        digits.setColor(Color.rgb(222, 240, 240));
        digits.setAlpha(alpha);
        canvas.drawText(value, end - tail, base(digits, middle), digits);
        float extra = note.isEmpty() ? 0f : small.measureText(note) + dp(8), room = end - tail - dp(12) - start - extra;
        if (room != fittedFor) { fittedFor = room; fitted = TextUtils.ellipsize(name, words, Math.max(0f, room), TextUtils.TruncateAt.END); }
        words.setColor(NexusUi.TEXT);
        words.setAlpha(alpha);
        canvas.drawText(fitted, 0, fitted.length(), start, base(words, middle), words);
        if (note.isEmpty()) return;
        small.setColor(Color.rgb(150, 206, 206));
        small.setAlpha(alpha);
        canvas.drawText(note, start + (fitted.length() == 0 ? 0f : words.measureText(fitted, 0, fitted.length()) + dp(8)), base(small, middle), small);
    }

    private static float base(Paint paint, float middle) { return middle - (paint.descent() + paint.ascent()) / 2f; }
}
