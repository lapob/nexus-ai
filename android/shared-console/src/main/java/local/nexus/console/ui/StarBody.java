package local.nexus.console.ui;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;

import java.util.Arrays;

/**
 * Il corpo di luce di Jarvis: centinaia di stelle che sono una sfera mentre ascolta e parla, e si aprono in una galassia
 * mentre pensa. È sempre la stessa materia che cambia forma. Nessuna allocazione mentre si disegna.
 */
final class StarBody {
    private static final float TURN = (float) (Math.PI * 2);
    private static final int TINTS = 4, DEPTHS = 4, FLOATS = 6;
    private static final int[] TINT = { Color.WHITE, NexusUi.ACCENT, Color.rgb(96, 150, 255), Color.rgb(150, 128, 255) };
    private final int count;
    /** Per stella: posto sulla sfera (x, y, z) e nella galassia (raggio, angolo, altezza). */
    private final float[] seat;
    private final byte[] tint;
    private final float[][] points = new float[TINTS * DEPTHS][];
    private final int[] filled = new int[TINTS * DEPTHS];
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

    StarBody(int count) {
        this.count = count;
        seat = new float[count * FLOATS];
        tint = new byte[count];
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.ADD));
        java.util.Random chance = new java.util.Random(7);
        int[] each = new int[TINTS];
        for (int index = 0; index < count; index++) {
            int at = index * FLOATS;
            float high = 1f - 2f * (index + .5f) / count, wide = (float) Math.sqrt(1f - high * high), angle = index * 2.39996323f;
            // Quasi tutte sul guscio, qualcuna dentro: la sfera ha una pelle e una profondità.
            float shell = index % 6 == 0 ? .62f + .3f * chance.nextFloat() : .95f + .07f * chance.nextFloat();
            seat[at] = (float) Math.cos(angle) * wide * shell;
            seat[at + 1] = high * shell;
            seat[at + 2] = (float) Math.sin(angle) * wide * shell;
            float far = .26f + 1.12f * (float) Math.pow(chance.nextFloat(), .9);
            seat[at + 3] = far;
            // Due bracci a spirale e, tra l'uno e l'altro, un velo di stelle sparse.
            seat[at + 4] = index % 5 == 0 ? TURN * chance.nextFloat() : (index % 2) * TURN / 2f - 2.5f * (float) Math.log(far / .26f) + (float) chance.nextGaussian() * .27f;
            seat[at + 5] = (float) chance.nextGaussian() * .055f * (1.7f - far);
            int roll = chance.nextInt(100);
            tint[index] = (byte) (roll < 24 ? 0 : roll < 68 ? 1 : roll < 92 ? 2 : 3);
            each[tint[index]]++;
        }
        for (int bucket = 0; bucket < points.length; bucket++) points[bucket] = new float[each[bucket / DEPTHS] * 2];
    }

    /**
     * @param open  0 sfera, 1 galassia
     * @param voice forza della voce, 0–1
     * @param out   quanto l'onda corre verso fuori (parla) invece di incresparsi (ascolta)
     */
    void draw(Canvas canvas, float x, float y, float radius, float seconds, float spun, float open, float voice, float out, float light, float dot, int step) {
        Arrays.fill(filled, 0);
        float tilt = .38f + .72f * open, up = (float) Math.cos(tilt), lean = (float) Math.sin(tilt), cos = (float) Math.cos(spun), sin = (float) Math.sin(spun);
        for (int index = 0; index < count; index += step) {
            int at = index * FLOATS;
            float px = seat[at], py = seat[at + 1], pz = seat[at + 2];
            float ripple = (float) Math.sin(py * 5.5f + seconds * 3.1f) * (float) Math.sin(px * 4.5f - seconds * 2.3f) * (1f - out)
                + (float) Math.sin((Math.abs(py) + .4f * pz) * 8f - seconds * 7.5f) * out;
            float swell = 1f + .018f * (float) Math.sin(seconds * 1.3f + py * 3f) + (.05f + .2f * ripple) * voice;
            px *= swell;
            py *= swell;
            pz *= swell;
            if (open > .002f) {
                float far = seat[at + 3], angle = seat[at + 4] - seconds * .7f;
                px += ((float) Math.cos(angle) * far - px) * open;
                py += (seat[at + 5] - py) * open;
                pz += ((float) Math.sin(angle) * far - pz) * open;
            }
            float qx = px * cos + pz * sin, qz = pz * cos - px * sin, qy = py * up - qz * lean;
            qz = py * lean + qz * up;
            float near = 1f + .2f * qz;
            int depth = Math.max(0, Math.min(DEPTHS - 1, (int) ((qz + 1.1f) / 2.2f * DEPTHS))), bucket = tint[index] * DEPTHS + depth, slot = filled[bucket];
            points[bucket][slot] = x + qx * near * radius;
            points[bucket][slot + 1] = y + qy * near * radius;
            filled[bucket] = slot + 2;
        }
        for (int bucket = 0; bucket < points.length; bucket++) {
            if (filled[bucket] == 0) continue;
            int depth = bucket % DEPTHS;
            paint.setColor(TINT[bucket / DEPTHS]);
            paint.setAlpha(Math.max(0, Math.min(255, Math.round((52 + 62 * depth) * light))));
            paint.setStrokeWidth(dot * (.8f + .42f * depth));
            canvas.drawPoints(points[bucket], 0, filled[bucket], paint);
        }
    }
}