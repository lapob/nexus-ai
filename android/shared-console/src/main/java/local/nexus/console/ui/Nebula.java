package local.nexus.console.ui;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;

/** La nebulosa dietro al nucleo: due nubi calcolate una volta sola, che poi ruotano una contro l'altra senza costare nulla. */
final class Nebula {
    private static final int SIDE = 160;
    private static final int[] INK = { Color.rgb(34, 190, 205), Color.rgb(62, 84, 232), Color.rgb(132, 74, 226) };
    private static volatile Bitmap[] clouds;
    private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Matrix turn = new Matrix();

    Nebula(Runnable ready) {
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.ADD));
        if (clouds == null) new Thread(() -> { prepare(); ready.run(); }, "nexus-nebula").start();
    }

    static synchronized void prepare() { if (clouds == null) clouds = new Bitmap[] { cloud(3, 0, 1), cloud(41, 1, 2) }; }

    void draw(Canvas canvas, float x, float y, float radius, float seconds, float light) {
        Bitmap[] both = clouds;
        if (both == null) return;
        for (int index = 0; index < both.length; index++) {
            float scale = radius * (index == 0 ? 5.6f : 7.4f) / SIDE * (1f + .04f * (float) Math.sin(seconds * .3f + index));
            turn.setTranslate(-SIDE / 2f, -SIDE / 2f);
            turn.postScale(scale, scale);
            turn.postRotate(seconds * (index == 0 ? 2.6f : -1.7f));
            turn.postTranslate(x, y);
            paint.setAlpha(Math.max(0, Math.min(255, Math.round((index == 0 ? 150 : 190) * light))));
            canvas.drawBitmap(both[index], turn, paint);
        }
    }

    /** Fumo di rumore piegato su sé stesso: filamenti e vuoti, più denso verso il nucleo, spento prima del bordo. */
    private static Bitmap cloud(int seed, int from, int to) {
        int[] pixels = new int[SIDE * SIDE];
        for (int row = 0; row < SIDE; row++) for (int column = 0; column < SIDE; column++) {
            float x = column / (float) SIDE, y = row / (float) SIDE, dx = x * 2f - 1f, dy = y * 2f - 1f;
            float edge = Math.max(0f, 1f - (float) Math.sqrt(dx * dx + dy * dy));
            float bendX = smoke(x * 3f, y * 3f, seed), bendY = smoke(x * 3f + 5.2f, y * 3f + 1.3f, seed);
            float dense = smoke(x * 3.4f + 2.6f * bendX, y * 3.4f + 2.6f * bendY, seed + 9), mixed = Math.max(0f, Math.min(1f, bendX * 2.2f - .6f));
            float light = Math.max(0f, dense * 2.5f - .82f) * edge * edge * (3f - 2f * edge);
            pixels[row * SIDE + column] = ControlCoreView.blend(INK[from], INK[to], mixed) & 0x00FFFFFF | Math.min(255, Math.round(215 * light)) << 24;
        }
        return Bitmap.createBitmap(pixels, SIDE, SIDE, Bitmap.Config.ARGB_8888);
    }

    private static float smoke(float x, float y, int seed) {
        float sum = 0f, weight = .5f;
        for (int octave = 0; octave < 4; octave++) { sum += weight * grain(x, y, seed + octave); x = x * 2.03f + 7.1f; y = y * 2.03f + 3.7f; weight *= .5f; }
        return sum / .9375f;
    }

    private static float grain(float x, float y, int seed) {
        int left = (int) Math.floor(x), top = (int) Math.floor(y);
        float u = x - left, v = y - top;
        u = u * u * (3f - 2f * u);
        v = v * v * (3f - 2f * v);
        float above = dice(left, top, seed) * (1f - u) + dice(left + 1, top, seed) * u, below = dice(left, top + 1, seed) * (1f - u) + dice(left + 1, top + 1, seed) * u;
        return above * (1f - v) + below * v;
    }

    private static float dice(int x, int y, int seed) {
        int mixed = x * 374761393 + y * 668265263 + seed * 144269;
        mixed = (mixed ^ (mixed >>> 13)) * 1274126177;
        return ((mixed ^ (mixed >>> 16)) & 0xFFFF) / 65535f;
    }
}