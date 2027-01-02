package local.nexus.console.ui;

import local.nexus.motion.NexusCoreBreath;

import android.graphics.Color;

/**
 * Il corpo del nucleo NexusNXS, lo stesso di web, desktop e sito ({@code web/src/nexus-core.ts}, stesse formule): stelle su una
 * sfera, un cuore denso e due bracci di polvere che gli girano attorno. Si increspa ascoltando e parlando, si apre in una galassia
 * mentre pensa. I posti si calcolano una volta sola, anche prima di aprire l’assistente.
 */
final class StarBody {
    /** Colore, forma e luce del corpo in un fotogramma; chi disegna ne tiene uno e lo riscrive. */
    static final class Look {
        /** 0 sfera, 1 galassia; forza della voce, 0–1; quanto l'onda corre verso fuori (parla) invece di entrare (ascolta). */
        float open, voice, out;
        /** Giro compiuto; ampiezza del respiro; luce; 0 stelle sparse, 1 corpo formato. */
        float spun, breath, light = 1f, born = 1f;
        /** Dove il dispositivo fatica una stella su due si spegne piano, da 1 a 0. */
        float full = 1f;
        /** Quanta polvere si vede: nessuna dove attorno c'è già l'orbita con lo stato del PC. */
        float dust = 1f;
        /** Il centro si apre a corona per un numero o un segno; il corpo pende da una parte. */
        float hollow, leanX, leanY;
        /** Oltre questa distanza dal centro le stelle sfumano; 0 senza limite. */
        float limit;
        /** Il cielo attorno al centro, in pixel: da lì vengono le stelle quando il corpo si forma, e lì tornano. */
        float skyLeft, skyTop, skyRight, skyBottom;
        int tone = NexusUi.ACCENT;
        /** Quanto blu e viola si staccano dalla tinta: niente con un avviso rosso o ambra. */
        float cool = 1f;
    }

    private static final float TURN = (float) (Math.PI * 2);
    private static final int FLOATS = 7;
    private static final int BLUE = Color.rgb(77, 128, 255), VIOLET = Color.rgb(153, 107, 255), PALE = Color.rgb(235, 255, 255);
    private static final byte BODY = 0, DUST = 1, HEART = 2;
    private static final java.util.Map<Integer, StarBody> KNOWN = new java.util.HashMap<>();
    private final int count;
    /** Per stella: posto sulla sfera (x, y, z), nella galassia o nel disco (raggio, angolo, altezza) e seme. */
    private final float[] seat;
    private final byte[] kind, tint;
    private final float[] placed = new float[3];
    private final int[] inks = new int[4];

    static synchronized StarBody of(int body, int dust, int heart) {
        return KNOWN.computeIfAbsent(body * 4_096 + dust, key -> new StarBody(body, dust, heart));
    }

    int count() { return count; }

    private StarBody(int body, int dust, int heart) {
        count = body + dust + heart;
        seat = new float[count * FLOATS];
        kind = new byte[count];
        tint = new byte[count];
        for (int index = 0; index < count; index++) {
            if (index < dust) put(index, DUST, index, dust);
            else if (index < dust + body) put(index, BODY, index - dust, body);
            else put(index, HEART, index - dust - body, heart);
        }
    }

    private static double frac(double value) { return value - Math.floor(value); }

    private void put(int slot, byte what, int index, int of) {
        // Il quadrato rompe la trama: con i soli multipli le stelle si metterebbero in fila.
        int first = index % 251, second = index % 241, at = slot * FLOATS;
        double e0 = frac(index * .7548776662), e1 = frac(index * .569840291 + first * first * .0618034), e2 = frac(index * .381966 + second * second * .0437), roll = frac(index * .1414213 + .3);
        double high = 1 - 2 * (index + .5) / of, wide = Math.sqrt(1 - high * high), angle = 2.39996323 * index;
        kind[slot] = what;
        tint[slot] = (byte) (roll < .24 ? 0 : roll < .68 ? 1 : roll < .92 ? 2 : 3);
        seat[at + 6] = (float) e0;
        if (what == DUST) {
            // I due bracci del marchio, che si aprono e si assottigliano; una stella su sei resta sparsa tutt'attorno.
            boolean veil = index % 6 == 0;
            seat[at + 3] = (float) (veil ? 1.2 + .4 * e1 : 1.24 + .42 * e0 + (e1 - .5) * .24 * (1 - .85 * e0));
            seat[at + 4] = (float) (veil ? TURN * e0 : (index % 2) * Math.PI + 2.5 * Math.pow(e0, 1.25) + (e2 - .5) * .34);
            seat[at + 5] = (float) ((e2 - .5) * .03);
            return;
        }
        double shell = what == HEART ? .02 + .3 * e1 * e1 : index % 6 == 0 ? .62 + .3 * e1 : .95 + .07 * e1, far = what == HEART ? shell : .2 + .95 * Math.pow(e1, .9);
        seat[at] = (float) (Math.cos(angle) * wide * shell);
        seat[at + 1] = (float) (high * shell);
        seat[at + 2] = (float) (Math.sin(angle) * wide * shell);
        seat[at + 3] = (float) far;
        // Due bracci a spirale e, tra l'uno e l'altro, un velo di stelle sparse.
        seat[at + 4] = (float) (what == HEART ? angle % TURN : index % 5 == 0 ? TURN * e0 : (index % 2) * Math.PI - 2.2 * Math.log(far / .2) + (e0 + e2 - 1) * .8);
        seat[at + 5] = (float) ((e0 - e2) * .1 * (1.3 - far));
    }

    /** Grandezza del marchio rispetto alla sfera: occupa lo spazio che poi è dei bracci. */
    private static final float MARK = 1.4f;

    /** Il posto di una stella nel marchio: il cuore al centro, le altre metà per braccio. */
    private float markX(int index) { return mark(index, 0); }
    private float markY(int index) { return mark(index, 1); }

    private float mark(int index, int axis) {
        float seed = seat[index * FLOATS + 6];
        if (kind[index] == HEART) return seat[index * FLOATS + axis] * .6f;
        float[] spine = NexusMark.SPINE;
        float way = seed * (spine.length / 4 - 1), part = way - (int) way, across = (float) frac(index * .7320508 + (index % 239) * (index % 239) * .0531) * 2f - 1f;
        int at = (int) way * 4;
        float value = spine[at + axis] + (spine[at + 4 + axis] - spine[at + axis]) * part + (spine[at + 2 + axis] + (spine[at + 6 + axis] - spine[at + 2 + axis]) * part) * across;
        return (index & 1) == 0 ? value : -value;
    }

    private static float clamp(float value) { return Math.max(0f, Math.min(1f, value)); }

    /** Una caduta: parte ferma, accelera verso il centro e frena posandosi. */
    private static float fall(float time) { float left = 1f - time * time; return 1f - left * left; }

    void draw(Sparks sparks, float x, float y, float radius, float seconds, float dot, Look look) {
        float open = look.open, voice = look.voice, out = look.out, tilt = .38f + .72f * open, up = (float) Math.cos(tilt), down = (float) Math.sin(tilt);
        // I bracci si mostrano di faccia, come nel marchio.
        float armTilt = .86f + .24f * open, armUp = (float) Math.cos(armTilt), armDown = (float) Math.sin(armTilt);
        float cos = (float) Math.cos(look.spun), sin = (float) Math.sin(look.spun), lean = .36f * (1f - open), leanCos = (float) Math.cos(lean), leanSin = (float) Math.sin(lean);
        inks[0] = ControlCoreView.blend(look.tone, PALE, .45f + .55f * look.cool);
        inks[1] = look.tone;
        inks[2] = ControlCoreView.blend(look.tone, BLUE, .8f * look.cool);
        inks[3] = ControlCoreView.blend(look.tone, VIOLET, .8f * look.cool);
        float crown = .36f * look.hollow, deepest = Math.max(1f, (float) Math.hypot(Math.max(-look.skyLeft, look.skyRight), Math.max(-look.skyTop, look.skyBottom)));
        for (int index = 0; index < count; index++) {
            // A coppie, non una sì e una no: così restano tutti e due i bracci della galassia.
            boolean spare = (index >> 1 & 1) == 1;
            if (spare && look.full < .01f) continue;
            byte what = kind[index];
            float shown = what == DUST ? look.dust : what == HEART ? 1f - look.hollow : 1f;
            if (shown < .01f) continue;
            int at = index * FLOATS;
            float seed = seat[at + 6], px, py, pz, wave;
            if (what == DUST) {
                // I bracci girano interi, senza arrotolarsi. La voce solleva la polvere e ne muove la luce.
                float ring = seat[at + 3], angle = seat[at + 4] - seconds * .28f;
                wave = (float) Math.sin(ring * 10f + seconds * 7f * (1f - 2f * out)) * voice;
                float far = ring * (1f + .05f * wave), high = seat[at + 5] + .11f * voice * (float) Math.sin(angle * 5f + seconds * 4.2f) * (float) Math.sin(angle * 2f - seconds * 1.7f);
                NexusCoreBreath.breathePoint(placed, (float) Math.cos(angle) * far, high, (float) Math.sin(angle) * far, look.breath < .01f ? 0f : .6f * look.breath * NexusCoreBreath.breath(seconds, seed * .16f + .2f), seed, seconds);
                px = placed[0] * leanCos - placed[1] * leanSin;
                py = placed[0] * leanSin + placed[1] * leanCos;
                pz = placed[2];
            } else {
                float sx = seat[at], sy = seat[at + 1], sz = seat[at + 2];
                float ripple = voice < .004f ? 0f : (float) Math.sin(sy * 5.5f + seconds * 3.1f) * (float) Math.sin(sx * 4.5f - seconds * 2.3f) * (1f - out) + (float) Math.sin((Math.abs(sy) + .4f * sz) * 8f - seconds * 7.5f) * out;
                wave = ripple * voice;
                float swell = 1f + .018f * (float) Math.sin(seconds * 1.3f + sy * 3f) + (.05f + .11f * ripple) * voice;
                NexusCoreBreath.breathePoint(placed, sx, sy, sz, look.breath < .01f ? 0f : look.breath * NexusCoreBreath.breath(seconds, seed * .16f + .04f + (1f - sy) * .07f), seed, seconds);
                sx = placed[0] * swell;
                sy = placed[1] * swell;
                sz = placed[2] * swell;
                if (open > .002f) {
                    float far = seat[at + 3], angle = seat[at + 4] - seconds * .7f;
                    sx += ((float) Math.cos(angle) * far - sx) * open;
                    sy += (seat[at + 5] - sy) * open;
                    sz += ((float) Math.sin(angle) * far - sz) * open;
                }
                px = sx * cos + sz * sin;
                py = sy;
                pz = sz * cos - sx * sin;
            }
            float rise = what == DUST ? armUp : up, fall = what == DUST ? armDown : down, high = py * rise - pz * fall, deep = (py * fall + pz * rise) * (what == DUST ? .3f : 1f), near = 2.2f / (2.2f - .62f * deep), front = clamp(.5f + .5f * deep);
            float gx = px * near, gy = high * near;
            if (crown > 0f) {
                // Il corpo si apre a corona: il centro resta libero e il bordo resta dov'è.
                float flat = gx * gx + gy * gy, wider = (float) Math.sqrt((crown + flat * (1f - crown)) / Math.max(.0004f, flat));
                gx *= wider;
                gy *= wider;
            }
            // Chi sta dal lato indicato si allunga di più: la sfera diventa una goccia rivolta al dito.
            float toward = Math.max(0f, gx * look.leanX + gy * look.leanY), pull = .08f + .5f * toward;
            gx = (gx + look.leanX * pull) * radius;
            gy = (gy + look.leanY * pull) * radius;
            float come = 1f, seen = 1f, landed = 1f;
            if (look.born < 1f) {
                // Sono le stelle del cielo: prima le più vicine, cadono girando tutte nello stesso verso, scrivono il marchio e da lì vanno al loro posto.
                int odd = index % 239, even = index % 251;
                float own = (float) frac(index * .6180339887 + odd * odd * .0437);
                come = fall(clamp((look.born - .46f - .16f * seed) / .38f));
                float skyX = look.skyLeft + (look.skyRight - look.skyLeft) * (float) frac(index * .7548776662 + even * even * .0618034), skyY = look.skyTop + (look.skyBottom - look.skyTop) * own;
                landed = fall(clamp((look.born - .13f * Math.min(1f, (float) Math.sqrt(skyX * skyX + skyY * skyY) / deepest) - .03f * seed) / .32f));
                float size = radius * MARK, fromX = skyX + (markX(index) * size - skyX) * landed, fromY = skyY + (markY(index) * size - skyY) * landed;
                fromX += (gx - fromX) * come;
                fromY += (gy - fromY) * come;
                float turn = 2.1f * landed * (1f - landed) + 1.1f * come * (1f - come), turnCos = (float) Math.cos(turn), turnSin = (float) Math.sin(turn);
                gx = fromX * turnCos - fromY * turnSin;
                gy = fromX * turnSin + fromY * turnCos;
                front += (.85f - front) * (1f - come);
                seen = clamp(look.born / .05f) * (.2f + .3f * seed * seed + (.8f - .3f * seed * seed) * landed);
            }
            if (look.limit > 0f) {
                float past = clamp(((float) Math.sqrt(gx * gx + gy * gy) / look.limit - .72f) / .28f);
                shown *= 1f - past * past * (3f - 2f * past) * landed;
            }
            float light = (what == HEART ? 150f : (what == DUST ? 118f : 58f) + 165f * front) * look.light * shown * seen * (1f + 1.2f * wave + .9f * toward) * (spare ? look.full : 1f);
            sparks.point(x + gx, y + gy, dot * (what == DUST ? .36f + .3f * front : .42f + .58f * front) * (.6f + .4f * landed), Sparks.ink(inks[tint[index]], light));
        }
    }

    /** Con una tinta spenta o calda il blu e il viola stonerebbero. */
    static float cool(int tone) {
        int red = Color.red(tone), green = Color.green(tone), blue = Color.blue(tone), most = Math.max(red, Math.max(green, blue)), least = Math.min(red, Math.min(green, blue));
        return most == 0 ? 0f : clamp(1.7f * (most - least) / most) * (1f - clamp((red - blue) / 170f));
    }
}