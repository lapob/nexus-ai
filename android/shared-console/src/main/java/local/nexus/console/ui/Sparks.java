package local.nexus.console.ui;

import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Shader;
import android.os.Build;

/**
 * Punti e fili di luce, raccolti e consegnati alla scheda grafica in un colpo solo: migliaia di scintille costano quanto
 * una. Nessuna allocazione mentre si disegna; dove Android non sa farlo (prima della 10) si disegnano una per una.
 */
final class Sparks {
    private static final boolean TOGETHER = Build.VERSION.SDK_INT >= 29;
    /** Il bordo sfuma dentro l'immagine: la luce dichiarata arriva fin qui, poi si spegne. */
    private static final int SIDE = 32;
    private static final float SOFT = 1.45f;
    private static final int BENDS = 128;
    private static Bitmap dot;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final float[] corners, grain;
    private final int[] inks;
    private final short[] order;
    private final int most;
    /** Il filo che si sta piegando: x, y e spessore di ogni punto. */
    private final float[] way = new float[BENDS * 3];
    private final int[] lights = new int[BENDS];
    private int bends;
    private int count;
    private Canvas canvas;

    Sparks(int most) {
        this.most = most = Math.min(most, 8_190);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.ADD));
        paint.setStrokeCap(Paint.Cap.ROUND);
        corners = new float[TOGETHER ? most * 8 : 0];
        grain = new float[corners.length];
        inks = new int[TOGETHER ? most * 4 : 0];
        order = new short[TOGETHER ? most * 6 : 0];
        if (!TOGETHER) return;
        paint.setShader(new BitmapShader(dot(), Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
        for (int index = 0, to = 0; index < most; index++) for (int corner : new int[] { 0, 1, 2, 2, 1, 3 }) order[to++] = (short) (index * 4 + corner);
    }

    private static synchronized Bitmap dot() {
        if (dot != null) return dot;
        int[] pixels = new int[SIDE * SIDE];
        for (int row = 0; row < SIDE; row++) for (int column = 0; column < SIDE; column++) {
            float far = (float) Math.hypot(column + .5f - SIDE / 2f, row + .5f - SIDE / 2f) / (SIDE / 2f - 1f), fall = Math.max(0f, Math.min(1f, (1f - far) / .55f));
            pixels[row * SIDE + column] = Color.argb(Math.round(255 * fall * fall * (3f - 2f * fall)), 255, 255, 255);
        }
        dot = Bitmap.createBitmap(pixels, SIDE, SIDE, Bitmap.Config.ARGB_8888);
        // Rimpicciolita su un filo di pochi pixel resta morbida invece di seghettarsi.
        dot.setHasMipMap(true);
        return dot;
    }

    void begin(Canvas target) { canvas = target; count = 0; }

    static int ink(int color, float alpha) { return color & 0x00FFFFFF | Math.max(0, Math.min(255, Math.round(alpha))) << 24; }

    void point(float x, float y, float radius, int ink) {
        if (ink >>> 24 == 0) return;
        if (!TOGETHER) { paint.setColor(ink); canvas.drawCircle(x, y, radius, paint); return; }
        if (count == most) end();
        float reach = radius * SOFT;
        seat(x - reach, y - reach, x + reach, y - reach, x - reach, y + reach, x + reach, y + reach, 0f, ink, ink);
    }

    /** Un tratto che può cambiare luce da un capo all'altro. */
    void thread(float fromX, float fromY, float toX, float toY, float wide, int from, int to) {
        if ((from | to) >>> 24 == 0) return;
        if (!TOGETHER) { paint.setColor(from); paint.setStrokeWidth(wide); canvas.drawLine(fromX, fromY, toX, toY, paint); return; }
        float dx = toX - fromX, dy = toY - fromY, length = (float) Math.sqrt(dx * dx + dy * dy);
        if (length < .01f) return;
        if (count == most) end();
        float reach = wide * .5f * SOFT / length, nx = -dy * reach, ny = dx * reach;
        seat(fromX + nx, fromY + ny, toX + nx, toY + ny, fromX - nx, fromY - ny, toX - nx, toY - ny, SIDE / 2f, from, to);
    }

    /** Aggiunge un punto al filo; {@link #strand} lo disegna. */
    void bend(float x, float y, float wide, int ink) {
        if (bends == BENDS) return;
        way[bends * 3] = x;
        way[bends * 3 + 1] = y;
        way[bends * 3 + 2] = wide;
        lights[bends++] = ink;
    }

    /** Il filo intero come un nastro: ogni tratto finisce esattamente dove comincia il seguente, senza giunture. */
    void strand(boolean closed) {
        int last = bends - 1, turns = closed ? bends : last;
        float leftX = 0f, leftY = 0f, rightX = 0f, rightY = 0f;
        for (int step = 0; step <= turns && last > 0; step++) {
            int here = step % bends, from = closed ? (here + last) % bends : Math.max(0, here - 1), to = closed ? (here + 1) % bends : Math.min(last, here + 1);
            float x = way[here * 3], y = way[here * 3 + 1], dx = way[to * 3] - way[from * 3], dy = way[to * 3 + 1] - way[from * 3 + 1];
            float reach = way[here * 3 + 2] * .5f * SOFT / Math.max(.01f, (float) Math.sqrt(dx * dx + dy * dy)), nx = -dy * reach, ny = dx * reach;
            int before = lights[(here + last) % bends];
            if (step > 0 && (before | lights[here]) >>> 24 != 0) {
                if (TOGETHER) {
                    if (count == most) end();
                    seat(leftX, leftY, x + nx, y + ny, rightX, rightY, x - nx, y - ny, SIDE / 2f, before, lights[here]);
                } else {
                    paint.setColor(lights[here]);
                    paint.setStrokeWidth(way[here * 3 + 2]);
                    canvas.drawLine(way[(here + last) % bends * 3], way[(here + last) % bends * 3 + 1], x, y, paint);
                }
            }
            leftX = x + nx; leftY = y + ny; rightX = x - nx; rightY = y - ny;
        }
        bends = 0;
    }

    /** {@code middle}: colonna dell'immagine da stirare lungo il tratto; 0 per un punto intero. */
    private void seat(float ax, float ay, float bx, float by, float cx, float cy, float dx, float dy, float middle, int from, int to) {
        int at = count * 8, ink = count * 4;
        corners[at] = ax; corners[at + 1] = ay; corners[at + 2] = bx; corners[at + 3] = by;
        corners[at + 4] = cx; corners[at + 5] = cy; corners[at + 6] = dx; corners[at + 7] = dy;
        float left = middle, right = middle > 0f ? middle : SIDE;
        grain[at] = left; grain[at + 1] = 0f; grain[at + 2] = right; grain[at + 3] = 0f;
        grain[at + 4] = left; grain[at + 5] = SIDE; grain[at + 6] = right; grain[at + 7] = SIDE;
        inks[ink] = inks[ink + 2] = from;
        inks[ink + 1] = inks[ink + 3] = to;
        count++;
    }

    void end() {
        if (count == 0) return;
        canvas.drawVertices(Canvas.VertexMode.TRIANGLES, count * 8, corners, 0, grain, 0, inks, 0, order, 0, count * 6, paint);
        count = 0;
    }
}
