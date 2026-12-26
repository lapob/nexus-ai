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
 * Nucleo della scena d'ingresso: sfera di grani che respira come il core web/desktop, dentro una sola orbita.
 * È sempre lo stesso nucleo: gli stati ne cambiano tinta, energia e vita ({@link #setMood}) con una convergenza
 * morbida. L'orbita si riempie fino al prossimo controllo, oppure porta un arco che gira mentre si aspetta. All'avvio
 * si compone nel segno di Control: tre tratti e, quando il PC risponde, il corpo luminoso verso cui i grani si protendono.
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
    private static final float BIRTH_S = 1.15f, BIRTH_SPREAD = .4f;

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
    private float toneMix = 1f, life = 1f, lifeTarget = 1f, sweep, travel;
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
    public void setOrbit(boolean shown) { orbit = shown; }

    /** Il nucleo si forma adesso: i grani arrivano da fuori e si raccolgono, poi l'orbita gli si chiude attorno. */
    public void awaken() {
        born = motion.enabled() ? 0f : 1f;
        facing = 1f;
        java.util.Arrays.fill(stepLit, 0f);
        wake();
    }

    private int steps, stepsDone;
    private final float[] stepLit = new float[4];
    private float leanX, leanY, leanToX, leanToY;
    /** Quanto la sfera guarda di fronte: 1 è il fiore di grani del segno, 0 il nucleo che gira. */
    private float facing;

    /** L'orbita diventa un percorso a tratti: pieni quelli fatti, vivo quello in corso. Con {@code total} 0 torna intera. */
    public void setSteps(int done, int total) {
        // Un percorso che ricomincia parte vuoto: i tratti di prima non si sfilano davanti agli occhi.
        if (done < stepsDone) java.util.Arrays.fill(stepLit, 0f);
        stepsDone = done;
        steps = Math.min(stepLit.length, total);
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

    /** L'orbita si riempie da un istante all'altro (uptime); con 0 porta l'arco d'attesa. */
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
    void setCharge(float value) {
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
        float faceTo = steps > 0 ? 1f : 0f;
        facing += (faceTo - facing) * (moving ? 1f - (float) Math.exp(-4.5f * dt) : 1f);
        if (Math.abs(faceTo - facing) < .004f) facing = faceTo;
        float tiltCos = (float) Math.cos(facing * Math.PI / 2), tiltSin = (float) Math.sin(facing * Math.PI / 2), reach = steps > 0 ? .3f * stepLit[steps - 1] * facing : 0f;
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
                float edge = Math.min(1f, Math.max(0f, ((float) Math.hypot(gx - cx, gy - cy) / half - .2f) / .16f));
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

    /** Una sola orbita: riempimento verso il prossimo controllo o arco d'attesa, mai insieme. */
    private void drawOrbit(Canvas canvas, float cx, float cy, float radius, float seconds, float dt, boolean moving) {
        if (steps > 0 && charge <= .002f) { drawSteps(canvas, cx, cy, radius, seconds, dt, moving); return; }
        long now = SystemClock.uptimeMillis();
        boolean filling = ringUntil > now && ringUntil > ringFrom;
        float ease = 1f - (float) Math.exp(-9f * dt);
        float target = filling ? 360f * (now - ringFrom) / (ringUntil - ringFrom) : 0f;
        sweep += (target - sweep) * (moving ? ease : 1f);
        travel += ((filling ? 0f : 1f) - travel) * (moving ? ease : 1f);
        stroke.setColor(tone);
        stroke.setStrokeWidth(dp(focused ? 2 : 1));
        stroke.setAlpha(Math.round((focused ? 170 : 40) * orbitLight));
        canvas.drawCircle(cx, cy, radius, stroke);
        outerBounds.set(cx - radius, cy - radius, cx + radius, cy + radius);
        stroke.setStrokeWidth(dp(2));
        if (charge > .002f) {
            // Mentre si tiene premuto conta solo la carica: attesa e conto alla rovescia lasciano il posto.
            stroke.setColor(blend(tone, NexusUi.ACCENT, .6f + .4f * charge));
            stroke.setStrokeWidth(dp(2) + dp(2) * charge);
            stroke.setAlpha(Math.round(255 * orbitLight));
            canvas.drawArc(outerBounds, -90f, 360f * charge, false, stroke);
            return;
        }
        if (sweep > 1f) {
            stroke.setAlpha(Math.round((110 + 90 * life) * orbitLight));
            canvas.drawArc(outerBounds, -90f, sweep, false, stroke);
        }
        if (travel > .02f) {
            stroke.setAlpha(Math.round((120 + 100 * life) * travel * orbitLight));
            canvas.drawArc(outerBounds, -90f + seconds * 90f % 360f, 64f, false, stroke);
        }
    }

    private static final float STEP_GAP = 24f, QUARTER = .70710678f;

    private void drawSteps(Canvas canvas, float cx, float cy, float radius, float seconds, float dt, boolean moving) {
        float part = 360f / steps, full = part - STEP_GAP, ease = moving ? 1f - (float) Math.exp(-7f * dt) : 1f;
        outerBounds.set(cx - radius, cy - radius, cx + radius, cy + radius);
        stroke.setColor(tone);
        stroke.setStrokeWidth(Math.max(dp(3), radius * .07f));
        for (int index = 0; index < steps; index++) {
            if (index == steps - 1) { drawBody(canvas, cx + radius * QUARTER, cy - radius * QUARTER, radius, index, seconds, ease, moving); break; }
            // Il primo quarto resta al corpo luminoso, che chiude il giro.
            float from = STEP_GAP / 2f + part * index;
            stepLit[index] += ((index < stepsDone ? 1f : 0f) - stepLit[index]) * ease;
            stroke.setAlpha(Math.round(38 * orbitLight));
            canvas.drawArc(outerBounds, from, full, false, stroke);
            if (stepLit[index] > .01f) {
                stroke.setAlpha(Math.round(235 * orbitLight));
                canvas.drawArc(outerBounds, from, full * stepLit[index], false, stroke);
            }
            if (index != stepsDone) continue;
            // Il tratto in corso: una luce che lo percorre e ricomincia, senza promettere quanto manca.
            float turn = moving ? seconds * .8f % 1f : .5f, tail = full * .45f, head = (full + tail) * turn, start = Math.max(0f, head - tail), stop = Math.min(full, head);
            stroke.setAlpha(Math.round(210 * orbitLight * (float) Math.sin(Math.PI * turn)));
            if (stop > start) canvas.drawArc(outerBounds, from + start, stop - start, false, stroke);
        }
    }

    /** L'ultimo passo non è un tratto ma il PC: una luce tenue che pulsa mentre lo si aspetta e si accende quando c'è. */
    private void drawBody(Canvas canvas, float x, float y, float radius, int index, float seconds, float ease, boolean moving) {
        float lit = stepLit[index] += ((index < stepsDone ? 1f : 0f) - stepLit[index]) * ease;
        float pulse = index == stepsDone && moving ? .5f + .5f * (float) Math.sin(seconds * 5f) : 0f;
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
