package local.nexus.console.ui;

import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;

/**
 * Programma del PC: la sua icona originale su una lastra di vetro. Aperto, la lastra prende il colore dell'icona; in
 * attesa del PC un arco gli gira attorno, alla conferma l'icona si posa con un rimbalzo. Finché l'icona vera non è
 * arrivata si vede il segno disegnato da Control. Fermo con le animazioni ridotte.
 */
public final class AppPlateDrawable extends Drawable {
    public static final int CLOSED = 0, OPEN = 1, WAITING = 2, SIZE_DP = 46;
    private static final int ICON_DP = 32;
    private static final float TURN_MS = 1100f, LAND_MS = 460f, PRESS_MS = 260f;

    /** Icona vera con il suo colore dominante, calcolato una volta sola. */
    public static final class Icon {
        final Bitmap bitmap;
        final int tint;
        /** Segno nero su sfondo trasparente: sulla lastra scura sparirebbe, ne serve una chiara. */
        final boolean dark;

        public Icon(Bitmap bitmap) {
            this.bitmap = bitmap;
            bitmap.setHasMipMap(true);
            tint = dominant(bitmap);
            dark = isDarkMark(bitmap);
        }

        private static boolean isDarkMark(Bitmap source) {
            int step = Math.max(1, source.getWidth() / 24), solid = 0, all = 0;
            float light = 0;
            for (int y = step / 2; y < source.getHeight(); y += step) for (int x = step / 2; x < source.getWidth(); x += step) {
                int pixel = source.getPixel(x, y);
                all++;
                if (Color.alpha(pixel) < 128) continue;
                solid++;
                light += (Color.red(pixel) * .3f + Color.green(pixel) * .59f + Color.blue(pixel) * .11f) / 255f;
            }
            return solid > 0 && solid < all * .72f && light / solid < .14f;
        }

        private static int dominant(Bitmap source) {
            float red = 0, green = 0, blue = 0, total = 0;
            int step = Math.max(1, source.getWidth() / 24);
            for (int y = step / 2; y < source.getHeight(); y += step) for (int x = step / 2; x < source.getWidth(); x += step) {
                int pixel = source.getPixel(x, y);
                int high = Math.max(Color.red(pixel), Math.max(Color.green(pixel), Color.blue(pixel)));
                int low = Math.min(Color.red(pixel), Math.min(Color.green(pixel), Color.blue(pixel)));
                // Contano i colori vivi: bianco, nero e grigi non dicono di che programma si tratta.
                float weight = (high - low) * Color.alpha(pixel) / 65025f;
                red += Color.red(pixel) * weight; green += Color.green(pixel) * weight; blue += Color.blue(pixel) * weight;
                total += weight;
            }
            return total < 6f ? NexusUi.ACCENT : Color.rgb((int) (red / total), (int) (green / total), (int) (blue / total));
        }
    }

    private final Motion motion;
    private final NexusGlyphDrawable glyph;
    private final int size, state, tint;
    private final float unit;
    private final Paint plate = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint picture;
    private long landedAt, pressedAt;
    private boolean pressed;
    private final RectF box = new RectF();
    private final Runnable next = this::invalidateSelf;

    public AppPlateDrawable(NexusUi ui, String glyph, Icon icon, int state) {
        motion = ui.motion();
        size = ui.dp(SIZE_DP);
        unit = size / (float) SIZE_DP;
        this.state = state;
        this.glyph = new NexusGlyphDrawable(motion, glyph, state == CLOSED ? Color.rgb(160, 200, 201) : NexusUi.ACCENT, ui.dp(24));
        tint = icon == null ? NexusUi.ACCENT : icon.tint;
        float light = state == CLOSED ? .07f : .30f;
        boolean pale = icon != null && icon.dark;
        plate.setShader(new LinearGradient(0, 0, 0, size, pale ? Color.rgb(226, 242, 241) : mix(Color.rgb(15, 33, 35), tint, light),
            pale ? Color.rgb(176, 206, 205) : mix(Color.rgb(7, 19, 21), tint, light * .4f), Shader.TileMode.CLAMP));
        if (icon == null) picture = null;
        else {
            picture = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            BitmapShader shader = new BitmapShader(icon.bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            Matrix fit = new Matrix();
            fit.setScale(ICON_DP * unit / icon.bitmap.getWidth(), ICON_DP * unit / icon.bitmap.getHeight());
            shader.setLocalMatrix(fit);
            picture.setShader(shader);
        }
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeCap(Paint.Cap.ROUND);
        setBounds(0, 0, size, size);
    }

    /** Il PC ha confermato: l'icona si posa sulla lastra. */
    public void land() { if (motion.enabled()) landedAt = SystemClock.uptimeMillis(); }

    private static int mix(int base, int color, float amount) {
        return Color.rgb(Math.round(Color.red(base) + (Color.red(color) - Color.red(base)) * amount),
            Math.round(Color.green(base) + (Color.green(color) - Color.green(base)) * amount),
            Math.round(Color.blue(base) + (Color.blue(color) - Color.blue(base)) * amount));
    }

    /** Grandezza dell'icona in questo istante: attesa, atterraggio e tocco sono lo stesso gesto. */
    private float scale(long now) {
        if (state == WAITING) return .74f;
        float land = (now - landedAt) / LAND_MS, press = (now - pressedAt) / PRESS_MS, scale = 1f;
        boolean landing = landedAt > 0 && land < 1f, pressing = pressedAt > 0 && press < 1f;
        if (landing) {
            float left = land - 1f;
            scale = .74f + .26f * (left * left * (2.7f * left + 1.7f) + 1f);
        }
        if (pressing) scale *= 1f - .1f * (float) Math.sin(press * Math.PI);
        if (landing || pressing) scheduleSelf(next, now + 4);
        return scale;
    }

    @Override public boolean isStateful() { return true; }

    @Override protected boolean onStateChange(int[] states) {
        boolean down = false;
        for (int value : states) down |= value == android.R.attr.state_pressed;
        boolean begins = down && !pressed && motion.enabled();
        pressed = down;
        if (begins) { pressedAt = SystemClock.uptimeMillis(); invalidateSelf(); }
        return begins;
    }

    @Override public void draw(Canvas canvas) {
        canvas.save();
        canvas.translate(getBounds().exactCenterX() - size / 2f, getBounds().exactCenterY() - size / 2f);
        float radius = 14 * unit;
        box.set(unit, unit, size - unit, size - unit);
        canvas.drawRoundRect(box, radius, radius, plate);
        edge.setStrokeWidth(unit);
        edge.setColor(state == CLOSED ? Color.argb(30, 132, 190, 192) : Color.argb(state == OPEN ? 120 : 40, Color.red(tint), Color.green(tint), Color.blue(tint)));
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
        float side = picture == null ? glyph.getIntrinsicWidth() : ICON_DP * unit, inset = (size - side) / 2f, scale = scale(SystemClock.uptimeMillis());
        canvas.translate(inset, inset);
        canvas.scale(scale, scale, side / 2f, side / 2f);
        if (picture == null) glyph.draw(canvas);
        else {
            // Angoli morbidi anche per le icone quadrate a tutto campo; le altre hanno già i loro.
            box.set(0, 0, side, side);
            canvas.drawRoundRect(box, 8 * unit, 8 * unit, picture);
        }
        canvas.restore();
    }

    @Override public boolean setVisible(boolean visible, boolean restart) {
        if (!visible) unscheduleSelf(next);
        return super.setVisible(visible, restart);
    }

    @Override public void setAlpha(int alpha) { plate.setAlpha(alpha); glyph.setAlpha(alpha); if (picture != null) picture.setAlpha(alpha); invalidateSelf(); }
    @Override public void setColorFilter(ColorFilter filter) { plate.setColorFilter(filter); glyph.setColorFilter(filter); if (picture != null) picture.setColorFilter(filter); invalidateSelf(); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    @Override public int getIntrinsicWidth() { return size; }
    @Override public int getIntrinsicHeight() { return size; }
}
