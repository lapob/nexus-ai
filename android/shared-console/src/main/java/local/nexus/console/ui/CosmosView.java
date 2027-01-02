package local.nexus.console.ui;

import local.nexus.motion.NexusCoreBreath;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.SystemClock;

import java.util.ArrayList;
import java.util.List;

/**
 * Il nucleo dell’assistente nel suo cosmo: il corpo di stelle di ogni NexusNXS ({@link StarBody}) e attorno solo la sua polvere. È
 * sfera quando ascolta e parla, galassia quando pensa; la voce increspa le stelle e solleva la polvere, e ogni cosa da fare gli
 * gira attorno come un segno che, fatto, rientra. Lontano dal PC si fa più tenue. Tutta la luce parte in un colpo solo
 * ({@link Sparks}); tutto dipende dal tempo reale e a riposo rallenta e si ferma.
 */
@SuppressLint("ViewConstructor")
public final class CosmosView extends NexusCanvasView {
    public static final int REST = 0, LISTENING = 1, THINKING = 2, SPEAKING = 3;

    private static final int STARS = 150;
    private static final float TURN = (float) (Math.PI * 2), LAND_S = .55f, ORBIT = 1.25f, SIZE = .71f, LEAVE_S = .46f, FIRST = .07f, HURRY = 3.4f;
    private final Paint star = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Nebula nebula = new Nebula(this::postInvalidate);
    private final boolean small;
    private final StarBody body;
    private final StarBody.Look look = new StarBody.Look();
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
    /** Quanto lo sta scomponendo il gesto Indietro: si toglie dalla nascita senza interromperla. */
    private float pulled, pullGoal;
    /** Chi aspetta che la nascita sia compiuta. */
    private Runnable whole;
    /** Quanto è vicino il PC: 1 ha risposto, più tenue se lontano. */
    private float reached = .7f, sizeNow, formed, light = .72f;
    private int pc = ControlCoreView.PC_SOUGHT;

    /** Una cosa da fare: gira attorno al nucleo finché non è fatta. */
    private static final class Moon {
        final NexusGlyphDrawable glyph;
        float shown, landed = -1f;
        Moon(NexusGlyphDrawable glyph) { this.glyph = glyph; }
    }

    private static boolean small(Context context) { return context.getResources().getConfiguration().smallestScreenWidthDp < 300; }
    private static StarBody stars(boolean small) { return small ? StarBody.of(560, 300, 40) : StarBody.of(1_120, 640, 80); }

    /** Tutto ciò che si calcola una volta sola, pronto prima che l’assistente si apra. Da chiamare fuori dal thread dello schermo. */
    public static void prepare(Context context) {
        stars(small(context));
        Nebula.prepare();
    }

    public CosmosView(Context context, Motion motion) {
        super(context, motion);
        small = small(context);
        body = stars(small);
        sparks = new Sparks(body.count() + STARS * 2 + 4);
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
        wake();
    }

    /** Lo si lascia mentre nasce: finisce di formarsi, più in fretta, e solo allora si va. */
    public void complete(Runnable then) {
        if (!motion.enabled() || born >= 1f) { then.run(); return; }
        whole = then;
        pullGoal = 0f;
        wake();
    }

    /** Le stelle si aprono e i grani tornano da dove erano venuti. */
    public void scatter() {
        born *= 1f - pulled;
        pulled = pullGoal = bornGoal = 0f;
        wake();
    }

    /** Il gesto Indietro comincia a scomporlo sotto il dito; {@link #gather} lo ricompone. */
    public void pull(float progress) { pullGoal = .4f * progress; wake(); }

    public void gather() { pullGoal = 0f; wake(); }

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
        boolean moving = motion.enabled() && isAttachedToWindow(), calm = state == REST && motion.resting() && moons.isEmpty() && born == bornGoal && pulled == pullGoal;
        long now = SystemClock.uptimeMillis();
        float dt = last == 0L ? 0f : Math.min(.05f, (now - last) / 1000f);
        last = now;
        tempo = near(tempo, calm ? 0f : 1f, 1.8f, dt);
        seconds += dt * tempo;
        float passed = dt;
        // Senza animazioni ogni cosa è subito al suo posto.
        if (!moving) { dt = 10f; born = bornGoal; pulled = pullGoal; }
        else if (born < bornGoal) born = Math.min(bornGoal, born + Math.min(dt, .034f) * (whole == null ? 1f : HURRY) / ControlCoreView.BIRTH_S);
        else if (born > bornGoal) born = Math.max(bornGoal, born - dt / LEAVE_S);
        if (whole != null && born >= 1f) { post(whole); whole = null; }
        pulled = Math.abs(pullGoal - pulled) < .002f ? pullGoal : near(pulled, pullGoal, 24f, dt);
        formed = born * (1f - pulled);
        stream = near(stream, state == THINKING ? -.42f : state == SPEAKING ? .3f + .5f * voiced : state == LISTENING ? -.05f - .35f * voiced : .02f, 2.6f, dt);
        voiced += (level - voiced) * (1f - (float) Math.exp((level > voiced ? -22f : -7f) * dt));
        labour = near(labour, state == THINKING || !moons.isEmpty() ? 1f : 0f, 4f, dt);
        flash = near(flash, 0f, 4.5f, dt);

        full = near(full, motion.lowBudget() ? 0f : 1f, 1.6f, dt);
        open = near(open, state == THINKING ? 1f : 0f, state == THINKING ? 2.6f : 3.6f, dt);
        out = near(out, state == SPEAKING ? 1f : 0f, 4f, dt);
        light = near(light, state == REST ? .72f : 1f, 4f, dt);
        reached = near(reached, pc == ControlCoreView.PC_LIT ? 1f : pc == ControlCoreView.PC_SOUGHT ? .7f : .42f, 3f, dt);
        spun += passed * tempo * (.2f + .5f * voiced + .35f * labour);
        // Il respiro entra piano a nucleo formato, e lascia il posto alla voce e al lavoro.
        float ramp = moving ? Math.min(1f, Math.max(0f, (seconds - 1.2f) / 3f)) : 0f, breath = ramp * ramp * (3f - 2f * ramp) * (1f - .8f * Math.min(1f, voiced * 2f)) * (1f - open);
        float inhale = NexusCoreBreath.inhale(seconds), size = sizeNow = radius * (1f + .05f * voiced) * (1f + (NexusCoreBreath.zoom(seconds) - 1f) * .4f * breath);
        nebula.draw(canvas, x, y, radius, seconds, (.54f + .2f * labour + .45f * voiced) * presence * formed * (.5f + .5f * reached));
        sparks.begin(canvas);
        drawStars(passed * tempo);
        look.open = open;
        look.voice = voiced;
        look.out = out;
        look.spun = spun;
        look.breath = .45f * breath;
        look.light = light * presence * (.45f + .55f * reached) * (1f + .6f * flash);
        look.born = formed;
        look.skyLeft = -x;
        look.skyTop = -y;
        look.skyRight = getWidth() - x;
        look.skyBottom = getHeight() - y;
        look.full = full;
        look.cool = Math.min(1f, reached * 1.2f);
        body.draw(sparks, x, y, size * SIZE, seconds, dp(1) * (small ? 1.3f : 1.45f), look);
        sparks.point(x, y, dp(small ? 2 : 4) * (.9f + .2f * inhale + .5f * voiced + .8f * flash), Sparks.ink(HEART, 230 * light * formed * presence));
        sparks.end();
        drawMoons(canvas, passed, size * ORBIT);

        if (!moving) return;
        removeCallbacks(next);
        if (calm && tempo < .02f) {
            if (!asleep) { asleep = true; motion.sleep(this::wake); }
            return;
        }
        // Ferma nell'attesa basta metà dei fotogrammi: chi guarda non lo nota, la batteria sì.
        if (state == REST && moons.isEmpty() && born >= 1f && pulled == pullGoal && voiced < .01f && labour < .01f) postOnAnimationDelayed(next, 26L); else postInvalidateOnAnimation();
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
            int ink = Sparks.ink(index % 5 == 0 ? NexusUi.ACCENT : index % 7 == 0 ? BLUE_STAR : Color.WHITE, (78 + 177 * heavy * heavy) * edge * twinkle * open(x + cos * far, y + sin * far) * presence * ((index & 1) == 0 ? 1f : full));
            float size = dp(1) * (.7f + 1.5f * heavy * heavy) * (.7f + .5f * at);
            sparks.point(x + cos * far, y + sin * far, size, ink);
            float tail = Math.min(radius * .5f, reach * Math.abs(stream) * .09f * (.3f + at)) * (stream > 0 ? -1f : 1f);
            // La testa resta tonda; la scia le cresce dietro solo quando esce dal suo bordo.
            float drawn = Math.min(1f, Math.abs(tail) / (size * 4f) - .25f);
            if (drawn > 0f) sparks.thread(x + cos * far, y + sin * far, x + cos * (far + tail), y + sin * (far + tail), size * 1.7f, Sparks.ink(ink, (ink >>> 24) * .7f * drawn), ink & 0x00FFFFFF);
        }
    }

    private static final int BLUE_STAR = Color.rgb(142, 178, 255), HEART = ControlCoreView.blend(NexusUi.ACCENT, Color.WHITE, .7f);

    private void drawMoons(Canvas canvas, float dt, float orbit) {
        for (int index = moons.size() - 1; index >= 0; index--) {
            Moon moon = moons.get(index);
            moon.shown = motion.enabled() ? Math.min(1f, moon.shown + dt / .3f) : 1f;
            if (moon.landed >= 0f) moon.landed += motion.enabled() ? dt / LAND_S : 1f;
            float fall = Math.max(0f, Math.min(1f, moon.landed)), drawn = fall * fall * (3f - 2f * fall);
            // Si dividono il giro, tutte alla stessa distanza.
            float angle = seconds * .5f - TURN / 8f + TURN * index / moons.size() + drawn * 1.8f, far = orbit * (1f - drawn) * (.6f + .4f * moon.shown), scale = (.5f + .5f * moon.shown) * (1f - .65f * drawn);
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