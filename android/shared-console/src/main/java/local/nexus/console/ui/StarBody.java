package local.nexus.console.ui;

import local.nexus.motion.NexusCoreBreath;

import android.graphics.Color;

/**
 * Il corpo di luce di Jarvis: centinaia di stelle che sono una sfera mentre ascolta e parla, e si aprono in una galassia
 * mentre pensa. È sempre la stessa materia che cambia forma: nasce raccogliendosi e respira come ogni nucleo NexusNXS. I posti si calcolano una volta sola, anche prima di aprire Jarvis.
 */
final class StarBody {
    private static final float TURN = (float) (Math.PI * 2);
    private static final int FLOATS = 6;
    /** La galassia resta dentro l'orbita. */
    private static final float GALAXY = .82f;
    private static final int[] TINT = { Color.WHITE, NexusUi.ACCENT, Color.rgb(96, 150, 255), Color.rgb(150, 128, 255) };
    private static StarBody last;
    private final int count;
    /** Per stella: posto sulla sfera (x, y, z) e nella galassia (raggio, angolo, altezza). */
    private final float[] seat;
    private final byte[] tint;
    private final float[] breathed = new float[3];

    static synchronized StarBody of(int count) { return last != null && last.count == count ? last : (last = new StarBody(count)); }

    private StarBody(int count) {
        this.count = count;
        seat = new float[count * FLOATS];
        tint = new byte[count];
        java.util.Random chance = new java.util.Random(7);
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
        }
    }

    /**
     * @param open  0 sfera, 1 galassia
     * @param voice forza della voce, 0–1
     * @param out   quanto l'onda corre verso fuori (parla) invece di incresparsi (ascolta)
     * @param born  0 stelle sparse, 1 corpo formato
     * @param calm  quanto respira, 0–1
     * @param full  dove il dispositivo fatica una stella su due si spegne piano, da 1 a 0
     */
    void draw(Sparks sparks, float x, float y, float radius, float seconds, float spun, float open, float voice, float out, float light, float dot, float born, float calm, float full) {
        float tilt = .38f + .72f * open, up = (float) Math.cos(tilt), lean = (float) Math.sin(tilt), cos = (float) Math.cos(spun), sin = (float) Math.sin(spun);
        for (int index = 0; index < count; index += full > .01f ? 1 : 2) {
            int at = index * FLOATS;
            float px = seat[at], py = seat[at + 1], pz = seat[at + 2];
            float ripple = (float) Math.sin(py * 5.5f + seconds * 3.1f) * (float) Math.sin(px * 4.5f - seconds * 2.3f) * (1f - out)
                + (float) Math.sin((Math.abs(py) + .4f * pz) * 8f - seconds * 7.5f) * out;
            float swell = 1f + .018f * (float) Math.sin(seconds * 1.3f + py * 3f) + (.05f + .2f * ripple) * voice;
            float seed = (index * 73) % 97 / 97f;
            if (calm > .01f) {
                NexusCoreBreath.breathePoint(breathed, px, py, pz, calm * NexusCoreBreath.breath(seconds, seed * .16f + .04f + (1f - py) * .07f), seed, seconds);
                px = breathed[0];
                py = breathed[1];
                pz = breathed[2];
            }
            px *= swell;
            py *= swell;
            pz *= swell;
            if (open > .002f) {
                float far = seat[at + 3] * GALAXY, angle = seat[at + 4] - seconds * .7f;
                px += ((float) Math.cos(angle) * far - px) * open;
                py += (seat[at + 5] - py) * open;
                pz += ((float) Math.sin(angle) * far - pz) * open;
            }
            float qx = px * cos + pz * sin, qz = pz * cos - px * sin, qy = py * up - qz * lean;
            qz = py * lean + qz * up;
            float near = 1f + .2f * qz, depth = Math.max(0f, Math.min(3f, (qz + 1.1f) / 2.2f * 4f - .5f));
            float sx = qx * near * radius, sy = qy * near * radius, come = 1f;
            if (born < 1f) {
                // Stessa nascita del nucleo di Control: arrivano da fuori, a spirale, ognuna col suo ritardo.
                float rest = 1f - Math.min(1f, Math.max(0f, (born - ControlCoreView.BIRTH_SPREAD * seed) / (1f - ControlCoreView.BIRTH_SPREAD)));
                come = 1f - rest * rest * rest;
                if (come < .004f) continue;
                float away = 1f + 1.5f * (1f - come), turn = 1.5f * (1f - come), turnCos = (float) Math.cos(turn) * away, turnSin = (float) Math.sin(turn) * away, ox = sx;
                sx = ox * turnCos - sy * turnSin;
                sy = ox * turnSin + sy * turnCos;
            }
            sparks.point(x + sx, y + sy, dot * (.4f + .21f * depth), Sparks.ink(TINT[tint[index]], (52 + 62 * depth) * light * come * ((index & 1) == 0 ? 1f : full)));
        }
    }
}