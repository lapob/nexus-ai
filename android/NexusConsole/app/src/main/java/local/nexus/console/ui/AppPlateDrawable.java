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
 * Programma del PC: la sua icona originale su una lastra, sempre della stessa misura. L'icona quadrata la riempie, quella
 * tonda ci si estende con il suo colore di bordo, quella dalla forma libera ci sta sopra con lo stesso peso. Aperto, in
 * attesa del PC un arco gli gira attorno, alla conferma l'icona si posa con un rimbalzo. Finché l'icona vera non è
 * arrivata si vede il segno disegnato da Control. Fermo con le animazioni ridotte.
 */
public final class AppPlateDrawable extends Drawable {
    public static final int CLOSED = 0, OPEN = 1, WAITING = 2, SIZE_DP = 46;
    private static final int RADIUS_DP = 14;
    /** Lato di un segno pieno; uno più vuoto cresce fino al massimo, così a occhio pesano uguale. */
    private static final float ICON_DP = 32f, ICON_MIN_DP = 32f, ICON_MAX_DP = 38f;
    private static final float TURN_MS = 1100f, LAND_MS = 460f, PRESS_MS = 260f;

    /** Icona vera con il suo colore dominante, calcolato una volta sola. */
    public static final class Icon {
        final Bitmap bitmap;
        final int tint;
        /** Segno nero su sfondo trasparente: sulla lastra scura sparirebbe, ne serve una chiara. */
        final boolean dark;
        /** Disegno vero, senza i margini vuoti che ogni programma lascia a modo suo. */
        final android.graphics.Rect content;
        /** Icona piena fino ai bordi: riempie la lastra, invece di sembrare un ritaglio al centro. */
        final boolean full;
        /** Quota coperta dal disegno nel suo riquadro quadrato. */
        final float cover;

        public Icon(Bitmap bitmap) {
            tint = dominant(bitmap);
            dark = isDarkMark(bitmap);
            android.graphics.Rect box = drawn(bitmap);
            cover = coverage(bitmap, box);
            boolean square = fillsPlate(bitmap, box);
            int rim = square ? 0 : rimColor(bitmap, box, cover);
            if (rim != 0) {
                // Disco o scudo con il bordo di un solo colore: lo stesso colore arriva fino agli angoli della lastra.
                Bitmap spread = Bitmap.createBitmap(box.width(), box.height(), Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(spread);
                canvas.drawColor(rim);
                canvas.drawBitmap(bitmap, -box.left, -box.top, null);
                bitmap = spread;
                box = new android.graphics.Rect(0, 0, spread.getWidth(), spread.getHeight());
            }
            this.bitmap = bitmap;
            bitmap.setHasMipMap(true);
            content = box;
            full = square || rim != 0;
        }

        private static android.graphics.Rect drawn(Bitmap source) {
            int width = source.getWidth(), height = source.getHeight();
            int[] pixels = new int[width * height];
            source.getPixels(pixels, 0, width, 0, 0, width, height);
            android.graphics.Rect box = new android.graphics.Rect(width, height, 0, 0);
            for (int index = 0; index < pixels.length; index++) if (Color.alpha(pixels[index]) > 40) box.union(index % width, index / width);
            if (box.left > box.right || box.top > box.bottom) return new android.graphics.Rect(0, 0, width, height);
            box.right = Math.min(width, box.right + 1);
            box.bottom = Math.min(height, box.bottom + 1);
            return box;
        }

        private static float coverage(Bitmap source, android.graphics.Rect box) {
            int solid = 0, side = Math.max(box.width(), box.height());
            for (int y = box.top; y < box.bottom; y++) for (int x = box.left; x < box.right; x++) if (Color.alpha(source.getPixel(x, y)) > 128) solid++;
            return Math.max(.05f, solid / (float) (side * side));
        }

        /** Colore del bordo se è uno solo tutto attorno a una forma piena; 0 se il disegno è libero o sfumato. */
        private static int rimColor(Bitmap source, android.graphics.Rect box, float cover) {
            if (cover < .72f || Math.abs(box.width() - box.height()) > Math.max(box.width(), box.height()) * .08f) return 0;
            int rays = 72;
            int[] colors = new int[rays];
            float cx = box.exactCenterX(), cy = box.exactCenterY(), reach = Math.max(box.width(), box.height()) * .72f, inset = Math.max(1.5f, box.width() * .02f);
            long red = 0, green = 0, blue = 0;
            for (int ray = 0; ray < rays; ray++) {
                double angle = Math.PI * 2 * ray / rays;
                float dx = (float) Math.cos(angle), dy = (float) Math.sin(angle), at = reach;
                while (at > 0 && !solidAt(source, cx + dx * at, cy + dy * at)) at -= .5f;
                if (at <= inset) return 0;
                int color = source.getPixel((int) (cx + dx * (at - inset)), (int) (cy + dy * (at - inset)));
                colors[ray] = color;
                red += Color.red(color); green += Color.green(color); blue += Color.blue(color);
            }
            int mean = Color.rgb((int) (red / rays), (int) (green / rays), (int) (blue / rays)), near = 0;
            for (int color : colors) if (Math.abs(Color.red(color) - Color.red(mean)) + Math.abs(Color.green(color) - Color.green(mean)) + Math.abs(Color.blue(color) - Color.blue(mean)) < 66) near++;
            return near >= rays * .92f ? mean : 0;
        }

        private static boolean solidAt(Bitmap source, float x, float y) {
            return x >= 0 && y >= 0 && x < source.getWidth() && y < source.getHeight() && Color.alpha(source.getPixel((int) x, (int) y)) > 220;
        }

        /** Si percorre il bordo della lastra sull'icona: se è quasi tutto colorato, l'icona può coprirla. */
        private static boolean fillsPlate(Bitmap source, android.graphics.Rect box) {
            if (Math.abs(box.width() - box.height()) > Math.max(box.width(), box.height()) * .06f) return false;
            android.graphics.Path outline = new android.graphics.Path();
            RectF inner = new RectF(box);
            inner.inset(box.width() * .035f, box.height() * .035f);
            float radius = inner.width() * RADIUS_DP / SIZE_DP;
            outline.addRoundRect(inner, radius, radius, android.graphics.Path.Direction.CW);
            android.graphics.PathMeasure walk = new android.graphics.PathMeasure(outline, true);
            float[] at = new float[2];
            int solid = 0, steps = 96;
            for (int step = 0; step < steps; step++) {
                walk.getPosTan(walk.getLength() * step / steps, at, null);
                int x = Math.max(0, Math.min(source.getWidth() - 1, (int) at[0])), y = Math.max(0, Math.min(source.getHeight() - 1, (int) at[1]));
                if (Color.alpha(source.getPixel(x, y)) > 200) solid++;
            }
            return solid >= steps * .9f;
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
    private final Icon icon;
    private final Matrix fit = new Matrix();
    private long landedAt, pressedAt;
    private boolean pressed;
    private final RectF box = new RectF();
    private final Runnable next = this::invalidateSelf;

    public AppPlateDrawable(NexusUi ui, String glyph, Icon icon, int state) {
        motion = ui.motion();
        size = ui.dp(SIZE_DP);
        unit = size / (float) SIZE_DP;
        this.state = state;
        this.icon = icon;
        this.glyph = new NexusGlyphDrawable(motion, glyph, state == CLOSED ? Color.rgb(160, 200, 201) : NexusUi.ACCENT, ui.dp(24));
        tint = icon == null ? NexusUi.ACCENT : icon.tint;
        float light = state == CLOSED ? .24f : .38f;
        boolean pale = icon != null && icon.dark;
        plate.setShader(new LinearGradient(0, 0, 0, size, pale ? Color.rgb(226, 242, 241) : mix(Color.rgb(26, 46, 48), tint, light),
            pale ? Color.rgb(176, 206, 205) : mix(Color.rgb(15, 31, 33), tint, light * .6f), Shader.TileMode.CLAMP));
        if (icon == null) picture = null;
        else {
            picture = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            BitmapShader shader = new BitmapShader(icon.bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            float side = side();
            fit.setRectToRect(new RectF(icon.content), new RectF(0, 0, side, side), Matrix.ScaleToFit.CENTER);
            if (icon.full) { shader.setLocalMatrix(fit); picture.setShader(shader); }
        }
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeCap(Paint.Cap.ROUND);
        setBounds(0, 0, size, size);
    }

    private float side() {
        if (icon == null) return glyph.getIntrinsicWidth();
        if (icon.full) return size - 2 * unit;
        return unit * Math.max(ICON_MIN_DP, Math.min(ICON_MAX_DP, ICON_DP * (float) Math.sqrt(.92f / icon.cover)));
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
        float radius = RADIUS_DP * unit;
        box.set(unit, unit, size - unit, size - unit);
        canvas.drawRoundRect(box, radius, radius, plate);
        edge.setStrokeWidth(unit);
        edge.setColor(state == OPEN ? Color.argb(150, Color.red(tint), Color.green(tint), Color.blue(tint)) : Color.argb(38, 255, 255, 255));
        boolean full = picture != null && icon.full;
        if (!full) canvas.drawRoundRect(box, radius, radius, edge);
        if (state == WAITING) {
            boolean moving = isVisible() && motion.enabled();
            float turn = moving ? (SystemClock.uptimeMillis() % (long) TURN_MS) / TURN_MS : .75f;
            edge.setStrokeWidth(2 * unit);
            edge.setColor(NexusUi.ACCENT);
            box.inset(3 * unit, 3 * unit);
            canvas.drawArc(box, turn * 360f, 84, false, edge);
            if (moving) scheduleSelf(next, SystemClock.uptimeMillis() + 16);
        }
        float side = side(), inset = (size - side) / 2f, scale = scale(SystemClock.uptimeMillis());
        canvas.translate(inset, inset);
        canvas.scale(scale, scale, side / 2f, side / 2f);
        if (picture == null) glyph.draw(canvas);
        else if (full) {
            box.set(0, 0, side, side);
            canvas.drawRoundRect(box, radius - unit, radius - unit, picture);
            if (state != WAITING) canvas.drawRoundRect(box, radius - unit, radius - unit, edge);
        } else {
            canvas.clipRect(0, 0, side, side);
            canvas.drawBitmap(icon.bitmap, fit, picture);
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
