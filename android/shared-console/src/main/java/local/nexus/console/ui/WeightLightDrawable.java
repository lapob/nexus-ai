package local.nexus.console.ui;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;

import local.nexus.motion.NexusMotion;

/** Sotto un nome, un filo di luce lungo quanto le risorse che usa: nasce dal buio e finisce in un punto acceso, come i grafici. Fermo non chiede fotogrammi. */
public final class WeightLightDrawable extends Drawable {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG), point = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix stretch = new Matrix();
    private final Shader light;
    private final Glide length;
    private final float from, tall;
    private float shown;

    /** {@code from}: dove comincia il nome; {@code tall}: altezza del nome col suo filo. */
    public WeightLightDrawable(Motion motion, float from, float tall) {
        this.from = from;
        this.tall = tall;
        int color = NexusUi.ACCENT & 0xffffff;
        light = new LinearGradient(0f, 0f, 1f, 0f, new int[] { color, color | 0x50000000, color | 0xD0000000 }, new float[] { 0f, .45f, 1f }, Shader.TileMode.CLAMP);
        paint.setShader(light);
        length = new Glide(motion, true, .003f, value -> { shown = value; invalidateSelf(); });
    }

    public void setWeight(int percent, boolean smooth) {
        float next = Math.max(0, Math.min(100, percent)) / 100f;
        if (next == length.goal()) return;
        // Un passo piccolo si sposta e basta: ogni secondo, animarlo costerebbe batteria.
        if (smooth && Math.abs(next - shown) >= .04f) { length.to(next, NexusMotion.LEVEL); return; }
        length.place(shown = next);
        invalidateSelf();
    }

    @Override public void draw(Canvas canvas) {
        float thick = tall * .055f, halo = thick * 2.4f, width = (getBounds().width() - from - halo) * shown;
        if (width < 1f) return;
        float left = getBounds().left + from, middle = getBounds().exactCenterY() + tall / 2f - thick;
        stretch.setScale(width, 1f);
        stretch.postTranslate(left, 0f);
        light.setLocalMatrix(stretch);
        canvas.drawRect(left, middle - thick / 2f, left + width, middle + thick / 2f, paint);
        point.setColor(NexusUi.ACCENT & 0xffffff | 0x38000000);
        canvas.drawCircle(left + width, middle, halo, point);
        point.setColor(NexusUi.ACCENT);
        canvas.drawCircle(left + width, middle, thick * 1.15f, point);
    }

    @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); invalidateSelf(); }
    @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); point.setColorFilter(filter); invalidateSelf(); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
}
