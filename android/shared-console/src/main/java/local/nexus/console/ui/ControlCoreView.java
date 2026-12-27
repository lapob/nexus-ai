package local.nexus.console.ui;

import local.nexus.motion.NexusCoreBreath;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;

/**
 * Il segno di Control, vivo: un nucleo di grani che respira come il core web/desktop, la sua orbita in tre tratti e il
 * corpo luminoso, che è il PC: acceso, spento oppure cercato.
 * È sempre lo stesso nucleo: gli stati ne cambiano tinta, energia e vita ({@link #setMood}) con una convergenza
 * morbida. La figura è una in ogni momento: l'orbita si riempie con le tappe dell'avvio, fino al prossimo controllo o col
 * dito che tiene premuto; quando il PC c'è il suo corpo si accende e i grani si protendono verso di lui.
 * Tutto dipende dal tempo reale, mai dal numero di frame; nessuna allocazione in onDraw.
 */
@SuppressLint("ViewConstructor")
public final class ControlCoreView extends NexusCanvasView {
    /** Grani del nucleo che respirano come su web/desktop (sfera di Fibonacci). */
    private static final int GRAIN_CAPACITY = 96;
    private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint grain = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint heart = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float[] grainX = new float[GRAIN_CAPACITY];
    private final float[] grainY = new float[GRAIN_CAPACITY];
    private final float[] grainZ = new float[GRAIN_CAPACITY];
    private final float[] grainSeed = new float[GRAIN_CAPACITY];
    private final float[] grainStagger = new float[GRAIN_CAPACITY];
    private final float[] breathed = new float[3];
    private final RectF outerBounds = new RectF();
    /** Tempo vissuto: rotazioni e respiro dipendono da lui, mai dal numero di frame. A riposo rallenta e si ferma. */
    private float lived, tempo = 1f;
    private boolean restful, asleep, orbit = true;
    /** Nascita (0 grani sparsi, 1 nucleo formato) e presenza dell'orbita, che non compare né sparisce di colpo. */
    private float born = 1f, orbitShown = 1f;
    static final float BIRTH_S = 1.15f, BIRTH_SPREAD = .4f;

    public ControlCoreView(Context context, Motion motion) {
        super(context, motion);
        for (int index = 0; index < GRAIN_CAPACITY; index++) {
            float y = 1f - 2f * (index + .5f) / GRAIN_CAPACITY;
            float ring = (float) Math.sqrt(Math.max(0f, 1f - y * y));
            double turn = index * 2.399963229728653;
            grainX[index] = (float) Math.cos(turn) * ring;
            grainY[index] = y;
            grainZ[index] = (float) Math.sin(turn) * ring;
            grainSeed[index] = ((index * 73) % 97) / 97f;
            // Stesse fasi del core web/desktop (core-render.ts): sfasamento per
            // grano e onda che scompone il guscio dall'alto verso il basso.
            grainStagger[index] = grainSeed[index] * .16f + .04f + (1f - y) * .07f;
        }
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeCap(Paint.Cap.ROUND);
    }

    /** Energie per stato, identiche a ENERGY di web/src/core-render.ts. */
    public static final float ENERGY_IDLE = .15f, ENERGY_LISTENING = .4f, ENERGY_THINKING = .6f,
        ENERGY_RESPONDING = 1f, ENERGY_SPEAKING = .85f, ENERGY_ERROR = .35f;
    private float energy = ENERGY_THINKING, energyTarget = ENERGY_THINKING;
    private int tone = NexusUi.ACCENT, toneFrom = tone, toneTarget = tone;
    private float toneMix = 1f, life = 1f, lifeTarget = 1f;
    private long lastFrame, ringFrom, ringUntil;
    private float hollow, hollowTarget;
    private float charge;
    private boolean focused;
    private final Runnable nextFrame = this::invalidate;
    private final Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
    private int glowTone, glowSize;

    /** Umore: tinta, energia e vita (0 spento, 1 acceso). Animato, converge in circa mezzo secondo. */
    public void setMood(int color, float energyLevel, float lifeLevel, boolean animate) {
        if (color != toneTarget) { toneFrom = tone; toneTarget = color; toneMix = 0f; }
        energyTarget = energyLevel;
        lifeTarget = lifeLevel;
        if (!animate) { tone = color; toneMix = 1f; energy = energyLevel; life = lifeLevel; }
        invalidate();
    }

    /** Può fermarsi quando nessuno tocca lo schermo: non dove l'orbita racconta un'attesa. */
    public void setRestful(boolean value) {
        restful = value;
        if (!value) wake();
    }

    /** Senza orbita, quando attorno c'è già un anello che racconta lo stato: anche il respiro resta raccolto, i grani non ne escono. */
    public void setOrbit(boolean shown) {
        orbit = shown;
        // Prima di essere disegnato nasce già nella sua forma.
        if (lastFrame == 0L && lived == 0f) { orbitShown = facing = shown ? 1f : 0f; }
    }

    /** Il nucleo si forma adesso: i grani arrivano da fuori e si raccolgono, poi l'orbita gli si chiude attorno. */
    public void awaken() {
        born = motion.enabled() ? 0f : 1f;
        facing = orbit ? 1f : 0f;
        java.util.Arrays.fill(stepLit, 0f);
        wake();
    }

    /** Il corpo luminoso: PC spento o lontano, presente, cercato in questo momento. */
    public static final int PC_DARK = 0, PC_LIT = 1, PC_SOUGHT = 2;
    static final int ARCS = 3;
    private int steps, stepsDone, pc = PC_LIT;
    private final float[] stepLit = new float[ARCS + 1];
    private float leanX, leanY, leanToX, leanToY;
    /** Quanto la sfera guarda di fronte: 1 è il fiore di grani del segno, 0 il nucleo che gira. */
    private float facing = 1f;

    /** Che ne è del PC, quando non sono le tappe dell'avvio a dirlo. */
    public void setPc(int state) {
        pc = state;
        invalidate();
    }

    /** Le tappe dell'avvio: pieni i tratti fatti, vivo quello in corso, per ultimo il PC. Con {@code total} 0 l'orbita torna libera. */
    public void setSteps(int done, int total) {
        // Un percorso che ricomincia parte vuoto: i tratti di prima non si sfilano davanti agli occhi.
        if (done < stepsDone) java.util.Arrays.fill(stepLit, 0f);
        stepsDone = done;
        steps = total;
        invalidate();
    }

    /** I grani pendono da una parte, come attirati: direzione e forza tra -1 e 1. */
    public void lean(float x, float y) {
        leanToX = x;
        leanToY = y;
        wake();
    }

    private void wake() {
        asleep = false;
        lastFrame = 0L;
        invalidate();
    }

    /** L'orbita si riempie da un istante all'altro (uptime); con 0 resta piena, o la percorre una luce se si cerca il PC. */
    public void setRing(long from, long until) {
        ringFrom = from;
        ringUntil = until;
        invalidate();
    }

    /** Il centro si apre per ospitare il segno del comando o i secondi che mancano. */
    public void setHollow(boolean open, boolean animate) {
        hollowTarget = open ? 1f : 0f;
        if (!animate) hollow = hollowTarget;
        invalidate();
    }

    /** Pressione prolungata: l'orbita si carica da 0 a 1 e, lasciata a metà, si scarica da dove era. */
    public void setCharge(float value) {
        charge = value;
        invalidate();
    }

    /** Fuoco da tastiera sull'emblema: si accende l'orbita, nessun riquadro. */
    public void setHighlighted(boolean value) {
        focused = value;
        invalidate();
    }

    public static int blend(int from, int to, float amount) {
        return Color.rgb(
            Math.round(Color.red(from) + (Color.red(to) - Color.red(from)) * amount),
            Math.round(Color.green(from) + (Color.green(to) - Color.green(from)) * amount),
            Math.round(Color.blue(from) + (Color.blue(to) - Color.blue(from)) * amount));
    }

    /**
     * Dissolvenza radiale come nel core web (smoothstep verso il bordo), tarata
     * sul nucleo di Control che occupa più superficie: la luce arriva a zero
     * esattamente sul bordo della vista, quindi nessun grano viene tagliato.
     */
    private static float radialFade(float distance, float half) {
        float t = Math.min(1f, Math.max(0f, (distance / half - .72f) / (1f - .72f)));
        return 1f - t * t * (3f - 2f * t);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        boolean moving = motion.enabled() && isAttachedToWindow();
        boolean lowBudget = motion.lowBudget();
        // Tempo reale: a 120 Hz il nucleo non gira piu veloce che a 60 Hz.
        // Con animazioni ridotte resta la forma composta, ferma e leggibile.
        long now = SystemClock.uptimeMillis();
        // Convergenza dell'energia indipendente dalla frequenza: 0,04 per frame a 60 Hz sul web.
        float dt = lastFrame == 0L ? 0f : Math.min(.25f, (now - lastFrame) / 1000f);
        lastFrame = now;
        boolean calm = restful && motion.resting() && ringUntil <= now;
        tempo += ((calm ? 0f : 1f) - tempo) * (1f - (float) Math.exp(-1.8f * dt));
        lived += dt * tempo;
        float seconds = moving ? lived : 0f;
        energy += (energyTarget - energy) * (moving ? 1f - (float) Math.exp(-2.45f * dt) : 1f);
        hollow += (hollowTarget - hollow) * (moving ? 1f - (float) Math.exp(-7f * dt) : 1f);
        life += (lifeTarget - life) * (moving ? 1f - (float) Math.exp(-5f * dt) : 1f);
        float follow = moving ? 1f - (float) Math.exp(-10f * dt) : 1f;
        leanX += (leanToX - leanX) * follow;
        leanY += (leanToY - leanY) * follow;
        // Il primo fotogramma di un avvio può durare: la nascita non lo salta.
        if (born < 1f) born = moving ? Math.min(1f, born + Math.min(dt, .034f) / BIRTH_S) : 1f;
        orbitShown += ((orbit ? 1f : 0f) - orbitShown) * follow;
        float faceTo = orbit ? 1f : 0f;
        facing += (faceTo - facing) * (moving ? 1f - (float) Math.exp(-4.5f * dt) : 1f);
        if (Math.abs(faceTo - facing) < .004f) facing = faceTo;
        float tiltCos = (float) Math.cos(facing * Math.PI / 2), tiltSin = (float) Math.sin(facing * Math.PI / 2), reach = .3f * stepLit[ARCS] * facing * (1f - .9f * hollow);
        boolean leaning = Math.abs(leanToX - leanX) + Math.abs(leanToY - leanY) > .01f;
        if (toneMix < 1f) {
            toneMix = moving ? Math.min(1f, toneMix + dt / .5f) : 1f;
            tone = blend(toneFrom, toneTarget, toneMix);
        }
        heart.setColor(tone);
        grain.setColor(blend(tone, Color.WHITE, .3f));
        // Il respiro entra piano (~3 s) dopo l'avvio, come sul web; fermo con movimento ridotto.
        float ramp = moving ? Math.min(1f, Math.max(0f, (seconds - 1.2f) / 3f)) : 0f;
        float breath = ramp * ramp * (3f - 2f * ramp) * (orbit ? 1f : .16f);
        float zoom = 1f + (NexusCoreBreath.zoom(seconds) - 1f) * breath;
        float cx = getWidth() / 2f, cy = getHeight() / 2f;
        float half = Math.min(getWidth(), getHeight()) / 2f;
        float radius = half * .66f * zoom * (1f - .1f * charge);
        float inhale = moving ? NexusCoreBreath.inhale(seconds) : .5f;
        tintGlow(cx, cy, half);
        glow.setAlpha(Math.round(((26 + 34 * life) * (.85f + .3f * energy) + 90 * charge) * born));
        canvas.save();
        canvas.scale(.94f + inhale * .12f, .94f + inhale * .12f, cx, cy);
        canvas.drawCircle(cx, cy, half * .62f, glow);
        canvas.restore();
        // Il fiore del segno vuole tutti i suoi grani; tornando sfera, dove si risparmia metà si spegne.
        int stride = lowBudget && facing == 0f ? 2 : 1;
        float spin = seconds * (.08f + .22f * energy);
        float spinCos = (float) Math.cos(spin), spinSin = (float) Math.sin(spin);
        for (int at = 0; at < GRAIN_CAPACITY; at += stride) {
            float b = breath * NexusCoreBreath.breath(seconds, grainStagger[at]);
            float wave = moving ? (float) Math.sin(seconds * (.6f + energy * 1.4f) + grainSeed[at] * 6.2831f + grainY[at] * 4f) : 0f;
            float shell = .62f + .05f * wave * (.4f + energy);
            NexusCoreBreath.breathePoint(breathed, grainX[at] * shell, grainY[at] * shell, grainZ[at] * shell, b, grainSeed[at], seconds);
            float x = breathed[0] * spinCos + breathed[2] * spinSin;
            float z = -breathed[0] * spinSin + breathed[2] * spinCos;
            float lift = Math.abs(b);
            float y = breathed[1];
            float front = 1f, near = 0f;
            if (facing > 0f) {
                float high = y, flat = 1f + (1f / (float) Math.sqrt(1f + Math.max(0f, grainY[at])) - 1f) * facing;
                y = (high * tiltCos - z * tiltSin) * flat;
                z = high * tiltSin + z * tiltCos;
                x *= flat;
                // Di fronte si vede solo la metà rivolta a chi guarda: i grani dietro confonderebbero la spirale.
                front = 1f - facing * (1f - Math.min(1f, Math.max(0f, z * 12f + .5f)));
                float along = (x - y) * QUARTER / shell;
                float drawn = reach * Math.max(0f, along) * Math.max(0f, along) * shell;
                x += QUARTER * drawn;
                y -= QUARTER * drawn;
                near = Math.min(1f, Math.max(0f, .5f + .5f * along));
            }
            // Con un numero o un segno al centro il fiore si apre a corona attorno a lui.
            float crown = hollow * facing;
            if (crown > 0f) {
                float open = 1f + .32f * crown, far = (float) Math.hypot(x, y) * open * radius / half;
                // Respirando si allarga ma non arriva mai all'orbita né al PC.
                if (far > CROWN) open *= 1f + (CROWN + CROWN_ROOM * (1f - (float) Math.exp((CROWN - far) / CROWN_ROOM)) - far) / far * crown;
                x *= open;
                y *= open;
            }
            float depth = .62f + .38f * (z + 1f) * .5f;
            // Chi sta dal lato indicato si allunga di più: la sfera diventa una goccia rivolta al dito.
            float toward = Math.max(0f, x * leanX + y * leanY);
            float gx = cx + (x + leanX * (.08f + .5f * toward)) * radius, gy = cy + (y + leanY * (.08f + .5f * toward)) * radius;
            float gathered = lowBudget && (at & 1) == 1 ? front * facing : front;
            if (born < 1f) {
                float part = Math.min(1f, Math.max(0f, (born - BIRTH_SPREAD * grainSeed[at]) / (1f - BIRTH_SPREAD))), rest = 1f - part;
                float come = 1f - rest * rest * rest;
                gathered *= come;
                float far = 1f + 1.5f * (1f - come), turn = 1.5f * (1f - come), cos = (float) Math.cos(turn) * far, sin = (float) Math.sin(turn) * far;
                float ox = gx - cx, oy = gy - cy;
                gx = cx + ox * cos - oy * sin;
                gy = cy + ox * sin + oy * cos;
            }
            float fade = gathered * radialFade((float) Math.hypot(gx - cx, gy - cy), half);
            if (hollow > .01f) {
                float edge = Math.min(1f, Math.max(0f, ((float) Math.hypot(gx - cx, gy - cy) / half - .2f - .1f * facing) / .16f));
                fade *= 1f - hollow * (1f - edge * edge * (3f - 2f * edge));
            }
            if (fade < .002f) continue;
            float light = (92 + 120 * depth) * (.55f + .45f * energy) / .82f * (.5f + .5f * life) * (1f - .26f * lift) * fade * (1f + .9f * toward);
            float size = dp(1) * (.65f + .75f * depth + (b > 0 ? .45f * lift : 0f)) * (1f + energy * .3f);
            if (facing > 0f) {
                size += (half * .042f * (.62f + .62f * near) - size) * facing;
                light += ((130f + 125f * near) * fade - light) * facing;
                grain.setColor(blend(tone, Color.WHITE, .3f + (.9f * near * near - .3f) * facing));
            }
            grain.setAlpha(Math.max(0, Math.min(255, Math.round(light))));
            canvas.drawCircle(gx, gy, size * (.35f + .65f * fade), grain);
        }
        orbitLight = orbitShown * Math.max(0f, born * 2f - 1f);
        if (orbitLight > .01f) drawOrbit(canvas, cx, cy, half * (.7f + .1f * orbitLight), seconds, dt, moving);
        heart.setAlpha(Math.round((120 + 110 * life) * (1f - hollow) * born * (1f - facing)));
        canvas.drawCircle(cx, cy, dp(4) * (.9f + inhale * .2f), heart);
        if (!moving) return;
        // Mentre reagisce segue lo schermo; quando respira soltanto bastano 60 fotogrammi, e 30 se è un piccolo emblema.
        boolean settled = born >= 1f && Math.abs((orbit ? 1f : 0f) - orbitShown) < .01f && facing == faceTo && !leaning && toneMix >= 1f && Math.abs(energyTarget - energy) < .02f && Math.abs(hollowTarget - hollow) < .01f && Math.abs(lifeTarget - life) < .02f;
        removeCallbacks(nextFrame);
        if (settled && calm && tempo < .015f) {
            if (!asleep) { asleep = true; motion.sleep(this::wake); }
            return;
        }
        if (settled) postOnAnimationDelayed(nextFrame, motion.resting() || getWidth() < dp(96) ? 26L : 10L); else postInvalidateOnAnimation();
    }

    /** Alone sfumato attorno al nucleo: si ricrea solo quando cambia la tinta. */
    private void tintGlow(float cx, float cy, float half) {
        if (tone == glowTone && glowSize == getWidth()) return;
        glowTone = tone;
        glowSize = getWidth();
        glow.setShader(new RadialGradient(cx, cy, half * .62f, tone, tone & 0x00FFFFFF, Shader.TileMode.CLAMP));
    }

    private float orbitLight = 1f;

    /** Corona attorno a un numero o a un segno: dove comincia a frenare e quanto può ancora allargarsi, in mezzi lati. */
    private static final float CROWN = .4f, CROWN_ROOM = .13f;
    static final float STEP_GAP = 24f;
    private static final float QUARTER = .70710678f;

    /** Quanto è pieno un tratto: col dito premuto, col tempo che passa, con le tappe fatte, oppure a riposo. */
    private float arcGoal(int index, float filled) {
        if (filled >= 0f) return Math.min(1f, Math.max(0f, filled * ARCS - index));
        if (steps > 0) return index < stepsDone ? 1f : 0f;
        return pc == PC_SOUGHT ? 0f : 1f;
    }

    /** Tre tratti e il PC: la stessa figura per avvio, attesa, domande e pressione. */
    private void drawOrbit(Canvas canvas, float cx, float cy, float radius, float seconds, float dt, boolean moving) {
        long now = SystemClock.uptimeMillis();
        boolean pressed = charge > .002f, timed = !pressed && ringUntil > now && ringUntil > ringFrom;
        float filled = pressed ? charge : timed ? (now - ringFrom) / (float) (ringUntil - ringFrom) : -1f;
        float part = 360f / (ARCS + 1), full = part - STEP_GAP, ease = !moving ? 1f : pressed ? .5f : 1f - (float) Math.exp(-7f * dt);
        boolean waiting = !pressed && !timed && (steps > 0 || pc == PC_SOUGHT);
        // Senza tappe la luce percorre un tratto dopo l'altro; con le tappe resta su quella in corso.
        float round = moving ? seconds * .4f % 1f * ARCS : .5f;
        int busy = !waiting ? -1 : steps > 0 ? stepsDone : (int) round;
        float turn = steps > 0 ? moving ? seconds * .8f % 1f : .5f : round - (int) round;
        outerBounds.set(cx - radius, cy - radius, cx + radius, cy + radius);
        stroke.setColor(pressed ? blend(tone, NexusUi.ACCENT, .6f + .4f * charge) : tone);
        stroke.setStrokeWidth(Math.max(dp(3), radius * .07f) * (1f + .25f * charge));
        float strength = .45f + .55f * life;
        for (int index = 0; index < ARCS; index++) {
            // Il primo quarto resta al PC, che chiude il giro.
            float from = STEP_GAP / 2f + part * index;
            stepLit[index] += (arcGoal(index, filled) - stepLit[index]) * ease;
            stroke.setAlpha(Math.round((focused ? 150 : 38) * orbitLight));
            canvas.drawArc(outerBounds, from, full, false, stroke);
            if (stepLit[index] > .01f) {
                stroke.setAlpha(Math.round(235 * (pressed ? 1f : strength) * orbitLight));
                canvas.drawArc(outerBounds, from, full * stepLit[index], false, stroke);
            }
            if (index != busy) continue;
            // Una luce che lo percorre e ricomincia, senza promettere quanto manca.
            float tail = full * .45f, head = (full + tail) * turn, start = Math.max(0f, head - tail), stop = Math.min(full, head);
            stroke.setAlpha(Math.round(210 * orbitLight * (float) Math.sin(Math.PI * turn)));
            if (stop > start) canvas.drawArc(outerBounds, from + start, stop - start, false, stroke);
        }
        boolean lit = pressed ? charge > .96f || pc == PC_LIT : steps > 0 ? stepsDone >= steps : pc == PC_LIT;
        drawBody(canvas, cx + radius * QUARTER, cy - radius * QUARTER, radius, lit, !lit && !pressed && (steps > 0 ? stepsDone == steps - 1 : pc == PC_SOUGHT), seconds, ease, moving);
    }

    /** Il PC: spento è un'ombra, cercato pulsa, presente si accende. */
    private void drawBody(Canvas canvas, float x, float y, float radius, boolean on, boolean sought, float seconds, float ease, boolean moving) {
        float lit = stepLit[ARCS] += ((on ? 1f : 0f) - stepLit[ARCS]) * ease;
        float pulse = sought && moving ? .5f + .5f * (float) Math.sin(seconds * 5f) : 0f;
        canvas.save();
        canvas.translate(x, y);
        // Lo stesso alone del nucleo, in piccolo.
        float halo = radius * .42f / (Math.min(getWidth(), getHeight()) / 2f * .62f);
        canvas.scale(halo, halo);
        canvas.translate(-getWidth() / 2f, -getHeight() / 2f);
        glow.setAlpha(Math.round((150 * lit + 50 * pulse * (1f - lit)) * orbitLight));
        canvas.drawCircle(getWidth() / 2f, getHeight() / 2f, Math.min(getWidth(), getHeight()) / 2f * .62f, glow);
        canvas.restore();
        heart.setColor(blend(tone, Color.WHITE, .9f * lit));
        heart.setAlpha(Math.round((46 + 90 * pulse * (1f - lit) + 209 * lit) * orbitLight));
        // Accendendosi cresce un poco oltre misura e si assesta.
        canvas.drawCircle(x, y, radius * (.07f + .085f * lit + .06f * lit * (1f - lit) * 4f), heart);
        heart.setColor(tone);
    }
}
