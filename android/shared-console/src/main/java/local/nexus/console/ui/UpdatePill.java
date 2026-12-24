package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.SystemClock;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;

/**
 * Il comando degli aggiornamenti: un elemento solo che si tocca, cerca, racconta l'esito e poi installa. Segno, parole,
 * onda e avanzamento si disegnano qui con lo stesso orologio: niente si rimisura e niente cambia posto mentre si muove.
 */
@SuppressLint("ViewConstructor")
public final class UpdatePill extends NexusCanvasView {
    /** Che cosa dire: una o due righe e, a destra, la parola del comando (vuota se il segno basta o non c'è nulla da toccare). */
    private static final class Words {
        final String title, detail, action;
        StaticLayout head, body;
        Words(String title, String detail, String action) { this.title = title; this.detail = detail; this.action = action; }
        boolean same(Words other) { return title.equals(other.title) && detail.equals(other.detail) && action.equals(other.action); }
    }

    private static final float SWAP_MS = 340f, FILL_MS = 420f;
    private final UpdateSign sign;
    private final TextPaint strong = new TextPaint(Paint.ANTI_ALIAS_FLAG), quiet = new TextPaint(Paint.ANTI_ALIAS_FLAG), verb = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Paint wash = new Paint(Paint.ANTI_ALIAS_FLAG), beam = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path shape = new Path();
    private final Matrix place = new Matrix();
    private final int plate, edge, gap, corner;
    private Words now = new Words("", "", ""), before, waiting, longest;
    /** Righe tenute da parte: crescono se servono e non tornano indietro, così la pagina sotto resta ferma. */
    private int titleRows = 1, detailRows = 1;
    private long swapFrom, fillFrom;
    private float fill = -1f, fillStart, room;
    private RadialGradient pulse;
    private int pulseTone;

    UpdatePill(NexusUi ui, Typeface bold, Typeface regular, Typeface medium) {
        super(ui.context(), ui.motion());
        plate = dp(48);
        edge = dp(14);
        gap = dp(12);
        corner = dp(19);
        sign = new UpdateSign(dp(18));
        float scaled = getResources().getDisplayMetrics().density * getResources().getConfiguration().fontScale;
        letters(strong, bold, 16 * scaled, NexusUi.TEXT, -.011f);
        letters(quiet, regular, 12.5f * scaled, NexusUi.MUTED, .004f);
        letters(verb, medium, 13.5f * scaled, NexusUi.ACCENT, 0f);
        setBackground(ui.pressableSurface(Color.rgb(6, 24, 25), Color.argb(56, 101, 221, 218), true, false));
        ui.yields(this);
        setClickable(true);
        setFocusable(true);
        setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
    }

    private static void letters(TextPaint paint, Typeface face, float size, int color, float spacing) {
        paint.setTypeface(face);
        paint.setTextSize(size);
        paint.setColor(color);
        paint.setLetterSpacing(spacing);
        paint.setFontFeatureSettings("'tnum'");
        paint.setSubpixelText(true);
        paint.setLinearText(true);
    }

    // #region Stato

    /** {@code state}: uno degli stati di {@link UpdateRadarView}. {@code progress}: da 0 a 1, negativo se non c'è un lavoro in corso. */
    public void show(int state, String title, String detail, String action, float progress) { show(state, title, detail, action, action, progress); }

    /** {@code spoken}: il comando per chi ascolta lo schermo, anche quando a vederlo basta il segno. Vuoto se non si tocca. */
    public void show(int state, String title, String detail, String action, String spoken, float progress) {
        long time = SystemClock.uptimeMillis();
        boolean moving = motion.enabled() && isShown() && isLaidOut();
        boolean changed = sign.show(state, time, moving);
        Words next = new Words(title, detail, action);
        if (!next.same(waiting == null ? now : waiting)) {
            // Cambia solo un numero: si aggiorna sul posto. Un cambio in corso finisce prima di dire altro.
            if (moving && swapped(time) < 1f && before != null) waiting = next;
            else say(next, moving && !shape(next).equals(shape(now)) ? time : 0L);
            changed = true;
        }
        if (progress != fill) {
            // Un avanzamento finito resta pieno mentre svanisce; uno nuovo parte da zero.
            fillStart = fill < 0f ? 0f : filled(time);
            if (progress < 0f || fill < 0f && progress == 0f) fillStart = 0f;
            fill = progress;
            fillFrom = moving ? time : 0L;
            changed = true;
        }
        if (!changed) return;
        setEnabled(!spoken.isEmpty());
        setContentDescription(title + (detail.isEmpty() ? "" : ". " + detail) + (spoken.isEmpty() ? "" : ". " + spoken));
        invalidate();
    }

    /** Le frasi più lunghe che potranno comparire: il posto si misura una volta sola, prima. */
    public void expect(String title, String detail, String action) { longest = new Words(title, detail, action); }

    private void say(Words next, long from) {
        before = from == 0L ? null : now;
        now = next;
        waiting = null;
        swapFrom = from;
        if (fit(next)) requestLayout();
    }

    private static String shape(Words words) { return (words.title + words.detail + words.action).replaceAll("[\\d.,]+", ""); }

    private float swapped(long time) { return swapFrom == 0L ? 1f : Math.min(1f, (time - swapFrom) / SWAP_MS); }

    private float filled(long time) {
        float t = fillFrom == 0L ? 1f : Math.min(1f, (time - fillFrom) / FILL_MS), left = 1f - t;
        return fillStart + (Math.max(0f, fill) - fillStart) * (1f - left * left * left);
    }

    // #endregion

    // #region Misura

    /** Impagina queste parole nello spazio che c'è. Vero se servono più righe di quelle tenute da parte. */
    private boolean fit(Words words) {
        if (room <= 0f) return false;
        int width = Math.max(1, Math.round(room - (words.action.isEmpty() ? 0f : verb.measureText(words.action) + gap)));
        words.head = rows(words.title, strong, width, 2);
        words.body = rows(words.detail, quiet, width, 3);
        int titles = Math.max(titleRows, words.head.getLineCount()), details = Math.max(detailRows, words.body.getLineCount());
        boolean grows = titles != titleRows || details != detailRows;
        titleRows = titles;
        detailRows = details;
        return grows;
    }

    private static StaticLayout rows(String text, TextPaint paint, int width, int most) {
        return StaticLayout.Builder.obtain(text, 0, text.length(), paint, width).setIncludePad(false).setMaxLines(most).setEllipsize(TextUtils.TruncateAt.END).build();
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec);
        float space = width - edge * 2f - plate - gap;
        if (space != room) {
            room = space;
            if (longest != null) fit(longest);
            fit(now);
            if (before != null) fit(before);
        }
        float text = titleRows * strong.getFontSpacing() + dp(4) + detailRows * quiet.getFontSpacing();
        setMeasuredDimension(width, Math.round(Math.max(plate, text) + dp(24)));
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        shape.rewind();
        shape.addRoundRect(0f, 0f, width, height, corner, corner, Path.Direction.CW);
        beam.setShader(new LinearGradient(0f, 0f, 1f, 0f, new int[] { Color.argb(20, 75, 231, 233), Color.argb(64, 109, 224, 221), Color.argb(110, 206, 250, 247) }, new float[] { 0f, .9f, 1f }, Shader.TileMode.CLAMP));
    }

    // #endregion

    // #region Disegno

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long time = SystemClock.uptimeMillis();
        boolean moving = motion.enabled(), more = false;
        float centreX = edge + plate / 2f, centreY = getHeight() / 2f;

        float settled = sign.settled(time), spread = Math.max(0f, (settled - .4f) / .6f);
        boolean washing = settled < 1f && spread > 0f;
        if (fill >= 0f || washing) {
            canvas.save();
            canvas.clipPath(shape);
            if (fill >= 0f) {
                float width = Math.max(1f, getWidth() * filled(time));
                place.setScale(width, 1f);
                beam.getShader().setLocalMatrix(place);
                canvas.drawRect(0f, 0f, width, getHeight(), beam);
                more = fillFrom != 0L && time - fillFrom < FILL_MS;
            }
            // L'onda dell'esito esce dal segno e attraversa tutto il comando, una volta.
            if (washing) wash(canvas, centreX, centreY, spread);
            canvas.restore();
        }

        canvas.save();
        canvas.translate(centreX, centreY);
        more |= sign.draw(canvas, time, moving);
        canvas.restore();

        float share = swapped(time);
        if (share < 1f && before != null) {
            more = true;
            // Chi esce sale e si spegne nella prima metà; chi entra arriva da sotto nella seconda, toccandosi appena.
            float out = Math.min(1f, share / .5f), in = Math.max(0f, (share - .3f) / .7f);
            in = 1f - (1f - in) * (1f - in) * (1f - in);
            write(canvas, before, now, 1f - out, -dp(5) * out * out);
            write(canvas, now, before, in, dp(7) * (1f - in));
        } else {
            before = null;
            swapFrom = 0L;
            write(canvas, now, null, 1f, 0f);
            if (waiting != null) { say(waiting, moving ? time : 0L); more = true; }
        }
        if (more && moving) postInvalidateOnAnimation();
    }

    private void wash(Canvas canvas, float x, float y, float spread) {
        int tone = sign.tone();
        if (pulse == null || pulseTone != tone) {
            pulseTone = tone;
            int light = Color.argb(44, Color.red(tone), Color.green(tone), Color.blue(tone));
            pulse = new RadialGradient(0f, 0f, 1f, new int[] { Color.TRANSPARENT, Color.TRANSPARENT, light, Color.TRANSPARENT }, new float[] { 0f, .55f, .85f, 1f }, Shader.TileMode.CLAMP);
            wash.setShader(pulse);
        }
        float left = 1f - spread, reach = plate * .5f + getWidth() * 1.15f * (1f - left * left);
        place.setScale(reach, reach);
        place.postTranslate(x, y);
        pulse.setLocalMatrix(place);
        wash.setAlpha(Math.round(255 * left));
        canvas.drawRect(0f, 0f, getWidth(), getHeight(), wash);
    }

    /** Una riga uguale prima e dopo resta ferma: si muove solo ciò che cambia. */
    private void write(Canvas canvas, Words words, Words other, float alpha, float shift) {
        if (words.head == null) return;
        boolean leaving = other == now;
        float x = edge + plate + gap, tall = words.head.getHeight() + (words.detail.isEmpty() ? 0f : dp(4) + words.body.getHeight()), top = (getHeight() - tall) / 2f;
        boolean steady = other != null && other.head != null && words.head.getHeight() == other.head.getHeight() && words.body.getHeight() == other.body.getHeight();
        line(canvas, words.head, strong, 255, x, top, alpha, shift, steady && words.title.equals(other.title), leaving);
        line(canvas, words.body, quiet, Color.alpha(NexusUi.MUTED), x, top + words.head.getHeight() + dp(4), alpha, shift, steady && words.detail.equals(other.detail), leaving);
        if (words.action.isEmpty()) return;
        boolean kept = other != null && words.action.equals(other.action);
        if (kept && leaving) return;
        verb.setAlpha(Math.round(255 * (kept ? 1f : alpha)));
        canvas.drawText(words.action, getWidth() - edge - verb.measureText(words.action), getHeight() / 2f - (verb.ascent() + verb.descent()) / 2f + (kept ? 0f : shift), verb);
    }

    private static void line(Canvas canvas, StaticLayout text, TextPaint paint, int full, float x, float y, float alpha, float shift, boolean kept, boolean leaving) {
        if (kept && leaving) return;
        paint.setAlpha(Math.round(full * (kept ? 1f : alpha)));
        canvas.save();
        canvas.translate(x, y + (kept ? 0f : shift));
        text.draw(canvas);
        canvas.restore();
    }

    // #endregion

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName(Button.class.getName());
    }
}
