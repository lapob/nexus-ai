package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;

import java.util.Arrays;

/**
 * Tasto tondo di vetro, lo stesso su telefono e orologio. Rosso se spegne. Può portare attorno un anello di luci, una per
 * ogni cosa che comanda: spenta, accesa o, mentre cambia, una scia che la percorre. La luce dell'anello scalda anche il vetro.
 */
@SuppressLint("ViewConstructor")
public class CommandKeyView extends NexusCanvasView {
    public static final int OFF = 0, MOVING = 1, ON = 2;
    public static final int WARM = Color.rgb(246, 205, 160);
    private static final int TRACK = Color.rgb(16, 40, 42);
    private static final long LAP_MS = 1_500L;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG), words = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
    private final RectF ring = new RectF();
    private final NexusUi ui;
    private final int size;
    private final Matrix turning = new Matrix();
    private Shader glass, gleam, cool, warm, trail;
    private NexusGlyphDrawable glyph;
    private String name = "", caption = "";
    private boolean danger, strong, clear, held;
    private int[] lamps = { };
    private float[] lit = { };
    /** Per ogni luce: da quando si accende e quanto dovrebbe metterci; 0 = non si sa. */
    private long[] since = { }, expected = { };
    /** Luci arrivate da un anello che si riempiva: finiscono di crescere da lì, non dal centro. */
    private boolean[] filled = { };
    /** Quanto è acceso l'insieme e quanto è in attesa: convergono piano, il vetro non scatta. */
    private float glow, heat;
    private long lastFrame;

    public CommandKeyView(NexusUi ui, int size) {
        super(ui.context(), ui.motion());
        this.ui = ui;
        this.size = size;
        words.setTextAlign(Paint.Align.CENTER);
        words.setTypeface(ui.strong());
        setClickable(true);
        setFocusable(true);
        setDefaultFocusHighlightEnabled(false);
    }

    public CommandKeyView set(String icon, String description, boolean red, boolean primary) {
        setContentDescription(description);
        if (icon.equals(name) && red == danger && primary == strong) return this;
        name = icon;
        danger = red;
        strong = primary;
        if (glyph != null) glyph.setCallback(null);
        glyph = new NexusGlyphDrawable(motion, icon, red ? NexusUi.DANGER_TEXT : primary ? Color.rgb(211, 242, 241) : Color.rgb(153, 188, 189), Math.round(size * .42f));
        glyph.setCallback(this);
        glass = null;
        invalidate();
        return this;
    }

    /** Solo luce: il tocco è del modulo che lo contiene, di cui segue la pressione. */
    public CommandKeyView asLight() {
        setClickable(false);
        setFocusable(false);
        setDuplicateParentStateEnabled(true);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        return this;
    }

    /** Vetro trasparente: dietro c'è già un nucleo vivo. */
    public CommandKeyView clear() { clear = true; return this; }

    /** Parola sotto il segno: ciò che fa il tocco, oppure i secondi passati. */
    public void setCaption(String value) {
        if (value.equals(caption)) return;
        caption = value;
        invalidate();
    }

    /** Stato delle luci attorno al tasto, in senso orario da in alto a sinistra. */
    public CommandKeyView lamps(int... states) {
        if (Arrays.equals(states, lamps)) return this;
        if (states.length != lamps.length) {
            lit = new float[states.length];
            for (int index = 0; index < states.length; index++) lit[index] = states[index] == ON ? 1f : 0f;
            glow = level();
            trail = null;
            since = new long[states.length];
            expected = new long[states.length];
            filled = new boolean[states.length];
        } else for (int index = 0; index < states.length; index++) {
            if (states[index] == lamps[index]) continue;
            filled[index] = states[index] == ON && lamps[index] == MOVING && paced(index);
            if (filled[index]) lit[index] = progress(index);
        }
        lamps = states.clone();
        invalidate();
        return this;
    }

    /** Passo delle luci in attesa, da dopo {@link #lamps}: inizio (`elapsedRealtime`) e durata prevista. Con entrambi la luce si riempie, senza è una scia. */
    public void pace(long[] started, long[] lasting) {
        for (int index = 0; index < since.length; index++) {
            if (lamps[index] != MOVING) continue;
            since[index] = started[index];
            expected[index] = lasting[index];
            if (paced(index)) invalidate();
        }
    }

    private boolean paced(int index) { return since[index] > 0L && expected[index] > 0L; }

    /** Segue il tempo previsto e rallenta alla fine: se il PC tarda si avvicina al pieno senza mai dirlo prima. */
    private float progress(int index) {
        float part = (SystemClock.elapsedRealtime() - since[index]) / (float) expected[index];
        return Math.max(.02f, Math.min(.985f, part < .85f ? part : 1f - .15f * (float) Math.exp((.85f - part) / .15f)));
    }

    /** In attesa del PC: non risponde al tocco ma resta viva, non sbiadita. */
    public void hold(boolean value) {
        if (value == held) return;
        held = value;
        dim();
    }

    private float level() {
        float sum = 0f;
        for (float value : lit) sum += value;
        return lit.length == 0 ? 0f : sum / lit.length;
    }

    private boolean waiting() {
        for (int lamp : lamps) if (lamp == MOVING) return true;
        return false;
    }

    /** Pausa tra i fotogrammi mentre una luce aspetta: 0 segue lo schermo. */
    protected long waitFrameMs() { return motion.lowBudget() ? 33L : 0L; }

    @Override public void onVisibilityAggregated(boolean visible) { super.onVisibilityAggregated(visible); if (visible) invalidate(); }

    @Override protected boolean verifyDrawable(Drawable who) { return who == glyph || super.verifyDrawable(who); }

    @Override protected void drawableStateChanged() {
        super.drawableStateChanged();
        if (glyph != null) glyph.setState(getDrawableState());
        float scale = isPressed() ? .94f : 1f;
        if (motion.enabled()) animate().scaleX(scale).scaleY(scale).setDuration(motion.duration(isPressed() ? NexusMotion.PRESS : NexusMotion.RELEASE)).start();
        invalidate();
    }

    @Override public void setEnabled(boolean enabled) {
        if (enabled == isEnabled()) return;
        super.setEnabled(enabled);
        dim();
    }

    private void dim() {
        float shown = isEnabled() || held ? 1f : .44f;
        if (motion.enabled() && isShown()) animate().alpha(shown).setDuration(motion.duration(NexusMotion.QUICK)).start(); else setAlpha(shown);
    }

    // #region Tieni premuto e scorri verso una parte

    /** Che cosa succede mentre si sceglie una parte sola. Gli indici seguono le viste date a {@link #aim}. */
    public interface Aim {
        boolean can(int part);
        /** -1: il dito non indica nessuna parte. */
        void point(int part);
        /** Dito alzato; -1 se non ha scelto nulla. */
        void end(int part);
    }

    private static boolean aimingNow;
    private Aim aim;
    private View[] parts = { };
    private boolean touching, aiming;
    private int target = -1;

    /** Vero mentre un dito sceglie: lo scorrimento delle pagine aspetta. */
    public static boolean aimingNow() { return aimingNow; }

    public boolean aiming() { return aiming; }

    public void aim(Aim value, View... toward) {
        aim = value;
        parts = toward;
        setLongClickable(true);
    }

    @Override public boolean performLongClick() {
        boolean any = false;
        if (touching && aim != null) for (int part = 0; part < parts.length; part++) any |= aim.can(part);
        if (!any) return super.performLongClick();
        aiming = aimingNow = true;
        target = -1;
        getParent().requestDisallowInterceptTouchEvent(true);
        feel();
        aim.point(-1);
        return true;
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        boolean ends = action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL;
        touching = !ends;
        if (!aiming) return super.onTouchEvent(event);
        if (action != MotionEvent.ACTION_CANCEL) seek(event.getRawX(), event.getRawY());
        if (!ends) return true;
        MotionEvent cancel = MotionEvent.obtain(event);
        cancel.setAction(MotionEvent.ACTION_CANCEL);
        super.onTouchEvent(cancel);
        cancel.recycle();
        finish(action == MotionEvent.ACTION_UP);
        return true;
    }

    /** Conta la direzione, non la distanza: basta un piccolo scorrimento verso la parte. Sul centro o altrove non si sceglie nulla. */
    private void seek(float x, float y) {
        int[] at = new int[2];
        getLocationOnScreen(at);
        double dx = x - at[0] - size / 2f, dy = y - at[1] - size / 2f, closest = Math.toRadians(45);
        int next = -1;
        if (Math.hypot(dx, dy) > size * .24f) for (int part = 0; part < parts.length; part++) {
            if (!aim.can(part)) continue;
            int[] to = new int[2];
            parts[part].getLocationOnScreen(to);
            double away = Math.atan2(to[1] + parts[part].getHeight() / 2f - at[1] - size / 2f, to[0] + parts[part].getWidth() / 2f - at[0] - size / 2f) - Math.atan2(dy, dx);
            away = Math.abs(Math.atan2(Math.sin(away), Math.cos(away)));
            if (away < closest) { closest = away; next = part; }
        }
        if (next == target) return;
        swell(target, 1f);
        target = next;
        swell(target, 1.05f);
        // Chi ascolta fa sentire quale parte è: qui non serve un altro colpetto.
        aim.point(next);
    }

    private void swell(int part, float scale) {
        if (part < 0) return;
        if (motion.enabled()) parts[part].animate().scaleX(scale).scaleY(scale).setDuration(motion.duration(NexusMotion.QUICK)).start();
        else { parts[part].setScaleX(scale); parts[part].setScaleY(scale); }
    }

    private void finish(boolean chosen) {
        if (!aiming) return;
        int part = chosen && target >= 0 && aim.can(target) ? target : -1;
        swell(target, 1f);
        aiming = aimingNow = false;
        target = -1;
        aim.end(part);
    }

    @Override protected void onDetachedFromWindow() { finish(false); super.onDetachedFromWindow(); }

    // #endregion

    /** Il colpetto del telefono; l'orologio ha il suo. */
    protected void feel() { performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); }

    @Override public boolean performClick() {
        feel();
        return super.performClick();
    }

    @Override public void onInitializeAccessibilityNodeInfo(AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        info.setClassName("android.widget.Button");
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) { setMeasuredDimension(size, size); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (glyph == null) return;
        long now = SystemClock.uptimeMillis();
        float ease = motion.enabled() ? 1f - (float) Math.exp(-6f * (lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f))) : 1f;
        boolean many = lamps.length > 1, waits = waiting();
        float center = size / 2f, radius = center - ui.dp(1) - (lamps.length == 0 ? 0f : size * (many ? .1f : .115f));
        float goal = level(), hot = waits ? 1f : 0f;
        glow += (goal - glow) * ease;
        heat += (hot - heat) * ease;
        boolean moves = Math.abs(goal - glow) > .004f || Math.abs(hot - heat) > .004f;
        if (!moves) { glow = goal; heat = hot; }

        drawGlass(canvas, center, radius);
        if (lamps.length > 0) moves |= drawLamps(canvas, now, ease, many);
        drawSign(canvas, center);

        lastFrame = moves || waits ? now : 0L;
        if (!motion.enabled() || !isShown()) return;
        if (moves || waits && waitFrameMs() == 0L) postInvalidateOnAnimation(); else if (waits) postInvalidateDelayed(waitFrameMs());
    }

    private void drawGlass(Canvas canvas, float center, float radius) {
        if (glass == null) {
            int fill = danger ? Color.rgb(40, 18, 16) : strong ? Color.rgb(9, 44, 45) : Color.rgb(7, 23, 24);
            glass = new LinearGradient(0, center - radius, 0, center + radius, NexusUi.lighten(fill, 16), fill, Shader.TileMode.CLAMP);
            gleam = new LinearGradient(center - radius * .8f, 0, center + radius * .8f, 0, new int[] { 0x00C8FAF8, 0x8CC8FAF8, 0x00C8FAF8 }, null, Shader.TileMode.CLAMP);
            cool = new RadialGradient(center, center, radius, new int[] { NexusUi.ACCENT, NexusUi.ACCENT & 0x00FFFFFF }, null, Shader.TileMode.CLAMP);
            warm = new RadialGradient(center, center, radius, new int[] { WARM, WARM & 0x00FFFFFF }, null, Shader.TileMode.CLAMP);
        }
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(Color.BLACK);
        paint.setShader(glass);
        paint.setAlpha(clear ? 92 : 255);
        canvas.drawCircle(center, center, radius, paint);
        if (!danger && lamps.length > 0) {
            light(canvas, center, radius, cool, 78f * glow * (1f - heat));
            light(canvas, center, radius, warm, 60f * heat);
        }
        paint.setShader(null);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(ui.dp(isFocused() ? 2 : 1));
        paint.setColor(isFocused() || isPressed() ? danger ? Color.argb(190, 244, 170, 150) : Color.argb(190, 120, 236, 233)
            : danger ? Color.argb(84, 232, 153, 132) : Color.argb((strong ? 70 : 44) + Math.round(50 * glow), 120, 226, 223));
        canvas.drawCircle(center, center, radius, paint);
        if (danger) return;
        // Riflesso sul bordo alto: la stessa luce che cade sulle schede.
        float rim = radius - ui.dp(2);
        ring.set(center - rim, center - rim, center + rim, center + rim);
        paint.setColor(Color.BLACK);
        paint.setShader(gleam);
        canvas.drawArc(ring, 205f, 130f, false, paint);
        paint.setShader(null);
    }

    private void light(Canvas canvas, float center, float radius, Shader shader, float alpha) {
        if (alpha < 1f) return;
        paint.setShader(shader);
        paint.setAlpha(Math.round(alpha));
        canvas.drawCircle(center, center, radius, paint);
    }

    /** Le luci accese crescono dal loro centro con un lampo; quella in attesa è una scia. Ferme non chiedono fotogrammi. */
    private boolean drawLamps(Canvas canvas, long now, float ease, boolean many) {
        float stroke = size * (many ? .032f : .05f), inset = stroke * 1.15f + ui.dp(1), part = 360f / lamps.length, full = many ? part - 16f : 360f;
        ring.set(inset, inset, size - inset, size - inset);
        paint.setShader(null);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(many ? Paint.Cap.ROUND : Paint.Cap.BUTT);
        boolean moves = false;
        for (int index = 0; index < lamps.length; index++) {
            float goal = lamps[index] == ON ? 1f : 0f, middle = 210f + part * index;
            lit[index] += (goal - lit[index]) * ease;
            if (Math.abs(goal - lit[index]) < .004f) lit[index] = goal; else moves = true;
            arc(canvas, middle - full / 2f, full, stroke, TRACK, 255);
            if (lit[index] > 0f) {
                float sweep = full * lit[index], start = !filled[index] ? middle - sweep / 2f : many ? middle - full / 2f : 270f, flash = (float) Math.sin(Math.PI * lit[index]);
                arc(canvas, start, sweep, stroke * 2.1f, NexusUi.ACCENT, Math.round(38 + 90 * flash));
                arc(canvas, start, sweep, stroke, NexusUi.ACCENT, 255);
            }
            if (lamps[index] != MOVING) continue;
            if (paced(index)) fill(canvas, many ? middle - full / 2f : 270f, full, full * progress(index), stroke);
            else comet(canvas, now, middle - full / 2f, full, stroke, many);
        }
        paint.setStrokeCap(Paint.Cap.BUTT);
        return moves;
    }

    /** L'anello si riempie: ciò che manca resta in penombra, la punta è la più chiara. */
    private void fill(Canvas canvas, float from, float full, float sweep, float stroke) {
        arc(canvas, from, full, stroke, WARM, 44);
        Paint.Cap cap = paint.getStrokeCap();
        paint.setStrokeCap(Paint.Cap.ROUND);
        arc(canvas, from, sweep, stroke * 1.9f, WARM, 40);
        arc(canvas, from, sweep, stroke, WARM, 235);
        arc(canvas, from + sweep, .1f, stroke * 1.15f, Color.rgb(255, 240, 220), 255);
        paint.setStrokeCap(cap);
    }

    /** Una scia che nasce a un capo e muore all'altro; su un anello intero gira senza fine. Una sfumatura sola, che ruota con la testa. */
    private void comet(Canvas canvas, long now, float from, float full, float stroke, boolean many) {
        float turn = motion.enabled() ? now % LAP_MS / (float) LAP_MS : .62f, tail = many ? full * .62f : 150f;
        float head = many ? from + (full + tail) * turn : from + 360f * turn;
        arc(canvas, from, full, stroke, WARM, 44);
        if (trail == null) {
            float end = tail / 360f;
            // Oltre la testa il colore resta pieno quanto basta alla sua punta tonda; la giuntura della sfumatura sta fuori dal tratto.
            trail = new SweepGradient(size / 2f, size / 2f, new int[] { WARM & 0x00FFFFFF, WARM & 0x00FFFFFF, 0x46F6CDA0, WARM, WARM, WARM & 0x00FFFFFF, WARM & 0x00FFFFFF },
                new float[] { 0f, .1f, .1f + end * .5f, .1f + end, .16f + end, .2f + end, 1f });
        }
        turning.setRotate(head - tail - 36f, size / 2f, size / 2f);
        trail.setLocalMatrix(turning);
        float start = many ? Math.max(from, head - tail) : head - tail, stop = many ? Math.min(from + full, head) : head;
        if (stop <= start) return;
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setShader(trail);
        arc(canvas, start, stop - start, stroke, Color.BLACK, 255);
        paint.setShader(null);
        if (!many) paint.setStrokeCap(Paint.Cap.BUTT);
    }

    private void arc(Canvas canvas, float start, float sweep, float width, int color, int alpha) {
        paint.setStrokeWidth(width);
        paint.setColor(color);
        paint.setAlpha(alpha);
        canvas.drawArc(ring, start, sweep, false, paint);
    }

    private void drawSign(Canvas canvas, float center) {
        boolean spoken = !caption.isEmpty();
        int half = Math.round(size * (spoken ? .155f : .21f)), x = Math.round(center), y = Math.round(center - (spoken ? size * .07f : 0f));
        glyph.setAlpha(lamps.length == 0 ? 255 : Math.round(165 + 90 * Math.max(glow, heat)));
        glyph.setBounds(x - half, y - half, x + half, y + half);
        glyph.draw(canvas);
        if (!spoken) return;
        words.setTextSize(Math.min(size * .1f, 15f * getResources().getDisplayMetrics().scaledDensity));
        words.setColor(ControlCoreView.blend(NexusUi.TEXT, WARM, heat));
        canvas.drawText(caption, center, center + size * .205f, words);
    }
}
