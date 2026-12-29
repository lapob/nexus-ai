package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.LevelRingView;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusUi;

import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.SystemClock;

/**
 * L'anello sul bordo dell'orologio: è sempre lo stesso e cambia significato con la pagina. Nel nucleo e nel computer
 * porta quattro valori (CPU, GPU, RAM, VRAM): quarti attorno al nucleo, archi raccolti sopra i numeri nel computer, e
 * quello che si apre cresce fino a fare tutto il giro. Una tacca chiara dice dov'era ieri a quest'ora. Nell'audio diventa il volume, nelle app dice a
 * che punto è l'elenco. La luce cresce verso l'alto e ogni livello finisce con una punta accesa. A destra i punti delle
 * pagine, solo mentre si scorre. Nessuna allocazione in onDraw e nessun fotogramma quando è fermo.
 */
@SuppressLint("ViewConstructor")
final class WatchDial extends NexusCanvasView {
    static final int CPU = 0, GPU = 1, RAM = 2, VRAM = 3;
    /** Inizio e verso di ogni quarto: i due lati salgono specchiati. */
    private static final float[] START = { 186f, 354f, 96f, 84f };
    private static final float[] TURN = { 78f, -78f, 78f, -78f };
    /** Nel computer ognuno sta sopra il suo numero, specchiato, e lascia libero il basso per i comandi. */
    private static final float[] BOARD_START = { 227f, 313f, 181f, -1f };
    private static final float[] BOARD_TURN = { 40f, -40f, 40f, -40f };
    /** Aperto a tutto schermo: lo stesso giro del volume. */
    private static final float[] FULL_START = { 130f, 130f, 130f, -230f };
    private static final float FULL_TURN = 280f;
    private static final int TRACK = Color.rgb(12, 30, 32);
    private static final long DOTS_MS = 1_100L;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF ring = new RectF();
    private final float[] target = new float[4], shown = new float[4], grown = new float[4], yesterday = { -1f, -1f, -1f, -1f };
    private final int pages;
    private float position, stage, volume, volumeTarget, dots;
    private boolean volumeKnown, muted;
    /** Il suono che passa nel canale scelto: un filo di luce appena dentro il volume. */
    private float live, liveGoal, peak;
    private long liveAt, peakAt;
    private static final long LIVE_STALE_MS = 700L, PEAK_MS = 700L;
    private final RectF inner = new RectF();
    private long lastFrame, dotsUntil;
    private int chosen = -1;
    private float covered, over, returning;
    private float scroll = -1f;
    private int scrollTone = NexusUi.ACCENT;
    private android.graphics.Shader rise, tuned;
    /** Colore del brano: lo prende il volume, e ci arriva sfumando. */
    private int tone = NexusUi.ACCENT, toneGoal = NexusUi.ACCENT, shaded;

    WatchDial(Context context, Motion motion, int pages) {
        super(context, motion);
        this.pages = pages;
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    /** Il punto più alto appena toccato da ogni valore: resta segnato per qualche secondo, poi si perde. */
    private static final float DROP = .1f;
    private final float[] crest = { -1f, -1f, -1f, -1f };
    private final long[] crestAt = new long[4];

    private void crest(int index, float next, long now) {
        if (crest[index] >= 0f && (next >= crest[index] || now - crestAt[index] > NexusMotion.CREST_HOLD + NexusMotion.AMBIENT_PULSE)) crest[index] = -1f;
        if (crest[index] >= 0f || target[index] - next < DROP || !motion.enabled() || motion.resting() || !isShown()) return;
        crest[index] = target[index];
        crestAt[index] = now;
        postInvalidateDelayed(NexusMotion.CREST_HOLD);
    }

    /** Quanto è ancora acceso il segno: pieno, poi sfuma. */
    private float crestLight(int index, long now) {
        return crest[index] < 0f ? 0f : Math.max(0f, Math.min(1f, 1f - (now - crestAt[index] - NexusMotion.CREST_HOLD) / (float) NexusMotion.AMBIENT_PULSE));
    }

    void setMetrics(int cpu, int gpu, int ram, int vram) {
        long now = SystemClock.uptimeMillis();
        crest(CPU, cpu / 100f, now);
        crest(GPU, gpu / 100f, now);
        crest(RAM, ram / 100f, now);
        crest(VRAM, vram / 100f, now);
        target[CPU] = cpu / 100f;
        target[GPU] = gpu / 100f;
        target[RAM] = ram / 100f;
        target[VRAM] = vram / 100f;
        invalidate();
    }

    /** Ieri a quest'ora, nello stesso ordine; -1 dove non si sa. */
    void setYesterday(int[] percent) {
        for (int index = 0; index < yesterday.length; index++) yesterday[index] = percent[index] < 0 ? -1f : percent[index] / 100f;
        invalidate();
    }

    /** Percentuale del volume; -1 se il PC non ha audio da comandare. */
    void setVolume(int percent, boolean silent) {
        volumeKnown = percent >= 0;
        volumeTarget = Math.max(0, percent) / 100f;
        muted = silent;
        invalidate();
    }

    void setTone(int value) {
        if (value == toneGoal) return;
        toneGoal = value;
        invalidate();
    }

    /** Suono di adesso tra 0 e 100, sulla stessa scala del volume. */
    void setLive(int percent) {
        liveAt = SystemClock.uptimeMillis();
        float goal = Math.max(0f, Math.min(1f, percent / 100f));
        if (goal == liveGoal && goal == live) return;
        liveGoal = goal;
        invalidate();
    }

    /** Punto dell'elenco tra 0 e 1 e colore dell'app al centro. */
    void setScroll(float place, int color) {
        if (place == scroll && color == scrollTone) return;
        scroll = place;
        scrollTone = color;
        invalidate();
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        rise = rise(NexusUi.ACCENT, width, height);
        shaded = 0;
    }

    /** Dal fondo alla luce piena in alto e ritorno; la giuntura sta nel varco in basso, dove l'anello non passa. */
    private static android.graphics.Shader rise(int color, int width, int height) {
        int deep = ControlCoreView.blend(NexusUi.BG, color, .42f), middle = ControlCoreView.blend(deep, color, .7f);
        android.graphics.Shader shader = new android.graphics.SweepGradient(width / 2f, height / 2f, new int[] { deep, middle, color, middle, deep }, new float[] { 0f, .25f, .5f, .75f, 1f });
        android.graphics.Matrix down = new android.graphics.Matrix();
        down.setRotate(90f, width / 2f, height / 2f);
        shader.setLocalMatrix(down);
        return shader;
    }

    /** Il quarto del valore aperto a tutto schermo; -1 nessuno. Gli altri si fanno da parte. */
    void setChosen(int index) {
        if (index == chosen) return;
        chosen = index;
        invalidate();
    }

    /** Pagina (anche a metà strada), quanto è aperta la scena di conferma quanto un elenco copre la pagina, quanto la copre un foglio qualsiasi e quanto si è già tornati al nucleo. */
    void setPlace(float page, float stageOpen, float listOpen, float sheetOpen, float home) {
        returning = home;
        if (page != position) dotsUntil = SystemClock.uptimeMillis() + DOTS_MS;
        position = page;
        stage = stageOpen;
        covered = listOpen;
        over = sheetOpen;
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long now = SystemClock.uptimeMillis();
        float dt = lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f);
        lastFrame = now;
        // A riposo il livello nuovo si disegna una volta sola, senza rincorsa.
        float ease = motion.enabled() && !motion.resting() ? 1f - (float) Math.exp(-7f * dt) : 1f;
        boolean moving = false;
        // Dietro all'elenco delle app i quarti non si vedono: seguono i dati senza chiedere fotogrammi.
        if (Math.abs(position - WatchPages.APPS) < .01f && returning == 0f) System.arraycopy(target, 0, shown, 0, shown.length);
        for (int index = 0; index < shown.length; index++) {
            shown[index] += (target[index] - shown[index]) * ease;
            moving |= Math.abs(target[index] - shown[index]) > .002f;
        }
        float most = 0f;
        for (int index = 0; index < grown.length; index++) {
            float goal = chosen == index ? 1f : 0f;
            grown[index] += (goal - grown[index]) * ease;
            if (Math.abs(goal - grown[index]) < .002f) grown[index] = goal; else moving = true;
            most = Math.max(most, grown[index]);
        }
        volume += (volumeTarget - volume) * ease;
        moving |= Math.abs(volumeTarget - volume) > .002f;
        if (tone != toneGoal) {
            int before = tone;
            tone = ControlCoreView.blend(tone, toneGoal, ease);
            // Gli ultimi passi si perdono negli arrotondamenti: arrivato lì vicino, è arrivato.
            if (tone == before) tone = toneGoal;
            moving |= tone != toneGoal;
        }
        if (liveGoal > 0f && now - liveAt > LIVE_STALE_MS) liveGoal = 0f;
        live += (liveGoal - live) * (1f - (float) Math.exp((liveGoal > live ? -38f : -9f) * dt));
        if (Math.abs(liveGoal - live) < .003f) live = liveGoal;
        if (live >= peak) { peak = live; peakAt = now; }
        else if (now - peakAt > PEAK_MS) peak = Math.max(live, peak - .55f * dt);
        moving |= live > 0f || peak > .01f;
        float dotsGoal = now < dotsUntil && stage < .5f ? 1f : 0f;
        dots += (dotsGoal - dots) * ease;
        moving |= Math.abs(dotsGoal - dots) > .01f;

        float size = Math.min(getWidth(), getHeight()), inset = size * .024f;
        ring.set(inset, inset, size - inset, size - inset);
        float audio = Math.max(0f, 1f - Math.abs(position - WatchPages.AUDIO)) * (volumeKnown ? 1f : 0f) * (1f - returning);
        // I quarti cambiano posto mentre passano le app, che li nascondono.
        float board = position <= WatchPages.APPS ? 1f - returning : 0f, stroke = size * (.02f + .011f * Math.max(Math.max(0f, 1f - Math.abs(position - WatchPages.PC)) * (1f - returning), audio));
        paint.setStrokeWidth(stroke);
        // Pieno dove i numeri si leggono, tenue dove il protagonista è un altro.
        float focus = 1f - .6f * Math.max(0f, Math.min(1f, position - WatchPages.CORE));
        focus += (1f - focus) * returning;
        float apps = Math.max(0f, 1f - Math.abs(position - WatchPages.APPS)) * (1f - returning);
        float quarters = (1f - audio) * (1f - apps) * focus * (1f - .85f * stage) * (1f - covered);
        for (int index = 0; index < shown.length; index++) {
            // Chi si apre prende tutto il giro, gli altri gli fanno posto.
            float part = quarters * (1f - Math.min(1f, Math.max(0f, most - grown[index])));
            float start = mix(mix(START[index], BOARD_START[index], board), FULL_START[index], grown[index]);
            float turn = mix(mix(TURN[index], BOARD_TURN[index], board), FULL_TURN, grown[index]);
            stroke(canvas, start, turn, TRACK, part);
            float wake = crestLight(index, now) * part;
            if (wake > .01f && crest[index] > shown[index]) {
                stroke(canvas, start + turn * shown[index], turn * (crest[index] - shown[index]), NexusUi.ACCENT, .28f * wake);
                stroke(canvas, start + turn * crest[index], .4f, NexusUi.ACCENT, .8f * wake);
            }
            moving |= wake > 0f && now - crestAt[index] >= NexusMotion.CREST_HOLD;
            if (shown[index] > .004f) level(canvas, start, turn * Math.min(1f, shown[index]),
                index != VRAM && target[index] >= .9f ? NexusUi.DANGER : NexusUi.ACCENT, rise, part);
            if (yesterday[index] < 0f || part * board < .02f) continue;
            paint.setAlpha(Math.round(255 * part * board));
            LevelRingView.notch(canvas, paint, size / 2f, size / 2f, ring.width() / 2f - stroke * .5f, ring.width() / 2f + stroke * .5f, start + turn * yesterday[index], size * .009f);
            paint.setStrokeWidth(stroke);
        }
        float level = audio * (1f - .85f * stage) * (1f - covered);
        stroke(canvas, 130f, 280f, tone == NexusUi.ACCENT ? TRACK : ControlCoreView.blend(NexusUi.BG, tone, .17f), level);
        if (scroll >= 0f) {
            float seen = apps * (1f - stage) * (1f - over);
            stroke(canvas, -24f, 48f, TRACK, seen);
            stroke(canvas, -24f + 36f * scroll, 12f, scrollTone, seen);
        }
        if (volume > .004f && level > .01f) {
            if (shaded != tone) { shaded = tone; tuned = rise(tone, getWidth(), getHeight()); }
            level(canvas, 130f, 280f * volume, muted ? Color.rgb(246, 205, 160) : tone, muted ? null : tuned, level);
        }
        if (peak > .01f && level > .01f) {
            float thin = size * .009f, gap = inset + stroke * .5f + size * .016f;
            inner.set(gap, gap, size - gap, size - gap);
            paint.setStrokeWidth(thin);
            paint.setColor(muted ? Color.rgb(246, 205, 160) : ControlCoreView.blend(tone, Color.WHITE, .35f));
            paint.setAlpha(Math.round(235 * level));
            if (live > .004f) canvas.drawArc(inner, 130f, 280f * live, false, paint);
            paint.setAlpha(Math.round(200 * level * Math.min(1f, peak * 8f)));
            canvas.drawArc(inner, 130f + 280f * peak, .6f, false, paint);
            paint.setStrokeWidth(stroke);
        }
        // Un punto nel varco a sinistra: da lì il dito tira fuori il menu.
        float handle = Math.max(returning, 1f - Math.min(1f, Math.abs(position - WatchPages.CORE))) * (1f - stage) * (1f - over);
        if (handle > .01f) {
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(NexusUi.ACCENT);
            paint.setAlpha(Math.round(150 * handle));
            canvas.drawCircle(ring.left, size / 2f, stroke * .5f, paint);
            paint.setStyle(Paint.Style.STROKE);
        }
        drawDots(canvas, size);
        if (moving || now < dotsUntil) postInvalidateOnAnimation(); else lastFrame = 0L;
    }

    private static float mix(float from, float to, float at) { return from + (to - from) * at; }

    private void stroke(Canvas canvas, float start, float sweep, int color, float alpha) {
        if (alpha < .01f) return;
        paint.setColor(color);
        paint.setAlpha(Math.round(255 * alpha));
        canvas.drawArc(ring, start, sweep, false, paint);
    }

    /** Livello acceso: tinta che sale di luce e, in fondo, una punta con il suo alone. */
    private void level(Canvas canvas, float start, float sweep, int color, android.graphics.Shader light, float alpha) {
        if (alpha < .01f) return;
        paint.setShader(color == NexusUi.DANGER ? null : light);
        stroke(canvas, start, sweep, color, alpha);
        paint.setShader(null);
        double angle = Math.toRadians(start + sweep);
        float x = ring.centerX() + (float) Math.cos(angle) * ring.width() / 2f, y = ring.centerY() + (float) Math.sin(angle) * ring.height() / 2f, width = paint.getStrokeWidth();
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(color);
        paint.setAlpha(Math.round(70 * alpha));
        canvas.drawCircle(x, y, width * 1.15f, paint);
        paint.setColor(ControlCoreView.blend(color, Color.WHITE, .55f));
        paint.setAlpha(Math.round(255 * alpha));
        canvas.drawCircle(x, y, width * .5f, paint);
        paint.setStyle(Paint.Style.STROKE);
    }

    private void drawDots(Canvas canvas, float size) {
        if (dots < .01f) return;
        paint.setStyle(Paint.Style.FILL);
        float reach = size * .5f - size * .066f, step = 6.5f, center = size / 2f;
        for (int index = 0; index < pages; index++) {
            double angle = Math.toRadians((index - (pages - 1) / 2f) * step);
            float near = Math.max(0f, 1f - Math.abs(position - index));
            paint.setColor(ControlCoreView.blend(Color.rgb(74, 98, 100), NexusUi.ACCENT, near));
            paint.setAlpha(Math.round(255 * dots * (.6f + .4f * near)));
            canvas.drawCircle(center + (float) Math.cos(angle) * reach, center + (float) Math.sin(angle) * reach, size * (.0075f + .005f * near), paint);
        }
        paint.setStyle(Paint.Style.STROKE);
    }
}