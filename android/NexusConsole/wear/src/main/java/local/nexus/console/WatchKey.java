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
import android.view.HapticFeedbackConstants;
import android.view.accessibility.AccessibilityNodeInfo;

/** Tasto tondo di vetro: stessa materia dei pulsanti di Control, con la forma dell'orologio. Rosso se spegne. */
@SuppressLint("ViewConstructor")
final class WatchKey extends NexusCanvasView {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final NexusUi ui;
    private final int size;
    private NexusGlyphDrawable glyph;
    private String name = "";
    private boolean danger, strong;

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
        performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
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
        float center = getWidth() / 2f, radius = center - ui.dp(1);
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
        paint.setShader(glass);
        int half = Math.round(size * .21f);
        glyph.setBounds(Math.round(center) - half, Math.round(center) - half, Math.round(center) + half, Math.round(center) + half);
        glyph.draw(canvas);
    }
}