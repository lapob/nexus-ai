package local.nexus.console.ui;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;

/**
 * Programma del PC: la sua icona su una lastra di vetro. Chiuso è spento, aperto prende la luce del nucleo, in attesa
 * del PC un arco gli gira attorno finché arriva la conferma. Fermo con le animazioni ridotte.
 */
public final class AppPlateDrawable extends Drawable {
    public static final int CLOSED = 0, OPEN = 1, WAITING = 2;
    private static final float TURN_MS = 1100f;
    private final Motion motion;
    private final NexusGlyphDrawable glyph;
    private final int size, state;
    private final float unit;
    private final Paint plate = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF box = new RectF();
    private final Runnable next = this::invalidateSelf;

    public AppPlateDrawable(NexusUi ui, String glyph, int state) {
        motion = ui.motion();
        size = ui.dp(40);
        unit = size / 40f;
        this.state = state;
        this.glyph = new NexusGlyphDrawable(motion, glyph, state == CLOSED ? Color.rgb(160, 200, 201) : NexusUi.ACCENT, ui.dp(22));
        boolean lit = state != CLOSED;
        plate.setShader(new LinearGradient(0, 0, 0, size, lit ? Color.rgb(12, 58, 60) : Color.rgb(15, 35, 37), lit ? Color.rgb(6, 30, 32) : Color.rgb(8, 21, 23), Shader.TileMode.CLAMP));
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeCap(Paint.Cap.ROUND);
        setBounds(0, 0, size, size);
    }

    @Override public void draw(Canvas canvas) {
        canvas.save();
        canvas.translate(getBounds().exactCenterX() - size / 2f, getBounds().exactCenterY() - size / 2f);
        float radius = 13 * unit;
        box.set(unit, unit, size - unit, size - unit);
        canvas.drawRoundRect(box, radius, radius, plate);
        edge.setStrokeWidth(unit);
        edge.setColor(state == CLOSED ? Color.argb(30, 132, 190, 192) : Color.argb(state == OPEN ? 96 : 40, 101, 221, 218));
        canvas.drawRoundRect(box, radius, radius, edge);
        if (state == WAITING) {
            boolean moving = isVisible() && motion.enabled();
            float turn = moving ? (SystemClock.uptimeMillis() % (long) TURN_MS) / TURN_MS : .75f;
            edge.setStrokeWidth(2 * unit);
            edge.setColor(NexusUi.ACCENT);
            box.inset(3 * unit, 3 * unit);
            canvas.drawArc(box, turn * 360f, 84, false, edge);
            if (moving) scheduleSelf(next, SystemClock.uptimeMillis() + 16);
        }
        float inset = (size - glyph.getIntrinsicWidth()) / 2f, scale = state == WAITING ? .72f : 1f;
        canvas.translate(inset, inset);
        canvas.scale(scale, scale, glyph.getIntrinsicWidth() / 2f, glyph.getIntrinsicWidth() / 2f);
        glyph.draw(canvas);
        canvas.restore();
    }

    @Override public boolean setVisible(boolean visible, boolean restart) {
        if (!visible) unscheduleSelf(next);
        return super.setVisible(visible, restart);
    }

    @Override public void setAlpha(int alpha) { plate.setAlpha(alpha); glyph.setAlpha(alpha); invalidateSelf(); }
    @Override public void setColorFilter(ColorFilter filter) { plate.setColorFilter(filter); glyph.setColorFilter(filter); invalidateSelf(); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    @Override public int getIntrinsicWidth() { return size; }
    @Override public int getIntrinsicHeight() { return size; }
}
