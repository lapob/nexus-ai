package local.nexus.console.ui;

import local.nexus.motion.NexusCoreBreath;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.SystemClock;

import java.util.ArrayList;
import java.util.List;

/**
 * Il nucleo di Jarvis nel suo cosmo: lo stesso segno di Control fatto di stelle. Si compone allo stesso modo, i grani si
 * raccolgono e poi l'orbita gli si chiude attorno; il corpo luminoso è il PC. È sfera quando ascolta e parla, galassia
 * quando pensa; l'orbita segue la voce, gira finché lavora, e ogni cosa da fare vi sta sopra come un segno che, fatto, rientra. Tutta la luce parte in un colpo solo
 * ({@link Sparks}); tutto dipende dal tempo reale e a riposo rallenta e si ferma.
 */
@SuppressLint("ViewConstructor")
public final class CosmosView extends NexusCanvasView {
    public static final int REST = 0, LISTENING = 1, THINKING = 2, SPEAKING = 3;

    private static final int STARS = 150, ARC = 30, CAP = 5;
    private static final float TURN = (float) (Math.PI * 2), LAND_S = .55f, ORBIT = 1.25f, LEAVE_S = .34f, FIRST = .07f;
    /** Dove l'orbita lascia il posto al PC: in alto a destra, come nel segno. */
    private static final float PC_ANGLE = -TURN / 8f;
    private final Paint star = new Paint(Paint.ANTI_ALIAS_FLAG), halo = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Nebula nebula = new Nebula(this::postInvalidate);
    private final boolean small;
    private final StarBody body;
    private final Sparks sparks;
    private final float[] along = new float[STARS], bearing = new float[STARS], weight = new float[STARS];
    private final List<Moon> moons = new ArrayList<>();
    private final Runnable next = this::invalidate;
    private float x, y, radius, presence = 1f, level, voiced;
    private int state = REST;
    /** Corrente delle stelle (verso fuori se positiva), quanto si sente la voce e quanto si lavora. */
    private float stream = .02f, labour, tempo = 1f, seconds, flash;
    private long last;
    private boolean asleep;
    /** Quanto è galassia, quanto parla e di quanto ha girato il corpo di luce. */
    private float open, out, spun, full = 1f;
    /** Nascita, e verso dove va: 1 si raccoglie, 0 si disperde. */
    private float born, bornGoal = 1f;
    /** Di quanto è girata l'orbita, a che passo, e il giro intero che la riporta a casa. */
    private float turned, pace, home;
    private float lit, sizeNow, light = .72f;
    private int pc = ControlCoreView.PC_SOUGHT;

    /** Una cosa da fare: gira attorno al nucleo finché non è fatta. */
    private static final class Moon {
        final NexusGlyphDrawable glyph;
        float shown, landed = -1f;
        Moon(NexusGlyphDrawable glyph) { this.glyph = glyph; }
    }

    private static boolean small(Context context) { return context.getResources().getConfiguration().smallestScreenWidthDp < 300; }
    private static int size(boolean small) { return small ? 680 : 1_300; }

    /** Tutto ciò che si calcola una volta sola, pronto prima che Jarvis si apra. Da chiamare fuori dal thread dello schermo. */
    public static void prepare(Context context) {
        StarBody.of(size(small(context)));
        Nebula.prepare();
    }

    public CosmosView(Context context, Motion motion) {
        super(context, motion);
        small = small(context);
        body = StarBody.of(size(small));
        sparks = new Sparks(size(small) + STARS * 2 + (ARC + CAP * 2 + 1) * ControlCoreView.ARCS * 3 + 4);
        halo.setShader(new RadialGradient(0f, 0f, 1f, NexusUi.ACCENT, NexusUi.ACCENT & 0x00FFFFFF, Shader.TileMode.CLAMP));
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeCap(Paint.Cap.ROUND);
        java.util.Random chance = new java.util.Random(11);
        for (int index = 0; index < STARS; index++) {
            along[index] = chance.nextFloat();
            bearing[index] = TURN * chance.nextFloat();
            weight[index] = chance.nextFloat();
        }
    }

    // #region Stato

    /** Dove sta il nucleo e quanto è grande. */
    public void place(float centreX, float centreY, float coreRadius, float shown) {
        boolean hidden = presence <= .01f;
        x = centreX;
        y = centreY;
        radius = coreRadius;
        presence = shown;
        if (!motion.enabled() || asleep || hidden) invalidate();
    }

    /** Il nucleo si forma adesso. */
    public void awaken() {
        born = motion.enabled() ? FIRST : 1f;
        bornGoal = 1f;
        lit = turned = pace = 0f;
        wake();
    }

    /** L'orbita si apre e i grani tornano da dove erano venuti. */
    public void scatter() { bornGoal = 0f; wake(); }

    /** Il gesto Indietro comincia a scomporlo sotto il dito; {@link #gather} lo ricompone. */
    public void pull(float progress) { born = bornGoal = 1f - .4f * progress; wake(); }

    public void gather() { bornGoal = 1f; wake(); }

    /** Il PC: cercato, presente o lontano ({@link ControlCoreView#PC_LIT} e gli altri). */
    public void setPc(int value) { pc = value; wake(); }

    /** Lo spazio delle parole: lì nessuna stella passa davanti a ciò che si legge. */
    public void clear(float left, float top, float right, float bottom, float amount) {
        words.set(left, top, right, bottom);
        hidden = amount;
    }

    private final android.graphics.RectF words = new android.graphics.RectF();
    private float hidden;

    private float open(float starX, float starY) {
        if (hidden <= 0f) return 1f;
        float away = Math.max(Math.max(words.left - starX, starX - words.right), Math.max(words.top - starY, starY - words.bottom));
        return 1f - hidden * (1f - Math.max(0f, Math.min(1f, away / (radius * .3f))));
    }

    public void show(int value) {
        state = value;
        wake();
    }

    public void setLevel(float value) { level = value; }

    /** Le cose da fare adesso, una per segno. */
    public void work(List<String> glyphs) {
        moons.clear();
        for (String glyph : glyphs) moons.add(new Moon(new NexusGlyphDrawable(motion, glyph, ControlCoreView.blend(NexusUi.ACCENT, Color.WHITE, .5f), Math.round(Math.max(dp(18), radius * .3f)))));
        wake();
    }

    /** Fatta: il suo segno rientra nel nucleo. */
    public void land(int index) {
        if (index < moons.size() && moons.get(index).landed < 0f) moons.get(index).landed = 0f;
        wake();
    }

    public void release() {
        for (int index = 0; index < moons.size(); index++) land(index);
    }

    private void wake() {
        if (asleep) { asleep = false; last = 0L; }
        invalidate();
    }

    // #endregion

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (radius <= 0f || presence <= .01f) { last = 0L; if (motion.enabled() && presence > 0f) postInvalidateOnAnimation(); return; }
        boolean moving = motion.enabled() && isAttachedToWindow(), calm = state == REST && motion.resting() && moons.isEmpty() && born == bornGoal && pace == 0f;
        long now = SystemClock.uptimeMillis();
        float dt = last == 0L ? 0f : Math.min(.05f, (now - last) / 1000f);
        last = now;
        tempo = near(tempo, calm ? 0f : 1f, 1.8f, dt);
        seconds += dt * tempo;
        float passed = dt;
        // Senza animazioni ogni cosa è subito al suo posto.
        if (!moving) { dt = 10f; born = bornGoal; }
        else if (born < bornGoal) born = Math.min(bornGoal, born + Math.min(dt, .034f) / ControlCoreView.BIRTH_S);
        else if (born > bornGoal) born = Math.max(bornGoal, born - dt / LEAVE_S);
        stream = near(stream, state == THINKING ? -.42f : state == SPEAKING ? .3f + .5f * voiced : state == LISTENING ? -.05f - .35f * voiced : .02f, 2.6f, dt);
        voiced += (level - voiced) * (1f - (float) Math.exp((level > voiced ? -22f : -7f) * dt));
        labour = near(labour, state == THINKING || !moons.isEmpty() ? 1f : 0f, 4f, dt);
        flash = near(flash, 0f, 4.5f, dt);

        full = near(full, motion.lowBudget() ? 0f : 1f, 1.6f, dt);
        open = near(open, state == THINKING ? 1f : 0f, state == THINKING ? 2.6f : 3.6f, dt);
        out = near(out, state == SPEAKING ? 1f : 0f, 4f, dt);
        light = near(light, state == REST ? .72f : 1f, 4f, dt);
        lit = near(lit, pc == ControlCoreView.PC_LIT && born > .9f ? 1f : 0f, 7f, dt);
        revolve(passed);
        spun += passed * tempo * (.2f + .5f * voiced + .35f * labour);
        // Il respiro entra piano a nucleo formato, e lascia il posto alla voce e al lavoro.
        float ramp = moving ? Math.min(1f, Math.max(0f, (seconds - 1.2f) / 3f)) : 0f, breath = ramp * ramp * (3f - 2f * ramp) * (1f - .8f * Math.min(1f, voiced * 2f)) * (1f - open);
        float inhale = NexusCoreBreath.inhale(seconds), size = sizeNow = radius * (1f + .05f * voiced) * (1f + (NexusCoreBreath.zoom(seconds) - 1f) * .4f * breath);
        nebula.draw(canvas, x, y, radius, seconds, (.54f + .2f * labour + .45f * voiced) * presence * born);
        float ring = Math.max(0f, born * 2f - 1f), orbit = size * ORBIT * (.875f + .125f * ring);
        drawPcHalo(canvas, orbit, ring);
        sparks.begin(canvas);
        drawStars(passed * tempo);
        body.draw(sparks, x, y, size * .94f, seconds, spun, open, voiced, out, light * presence, dp(1) * (small ? 1.3f : 1.45f), born, .45f * breath, full);
        sparks.point(x, y, dp(small ? 2 : 4) * (.9f + .2f * inhale + .5f * voiced), Sparks.ink(HEART, 230 * light * born * presence));
        if (ring > .01f) drawOrbit(orbit, ring);
        sparks.end();
        drawMoons(canvas, passed, orbit);

        if (!moving) return;
        removeCallbacks(next);
        if (calm && tempo < .02f) {
            if (!asleep) { asleep = true; motion.sleep(this::wake); }
            return;
        }
        // Ferma nell'attesa basta metà dei fotogrammi: chi guarda non lo nota, la batteria sì.
        if (state == REST && moons.isEmpty() && born >= 1f && voiced < .01f && labour < .01f && pace == 0f) postOnAnimationDelayed(next, 26L); else postInvalidateOnAnimation();
    }

    private static float near(float value, float goal, float speed, float dt) { return value + (goal - value) * (1f - (float) Math.exp(-speed * dt)); }

    private void drawStars(float dt) {
        float inner = sizeNow * 1.04f, reach = (float) Math.hypot(Math.max(x, getWidth() - x), Math.max(y, getHeight() - y)) - inner;
        for (int index = 0; index < STARS; index += full > .01f ? 1 : 2) {
            float heavy = weight[index];
            along[index] += dt * stream * (.35f + .9f * heavy);
            along[index] -= (float) Math.floor(along[index]);
            float at = along[index], far = inner + reach * at * (.35f + .65f * at), angle = bearing[index] + seconds * .014f + (1f - at) * (1f - at) * 1.1f * labour;
            float cos = (float) Math.cos(angle), sin = (float) Math.sin(angle);
            // Nasce e svanisce ai due capi della strada: nessuna stella compare dal nulla.
            float edge = Math.min(1f, Math.min(at, 1f - at) * 7f), twinkle = .72f + .28f * (float) Math.sin(seconds * (.7f + heavy * 1.6f) + index);
            int ink = Sparks.ink(index % 5 == 0 ? NexusUi.ACCENT : index % 7 == 0 ? BLUE_STAR : Color.WHITE, (78 + 177 * heavy * heavy) * edge * twinkle * open(x + cos * far, y + sin * far) * presence * born * ((index & 1) == 0 ? 1f : full));
            float size = dp(1) * (.7f + 1.5f * heavy * heavy) * (.7f + .5f * at);
            sparks.point(x + cos * far, y + sin * far, size, ink);
            float tail = Math.min(radius * .5f, reach * Math.abs(stream) * .09f * (.3f + at)) * (stream > 0 ? -1f : 1f);
            // La testa resta tonda; la scia le cresce dietro solo quando esce dal suo bordo.
            float drawn = Math.min(1f, Math.abs(tail) / (size * 4f) - .25f);
            if (drawn > 0f) sparks.thread(x + cos * far, y + sin * far, x + cos * (far + tail), y + sin * (far + tail), size * 1.7f, Sparks.ink(ink, (ink >>> 24) * .7f * drawn), ink & 0x00FFFFFF);
        }
    }

    private static final int BLUE_STAR = Color.rgb(142, 178, 255), HEART = ControlCoreView.blend(NexusUi.ACCENT, Color.WHITE, .7f);

    /** Lavorando l'orbita gira; finito, completa il giro e si riallinea al segno. */
    private void revolve(float dt) {
        boolean busy = state == THINKING || !moons.isEmpty();
        if (busy) { pace = near(pace, 1.15f, 3f, dt); home = 0f; }
        else if (pace != 0f) {
            if (home == 0f) home = (float) Math.ceil((turned + .5f) / TURN) * TURN;
            pace = near(pace, Math.min(3.4f, (home - turned) * 2.6f), 12f, dt);
            if (home - turned < .004f || !motion.enabled()) { turned = pace = 0f; return; }
        }
        turned += pace * dt;
    }

    private void drawPcHalo(Canvas canvas, float orbit, float ring) {
        float angle = turned + PC_ANGLE, pulse = pulse(), reach = orbit * .42f * (1f + .12f * voiced + .3f * flash);
        halo.setAlpha(Math.round((150 * lit + 60 * pulse) * ring * light * presence));
        canvas.save();
        canvas.translate(x + (float) Math.cos(angle) * orbit, y + (float) Math.sin(angle) * orbit);
        canvas.scale(reach, reach);
        canvas.drawCircle(0f, 0f, 1f, halo);
        canvas.restore();
    }

    private float pulse() { return pc == ControlCoreView.PC_SOUGHT ? (1f - lit) * (.5f + .5f * (float) Math.sin(seconds * 5f)) : 0f; }

    /** I tre tratti del segno e il PC. La voce li increspa, e un filo più tenue se ne stacca verso fuori. */
    private void drawOrbit(float orbit, float ring) {
        float wide = Math.max(dp(2), orbit * (.034f + .014f * voiced + .01f * flash)), part = TURN / (ControlCoreView.ARCS + 1), gap = (float) Math.toRadians(ControlCoreView.STEP_GAP), whole = part - gap, shown = ring * light * presence;
        int bright = ControlCoreView.blend(NexusUi.ACCENT, Color.WHITE, Math.min(.75f, .12f + .5f * voiced + .6f * flash));
        for (int index = 0; index < ControlCoreView.ARCS; index++) {
            float from = gap / 2f + part * index, filled = Math.min(1f, Math.max(0f, ring * ControlCoreView.ARCS - index));
            filled = filled * filled * (3f - 2f * filled);
            if (filled < 1f) ribbon(orbit, from, whole, wide, 0f, Sparks.ink(NexusUi.ACCENT, 34 * shown));
            if (filled > .01f) ribbon(orbit, from, whole * filled, wide, .034f * voiced, Sparks.ink(bright, 225 * shown));
            float echo = Math.min(1f, voiced * 1.8f);
            if (echo > .03f) ribbon(orbit * (1.035f + .055f * voiced), from, whole, dp(1) * 1.4f, .055f * voiced, Sparks.ink(BLUE_STAR, 150 * echo * shown));
        }
        float angle = turned + PC_ANGLE, body = orbit * (.05f + .055f * lit + .16f * lit * (1f - lit) + .012f * voiced * lit + .02f * flash);
        int ink = Sparks.ink(ControlCoreView.blend(NexusUi.ACCENT, Color.WHITE, .9f * lit), (60 + 90 * pulse() + 195 * lit) * shown);
        sparks.point(x + (float) Math.cos(angle) * orbit, y + (float) Math.sin(angle) * orbit, body, ink);
    }

    /** Un tratto di luce coi capi tondi, che si increspa senza mai spezzarsi. */
    private void ribbon(float base, float from, float sweep, float wide, float swing, int ink) {
        float cap = wide * .5f / base;
        for (int step = -CAP; step <= ARC + CAP; step++) {
            float beyond = step < 0 ? -step / (float) CAP : step > ARC ? (step - ARC) / (float) CAP : 0f, side = (float) Math.sin(beyond * TURN / 4f);
            float at = step < 0 ? from - cap * side : step > ARC ? from + sweep + cap * side : from + sweep * step / ARC;
            float ripple = swing <= 0f ? 0f : (float) (Math.sin(at * 5f + seconds * 4.2f) * .8 + Math.sin(at * 8f - seconds * 6.1f) * .2);
            float far = base * (1f + swing * ripple), angle = turned + at;
            sparks.bend(x + (float) Math.cos(angle) * far, y + (float) Math.sin(angle) * far, wide * Math.max(.04f, (float) Math.cos(beyond * TURN / 4f)), ink);
        }
        sparks.strand(false);
    }

    private void drawMoons(Canvas canvas, float dt, float orbit) {
        for (int index = moons.size() - 1; index >= 0; index--) {
            Moon moon = moons.get(index);
            moon.shown = motion.enabled() ? Math.min(1f, moon.shown + dt / .3f) : 1f;
            if (moon.landed >= 0f) moon.landed += motion.enabled() ? dt / LAND_S : 1f;
            float fall = Math.max(0f, Math.min(1f, moon.landed)), drawn = fall * fall * (3f - 2f * fall);
            // Si dividono l'orbita col PC, tutti alla stessa distanza.
            float angle = turned + PC_ANGLE + TURN * (index + 1) / (moons.size() + 1) + drawn * 1.8f, far = orbit * (1f - drawn) * (.6f + .4f * moon.shown), scale = (.5f + .5f * moon.shown) * (1f - .65f * drawn);
            int size = moon.glyph.getBounds().width();
            canvas.save();
            canvas.translate(x + (float) Math.cos(angle) * far, y + (float) Math.sin(angle) * far);
            canvas.scale(scale, scale);
            star.setColor(NexusUi.BG);
            star.setAlpha(Math.round(205 * moon.shown * (1f - drawn) * presence));
            canvas.drawCircle(0, 0, size * .86f, star);
            line.setColor(NexusUi.ACCENT);
            line.setAlpha(Math.round(120 * moon.shown * (1f - drawn) * presence));
            line.setStrokeWidth(dp(1));
            canvas.drawCircle(0, 0, size * .86f, line);
            canvas.translate(-size / 2f, -size / 2f);
            moon.glyph.setAlpha(Math.round(255 * moon.shown * (1f - .6f * drawn) * presence));
            moon.glyph.draw(canvas);
            canvas.restore();
        }
        // Tutte rientrate: il nucleo le ha prese.
        boolean all = !moons.isEmpty();
        for (Moon moon : moons) all &= moon.landed >= 1f;
        if (all) { moons.clear(); flash = 1f; }
    }
}