package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusUi;

import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.os.SystemClock;

import java.util.Arrays;

/**
 * Lo spazio dietro le pagine: stelle su tre profondità, che scorrono con dito e corona, e una luce che prende il colore
 * di ciò che si guarda. Tra due pagine luce e colore stanno a metà strada come il dito. Da fermo non chiede fotogrammi:
 * sul nero dello schermo costa solo mentre qualcosa si muove.
 */
@SuppressLint("ViewConstructor")
final class WatchSky extends NexusCanvasView {
    private static final int STARS = 54, LAYERS = 3;

    private final Paint light = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG), star = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float[] x = new float[STARS], y = new float[STARS], glow = new float[STARS];
    private final int[] tone = new int[WatchPages.COUNT];
    private final float[] power = new float[WatchPages.COUNT];
    /** Dove sta la luce in ogni pagina, in frazioni del diametro: dietro al protagonista. */
    private static final float[] HEIGHT = { .5f, .5f, .4f, .52f, .5f };
    private float position, scroll, stage, shownPower, shownHeight = .42f;
    private float stageHeight = .5f;
    private int stageTone = NexusUi.ACCENT, shownTone = NexusUi.ACCENT, shaded;
    private long lastFrame;

    WatchSky(Context context, Motion motion) {
        super(context, motion);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        Arrays.fill(tone, NexusUi.ACCENT);
        Arrays.fill(power, .5f);
        java.util.Random dice = new java.util.Random(11);
        for (int index = 0; index < STARS; index++) {
            x[index] = dice.nextFloat();
            y[index] = dice.nextFloat();
            glow[index] = .3f + .7f * dice.nextFloat();
        }
        star.setColor(Color.rgb(190, 236, 238));
    }

    // #region Copertina

    private static final long COVER_MS = 700L;
    private Cover cover, previous;
    private long coverAt;

    /** Immagine già scurita quanto serve: anche una copertina bianca lascia leggere il testo sopra. */
    static final class Cover {
        final android.graphics.Bitmap bitmap;
        final int tone, alpha;

        Cover(android.graphics.Bitmap bitmap) {
            this.bitmap = bitmap;
            tone = legible(new local.nexus.console.ui.AppPlateDrawable.Icon(bitmap).tint());
            android.graphics.Bitmap small = android.graphics.Bitmap.createScaledBitmap(bitmap, 8, 8, true);
            float light = 0f;
            for (int index = 0; index < 64; index++) light += Color.luminance(small.getPixel(index % 8, index / 8)) / 64f;
            alpha = Math.round(255 * Math.max(.24f, Math.min(.58f, .58f - light * .5f)));
        }

        /** Null se non c'è un'immagine leggibile. Da chiamare fuori dal filo dello schermo. */
        static Cover read(String jpeg) {
            byte[] bytes = android.util.Base64.decode(jpeg, android.util.Base64.DEFAULT);
            android.graphics.Bitmap picture = bytes.length == 0 ? null : android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            return picture == null ? null : new Cover(picture);
        }

        /** Lo stesso colore, abbastanza chiaro da disegnarci un anello sul nero: anche un blu notte o un bordeaux. */
        private static int legible(int color) {
            float[] hsv = new float[3];
            Color.colorToHSV(color, hsv);
            hsv[1] = Math.min(.8f, hsv[1]);
            hsv[2] = Math.max(.88f, hsv[2]);
            int clear = Color.HSVToColor(hsv);
            for (int step = 0; step < 6 && Color.luminance(clear) < .27f; step++) clear = ControlCoreView.blend(clear, Color.WHITE, .1f);
            return clear;
        }
    }

    void setCover(Cover value) {
        if (value == cover) return;
        previous = cover;
        cover = value;
        coverAt = SystemClock.uptimeMillis();
        invalidate();
    }

    int coverTone() { return cover == null ? NexusUi.ACCENT : cover.tone; }

    /** La copertina nuova emerge dalla vecchia; tra le pagine arriva e se ne va con il dito, un poco più lenta. */
    private boolean drawCover(Canvas canvas, long now, float size) {
        float near = Math.max(0f, 1f - Math.abs(position - WatchPages.AUDIO)) * (1f - stage);
        float shown = motion.enabled() ? Math.min(1f, (now - coverAt) / (float) COVER_MS) : 1f;
        if (shown >= 1f) previous = null;
        if (near <= .01f) return false;
        paintCover(canvas, previous, near * (1f - shown), size, 1f);
        paintCover(canvas, cover, near * shown, size, 1.06f - .06f * shown);
        return previous != null || cover != null && shown < 1f;
    }

    private final Paint picture = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG);
    private final android.graphics.RectF frame = new android.graphics.RectF();

    private void paintCover(Canvas canvas, Cover value, float amount, float size, float scale) {
        if (value == null || amount <= .01f) return;
        float half = size * .53f * scale, off = (WatchPages.AUDIO - position) * size * .28f, center = size / 2f + (aside == 0 ? 0f : off * aside), middle = size / 2f + (aside == 0 ? off : 0f);
        frame.set(center - half, middle - half, center + half, middle + half);
        picture.setAlpha(Math.round(value.alpha * amount));
        canvas.drawBitmap(value.bitmap, null, frame, picture);
    }

    // #endregion

    void setGlow(int page, int color, float amount) {
        if (tone[page] == color && power[page] == amount) return;
        tone[page] = color;
        power[page] = amount;
        invalidate();
    }

    /** Strada fatta dal cielo, di fianco e in giù: le stelle vanno dove vanno le pagine. */
    private float along, down;
    private int aside;

    /** Pagina (anche a metà strada), verso in cui passa di fianco (0 in verticale), apertura della domanda, suo colore e quanto il nucleo è da solo al centro. */
    void setPlace(float page, int aside, float open, int color, float alone) {
        stageHeight = .235f + .265f * alone;
        float next = Math.max(0f, Math.min(WatchPages.COUNT - 1, page)), gone = (next - position) * .42f;
        if (aside == 0) down += gone; else along += gone * aside;
        this.aside = aside;
        position = next;
        stage = open;
        stageTone = color;
        invalidate();
    }

    private long relaxedAt;
    private final Paint relief = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);

    /** Il PC ha smesso di faticare: un'onda sola, lenta, dal centro al bordo. */
    void relax() {
        if (!motion.enabled() || motion.resting() || relaxedAt != 0L) return;
        relaxedAt = SystemClock.uptimeMillis();
        invalidate();
    }

    private boolean drawRelief(Canvas canvas, long now, float size) {
        if (relaxedAt == 0L) return false;
        float part = (now - relaxedAt) / (float) NexusMotion.RELIEF;
        if (part >= 1f) { relaxedAt = 0L; return false; }
        if (relief.getShader() == null) {
            int color = NexusUi.ACCENT & 0xffffff;
            relief.setShader(new RadialGradient(0, 0, 1f, new int[] { color, color, color | 0x52000000, color }, new float[] { 0f, .45f, .8f, 1f }, Shader.TileMode.CLAMP));
        }
        float reach = size * .9f * (1f - (1f - part) * (1f - part));
        relief.setAlpha(Math.round(255 * (float) Math.sin(Math.PI * part)));
        canvas.save();
        canvas.translate(size / 2f, size / 2f);
        canvas.scale(reach, reach);
        canvas.drawCircle(0, 0, 1f, relief);
        canvas.restore();
        return true;
    }

    /** Strada fatta nell'elenco, in pixel. */
    void setScroll(float distance) {
        if (distance == scroll) return;
        scroll = distance;
        invalidate();
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long now = SystemClock.uptimeMillis();
        float dt = lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f), size = getWidth();
        lastFrame = now;
        float ease = motion.enabled() ? 1f - (float) Math.exp(-6f * dt) : 1f;
        int from = (int) position, to = Math.min(WatchPages.COUNT - 1, from + 1);
        float part = position - from;
        int color = ControlCoreView.blend(ControlCoreView.blend(tone[from], tone[to], part), stageTone, stage);
        float strength = (power[from] + (power[to] - power[from]) * part) * (1f - stage) + .75f * stage;
        float height = (HEIGHT[from] + (HEIGHT[to] - HEIGHT[from]) * part) * (1f - stage) + stageHeight * stage;
        int before = shownTone;
        shownTone = ControlCoreView.blend(shownTone, color, ease);
        // Gli ultimi passi di un colore si perdono negli arrotondamenti: arrivato lì vicino, è arrivato.
        if (shownTone == before) shownTone = color;
        shownPower += (strength - shownPower) * ease;
        shownHeight += (height - shownHeight) * ease;
        boolean moving = shownTone != color || Math.abs(strength - shownPower) > .004f || Math.abs(height - shownHeight) > .002f;

        if (light.getShader() == null || shaded != shownTone) {
            shaded = shownTone;
            int full = shownTone & 0xffffff;
            light.setShader(new RadialGradient(0, 0, 1f, new int[] { full | 0x70000000, full | 0x3a000000, full | 0x13000000, full },
                new float[] { 0f, .34f, .7f, 1f }, Shader.TileMode.CLAMP));
        }
        moving |= drawCover(canvas, now, size);
        float reach = size * (.46f + .1f * shownPower);
        light.setAlpha(Math.round(255 * Math.min(1f, shownPower)));
        canvas.save();
        canvas.translate(size / 2f, size * shownHeight);
        canvas.scale(reach, reach);
        canvas.drawCircle(0, 0, 1f, light);
        canvas.restore();

        moving |= drawRelief(canvas, now, size);

        float travel = down + scroll / size * .5f;
        for (int index = 0; index < STARS; index++) {
            float depth = (index % LAYERS + 1f) / LAYERS, place = y[index] - travel * depth * depth;
            place -= (float) Math.floor(place);
            float side = x[index] - along * depth * depth;
            side -= (float) Math.floor(side);
            // Verso il bordo si spengono: entrando e uscendo dal giro non si vede il salto.
            float edge = Math.min(1f, Math.min(Math.min(place, 1f - place), Math.min(side, 1f - side)) * 7f);
            star.setAlpha(Math.round(150 * glow[index] * depth * edge * (1f - .5f * stage)));
            canvas.drawCircle(side * size, place * size, size * (.0011f + .0022f * depth), star);
        }
        if (moving) postInvalidateOnAnimation(); else lastFrame = 0L;
    }
}
