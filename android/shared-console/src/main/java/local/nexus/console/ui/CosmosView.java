package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.os.SystemClock;

import java.util.ArrayList;
import java.util.List;

/**
 * Il cosmo di Jarvis: una nebulosa, un corpo di luce che è sfera quando ascolta e parla e galassia quando pensa. Le stelle
 * cadono verso il nucleo mentre pensa e ne escono mentre parla; una corona segue la voce; due comete gli girano attorno
 * finché lavora, e ogni cosa da fare è un segno in orbita che, fatta, rientra. Tutta la luce parte in un colpo solo
 * ({@link Sparks}); tutto dipende dal tempo reale e a riposo rallenta e si ferma.
 */
@SuppressLint("ViewConstructor")
public final class CosmosView extends NexusCanvasView {
    public static final int REST = 0, LISTENING = 1, THINKING = 2, SPEAKING = 3;

    private static final int STARS = 150, CORONA = 96, THREADS = 3, TAIL = 26;
    private static final float TURN = (float) (Math.PI * 2), LAND_S = .55f;
    private static final int DEEP = Color.rgb(46, 108, 214);
    private final Paint star = new Paint(Paint.ANTI_ALIAS_FLAG), line = new Paint(Paint.ANTI_ALIAS_FLAG);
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
    private float stream = .02f, corona, labour, tempo = 1f, seconds, flash;
    private long last;
    private boolean asleep;
    /** Quanto è galassia, quanto parla e di quanto ha girato il corpo di luce. */
    private float open, out, spun, full = 1f;

    /** Una cosa da fare: gira attorno al nucleo finché non è fatta. */
    private static final class Moon {
        final NexusGlyphDrawable glyph;
        float shown, landed = -1f;
        Moon(NexusGlyphDrawable glyph) { this.glyph = glyph; }
    }

    private static boolean small(Context context) { return context.getResources().getConfiguration().smallestScreenWidthDp < 300; }
    private static int size(boolean small) { return small ? 520 : 1_300; }

    /** Tutto ciò che si calcola una volta sola, pronto prima che Jarvis si apra. Da chiamare fuori dal thread dello schermo. */
    public static void prepare(Context context) {
        StarBody.of(size(small(context)));
        Nebula.prepare();
    }

    public CosmosView(Context context, Motion motion) {
        super(context, motion);
        small = small(context);
        body = StarBody.of(size(small));
        sparks = new Sparks(size(small) + STARS * 2 + CORONA * THREADS + TAIL * 2);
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
        x = centreX;
        y = centreY;
        radius = coreRadius;
        presence = shown;
        if (!motion.enabled() || asleep) invalidate();
    }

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
        boolean moving = motion.enabled() && isAttachedToWindow(), calm = state == REST && motion.resting() && moons.isEmpty();
        long now = SystemClock.uptimeMillis();
        float dt = last == 0L ? 0f : Math.min(.05f, (now - last) / 1000f);
        last = now;
        tempo = near(tempo, calm ? 0f : 1f, 1.8f, dt);
        seconds += dt * tempo;
        stream = near(stream, state == THINKING ? -.42f : state == SPEAKING ? .3f + .5f * voiced : state == LISTENING ? -.05f - .35f * voiced : .02f, 2.6f, dt);
        voiced += (level - voiced) * (1f - (float) Math.exp((level > voiced ? -22f : -7f) * dt));
        corona = near(corona, state == LISTENING || state == SPEAKING ? 1f : 0f, 5f, dt);
        labour = near(labour, state == THINKING || !moons.isEmpty() ? 1f : 0f, 4f, dt);
        flash = near(flash, 0f, 4.5f, dt);

        full = near(full, motion.lowBudget() ? 0f : 1f, 1.6f, dt);
        open = near(open, state == THINKING ? 1f : 0f, state == THINKING ? 2.6f : 3.6f, dt);
        out = near(out, state == SPEAKING ? 1f : 0f, 4f, dt);
        spun += dt * tempo * (.2f + .5f * voiced + .35f * labour);
        nebula.draw(canvas, x, y, radius, seconds, (.54f + .2f * labour + .45f * voiced * corona) * presence);
        sparks.begin(canvas);
        drawStars(dt * tempo);
        body.draw(sparks, x, y, radius * .94f, seconds, spun, open, voiced, out, (state == REST && corona < .5f ? .72f + .28f * corona : 1f) * presence, dp(1) * (small ? 1.15f : 1.45f), full);
        if (corona > .01f) drawCorona();
        if (labour > .01f) drawComets();
        sparks.end();
        if (flash > .02f) {
            line.setColor(Color.WHITE);
            line.setAlpha(Math.round(150 * flash * presence));
            line.setStrokeWidth(dp(1) * (1f + 2f * flash));
            canvas.drawCircle(x, y, radius * (1.55f - .6f * flash), line);
        }
        drawMoons(canvas, dt);

        if (!moving) return;
        removeCallbacks(next);
        if (calm && tempo < .02f) {
            if (!asleep) { asleep = true; motion.sleep(this::wake); }
            return;
        }
        // Ferma nell'attesa basta metà dei fotogrammi: chi guarda non lo nota, la batteria sì.
        if (state == REST && moons.isEmpty() && corona < .01f && labour < .01f) postOnAnimationDelayed(next, 26L); else postInvalidateOnAnimation();
    }

    private static float near(float value, float goal, float speed, float dt) { return value + (goal - value) * (1f - (float) Math.exp(-speed * dt)); }

    private void drawStars(float dt) {
        float inner = radius * 1.04f, reach = (float) Math.hypot(Math.max(x, getWidth() - x), Math.max(y, getHeight() - y)) - inner;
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

    private static final int BLUE_STAR = Color.rgb(142, 178, 255), RIM = ControlCoreView.blend(NexusUi.ACCENT, Color.WHITE, .35f);

    /** La voce attorno al nucleo: tre fili che si increspano insieme, ognuno col suo passo. */
    private void drawCorona() {
        for (int thread = 0; thread < THREADS; thread++) {
            float swing = radius * (.03f + .26f * voiced) * (1f - .24f * thread), base = radius * (1.13f + .05f * thread + .07f * voiced), pace = seconds * (1.5f + .55f * thread), wide = dp(1) * (thread == 0 ? 1.7f : 1.3f);
            int ink = Sparks.ink(thread == 0 ? RIM : thread == 1 ? NexusUi.ACCENT : DEEP, (thread == 0 ? 190 : thread == 1 ? 110 : 150) * (.35f + .65f * Math.min(1f, voiced * 1.6f)) * corona * presence);
            for (int index = 0; index < CORONA; index++) {
                float angle = TURN * index / CORONA;
                float ripple = (float) (Math.sin(angle * 3 + pace) * .5 + Math.sin(angle * 5 - pace * 1.4f + thread) * .32 + Math.sin(angle * 9 + pace * 2.1f) * .18 * voiced);
                float far = base + swing * ripple;
                sparks.bend(x + (float) Math.cos(angle) * far, y + (float) Math.sin(angle) * far, wide, ink);
            }
            sparks.strand(true);
        }
    }

    /** Due comete su orbite inclinate, che passano davanti e dietro al nucleo. */
    private void drawComets() {
        for (int comet = 0; comet < 2; comet++) {
            double lean = Math.toRadians(comet == 0 ? -24 : 38);
            float cos = (float) Math.cos(lean), sin = (float) Math.sin(lean), head = seconds * (comet == 0 ? 2.7f : -2.2f) + comet * 2f, wide = radius * 1.3f, high = radius * .46f, away = comet == 0 ? -.055f : .055f;
            for (int step = 0; step <= TAIL; step++) {
                float angle = head + away * step, fade = 1f - step / (float) TAIL, front = .55f + .45f * (float) Math.sin(angle);
                float along = (float) Math.cos(angle) * wide, over = (float) Math.sin(angle) * high;
                int ink = Sparks.ink(comet == 0 ? NexusUi.ACCENT : BLUE_STAR, 215 * fade * fade * front * labour * presence);
                sparks.bend(x + along * cos - over * sin, y + along * sin + over * cos, dp(1) * (.8f + 2.2f * fade), ink);
            }
            sparks.strand(false);
        }
    }

    private void drawMoons(Canvas canvas, float dt) {
        for (int index = moons.size() - 1; index >= 0; index--) {
            Moon moon = moons.get(index);
            moon.shown = motion.enabled() ? Math.min(1f, moon.shown + dt / .3f) : 1f;
            if (moon.landed >= 0f) moon.landed += motion.enabled() ? dt / LAND_S : 1f;
            float fall = Math.max(0f, Math.min(1f, moon.landed)), drawn = fall * fall * (3f - 2f * fall);
            float angle = -TURN / 4f + TURN * index / moons.size() + seconds * .55f + drawn * 1.8f, far = radius * 1.32f * (1f - drawn) * (.6f + .4f * moon.shown), scale = (.5f + .5f * moon.shown) * (1f - .65f * drawn);
            int size = moon.glyph.getBounds().width();
            canvas.save();
            // Nel tondo l'orbita è schiacciata: sopra c'è il bordo, sotto ci sono le parole.
            canvas.translate(x + (float) Math.cos(angle) * far, y + (float) Math.sin(angle) * far * (small ? .68f : 1f));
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