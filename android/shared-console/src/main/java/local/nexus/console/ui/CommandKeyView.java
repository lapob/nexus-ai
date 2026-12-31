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
    private NexusGlyphDrawable glyph, former;
    /** Da 0 a 1 mentre il segno nuovo prende il posto di quello di prima. */
    private float swapped = 1f;
    private String name = "", caption = "", leaving = "";
    private boolean danger, strong, clear, held;
    private int[] lamps = { };
    private float[] lit = { };
    /** Per ogni luce: da quando si accende e quanto dovrebbe metterci; 0 = non si sa. */
    private long[] since = { }, expected = { };
    /** Per ogni luce, da 0 a 1: quanto è in attesa, quanto si conosce il suo passo, il chiarore dell'arrivo. Sfumano tutte: nessuno stato compare o sparisce di colpo. */
    private float[] wait = { }, sure = { }, bloom = { };
    /** Cresce e cala da un capo, non dal centro; e, in attesa, se si sta spegnendo. */
    private boolean[] edge = { }, falls = { };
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
    }

    public CommandKeyView set(String icon, String description, boolean red, boolean primary) {
        setContentDescription(description);
        if (icon.equals(name) && red == danger && primary == strong) return this;
        boolean swaps = glyph != null && !icon.equals(name) && motion.enabled() && isShown();
        former = swaps ? glyph : null;
        swapped = swaps ? 0f : 1f;
        name = icon;
        danger = red;
        strong = primary;
        if (glyph != null) glyph.setCallback(null);
        glass = null;
        glyph = new NexusGlyphDrawable(motion, icon, red ? NexusUi.DANGER_TEXT : primary ? Color.rgb(211, 242, 241) : Color.rgb(153, 188, 189), Math.round(size * .42f));
        glyph.setCallback(this);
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
        // Con il segno che cambia, anche la parola di prima esce mentre entra la nuova.
        if (swapped < 1f && leaving.isEmpty()) leaving = caption;
        caption = value;
        // Solo scegliendo la parola entra piano: i secondi che passano non lampeggiano.
        if (open > .05f || aiming) spoken = 0f;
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
            wait = new float[states.length];
            sure = new float[states.length];
            bloom = new float[states.length];
            edge = new boolean[states.length];
            falls = new boolean[states.length];
            for (int index = 0; index < states.length; index++) wait[index] = states[index] == MOVING ? 1f : 0f;
        } else for (int index = 0; index < states.length; index++) {
            if (states[index] == lamps[index]) continue;
            if (states[index] == MOVING) {
                falls[index] = lamps[index] == ON;
                since[index] = expected[index] = 0L;
            } else if (states[index] == ON && lamps[index] == MOVING) bloom[index] = 1f;
        }
        lamps = states.clone();
        invalidate();
        return this;
    }

    /** Passo delle luci in attesa, da dopo {@link #lamps}: inizio (`elapsedRealtime`) e durata prevista. Con entrambi la luce si riempie o si svuota, senza è una scia. */
    public void pace(long[] started, long[] lasting) {
        for (int index = 0; index < since.length; index++) {
            if (lamps[index] != MOVING) continue;
            since[index] = started[index];
            expected[index] = lasting[index];
            if (!paced(index)) continue;
            // Se il passo si conosce già alla partenza la scia non si vede nemmeno.
            if (wait[index] < .05f) sure[index] = 1f;
            if (lit[index] < .02f || lit[index] > .98f) edge[index] = true;
            invalidate();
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

    @Override protected boolean verifyDrawable(Drawable who) { return who == glyph || Arrays.asList(signs).contains(who) || super.verifyDrawable(who); }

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
        /** Verso dove tira il dito e quanto, tra -1 e 1: chi ha un nucleo vivo dietro al tasto lo fa pendere. */
        default void lean(float x, float y) { }
    }

    private static boolean aimingNow;
    private Aim aim;
    private View[] parts = { };
    private boolean touching, aiming;
    private int target = -1;
    /** Sotto questo tempo un tocco fermo resta un tocco, anche se la scelta si era già aperta. */
    private static final long TAP_MS = 450L, HOLD_MS = 230L;
    private long touchedAt;
    private boolean pointed;
    /** Scelta fatta con la corona: il dito fermo sul nucleo non la disfa, finché non si sposta davvero da qui. */
    private boolean crowned;
    private float crownX, crownY, fingerX, fingerY;
    /** Segni delle parti: al centro prendono il posto di quello del tasto mentre il dito le indica. */
    private NexusGlyphDrawable[] signs = { };
    private float[] shownSigns = { };
    /** Lente di luce sull'anello: segue il dito con una molla e si aggancia alla parte. */
    private Shader lens, spot;
    private float open, angle, angleSpeed, pull, pullSpeed, wantedAngle, wantedPull, shade = 1f, spoken = 1f;
    private final Runnable early = () -> { if (touching && !aiming) beginAim(); };

    /** Vero mentre un dito sceglie: lo scorrimento delle pagine aspetta. */
    public static boolean aimingNow() { return aimingNow; }

    public boolean aiming() { return aiming; }

    /** I segni e le viste delle parti stanno nello stesso ordine. */
    public void aim(Aim value, String[] icons, View... toward) {
        aim = value;
        parts = toward;
        signs = new NexusGlyphDrawable[icons.length];
        shownSigns = new float[icons.length];
        for (int index = 0; index < icons.length; index++) {
            signs[index] = new NexusGlyphDrawable(motion, icons[index], Color.rgb(226, 252, 251), Math.round(size * .42f));
            signs[index].setCallback(this);
        }
        setLongClickable(true);
    }

    @Override public boolean performLongClick() { return aiming || beginAim() || super.performLongClick(); }

    private boolean beginAim() {
        boolean any = false;
        if (touching && aim != null) for (int part = 0; part < parts.length; part++) any |= aim.can(part);
        if (!any) return false;
        aiming = aimingNow = true;
        pointed = crowned = false;
        target = -1;
        wantedPull = 0f;
        invalidate();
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
        if (action == MotionEvent.ACTION_DOWN && aim != null) { touchedAt = event.getEventTime(); postDelayed(early, HOLD_MS); }
        if (ends) removeCallbacks(early);
        fingerX = event.getRawX();
        fingerY = event.getRawY();
        if (!aiming) return super.onTouchEvent(event);
        if (crowned && Math.hypot(fingerX - crownX, fingerY - crownY) > size * .2f) crowned = false;
        if (!crowned && action != MotionEvent.ACTION_CANCEL) seek(event.getRawX(), event.getRawY());
        if (!ends) return true;
        MotionEvent cancel = MotionEvent.obtain(event);
        cancel.setAction(MotionEvent.ACTION_CANCEL);
        super.onTouchEvent(cancel);
        cancel.recycle();
        boolean tap = action == MotionEvent.ACTION_UP && !pointed && event.getEventTime() - touchedAt < TAP_MS;
        finish(action == MotionEvent.ACTION_UP);
        if (tap && isEnabled()) performClick();
        return true;
    }

    /** Conta la direzione, non la distanza: basta un piccolo scorrimento verso la parte. Sul centro o altrove non si sceglie nulla. */
    private void seek(float x, float y) {
        int[] at = new int[2];
        getLocationOnScreen(at);
        double dx = x - at[0] - size / 2f, dy = y - at[1] - size / 2f, closest = Math.toRadians(45), finger = Math.atan2(dy, dx), magnet = finger, reach = Math.hypot(dx, dy) / (size * .24f);
        int next = -1;
        if (reach > 1) for (int part = 0; part < parts.length; part++) {
            if (!aim.can(part)) continue;
            int[] to = new int[2];
            parts[part].getLocationOnScreen(to);
            double side = Math.atan2(to[1] + parts[part].getHeight() / 2f - at[1] - size / 2f, to[0] + parts[part].getWidth() / 2f - at[0] - size / 2f) - finger;
            side = Math.atan2(Math.sin(side), Math.cos(side));
            // Chi è già scelto resiste un poco: sul confine tra due parti la scelta non balla.
            double away = Math.abs(side) - (part == target ? Math.toRadians(8) : 0);
            if (away < closest) { closest = away; next = part; magnet = finger + side * .7; }
        }
        wantedAngle = (float) Math.toDegrees(magnet);
        wantedPull = next >= 0 ? 1f : (float) Math.min(.4, reach * .4);
        if (pull < .05f) { angle = wantedAngle; angleSpeed = 0f; }
        aim.lean((float) Math.cos(magnet) * wantedPull, (float) Math.sin(magnet) * wantedPull);
        invalidate();
        choose(next);
    }

    private void choose(int next) {
        if (next == target) return;
        target = next;
        pointed |= next >= 0;
        pose(next);
        // Chi ascolta fa sentire quale parte è: qui non serve un altro colpetto.
        aim.point(next);
    }

    public boolean touched() { return touching; }

    /** Uno scatto di corona col dito fermo sul nucleo: la parte dopo, o prima, da sinistra a destra. Il dito non copre ciò che si sceglie. */
    public void turn(int step) {
        if (!aiming && !beginAim()) return;
        java.util.List<Integer> open = new java.util.ArrayList<>();
        int[] to = new int[2];
        float[] across = new float[parts.length];
        for (int part = 0; part < parts.length; part++) {
            parts[part].getLocationOnScreen(to);
            across[part] = to[0] + parts[part].getWidth() * parts[part].getScaleX() / 2f;
            if (aim.can(part)) open.add(part);
        }
        if (open.isEmpty()) return;
        open.sort((a, b) -> Float.compare(across[a], across[b]));
        int at = open.indexOf(target), next = open.get(at < 0 ? step > 0 ? 0 : open.size() - 1 : Math.max(0, Math.min(open.size() - 1, at + step)));
        crowned = true;
        crownX = fingerX;
        crownY = fingerY;
        int[] here = new int[2];
        getLocationOnScreen(here);
        parts[next].getLocationOnScreen(to);
        wantedAngle = (float) Math.toDegrees(Math.atan2(to[1] + parts[next].getHeight() / 2f - here[1] - size / 2f, across[next] - here[0] - size / 2f));
        wantedPull = 1f;
        if (pull < .05f) { angle = wantedAngle; angleSpeed = 0f; }
        aim.lean((float) Math.cos(Math.toRadians(wantedAngle)), (float) Math.sin(Math.toRadians(wantedAngle)));
        invalidate();
        choose(next);
    }

    /** La parte indicata viene avanti, le altre le lasciano il posto; con -1 tornano tutte uguali. */
    private void pose(int front) {
        for (int part = 0; part < parts.length; part++) {
            float scale = front < 0 ? 1f : part == front ? 1.07f : .95f;
            if (motion.enabled()) parts[part].animate().setStartDelay(0L).scaleX(scale).scaleY(scale).setDuration(motion.duration(NexusMotion.SPRING)).setInterpolator(motion.spring()).start();
            else { parts[part].setScaleX(scale); parts[part].setScaleY(scale); }
        }
    }

    /** Un passo della molla di lente, segni e parola; vero finché qualcosa si muove. */
    private boolean followAim(float dt) {
        if (signs.length == 0) return false;
        // Dopo un fotogramma perso la molla riprende da dov'era, senza strappi.
        dt = Math.min(dt, .033f);
        if (!motion.enabled()) {
            open = aiming ? 1f : 0f;
            pull = wantedPull;
            angle = wantedAngle;
            spoken = 1f;
            for (int index = 0; index < signs.length; index++) shownSigns[index] = index == target ? 1f : 0f;
            return false;
        }
        float goal = aiming ? 1f : 0f, turn = (wantedAngle - angle) % 360f;
        if (turn > 180f) turn -= 360f; else if (turn < -180f) turn += 360f;
        open += (goal - open) * (1f - (float) Math.exp(-10f * dt));
        angleSpeed += (turn * 420f - angleSpeed * 30f) * dt;
        angle += angleSpeed * dt;
        pullSpeed += ((wantedPull - pull) * 420f - pullSpeed * 28f) * dt;
        pull += pullSpeed * dt;
        spoken += (1f - spoken) * (1f - (float) Math.exp(-13f * dt));
        boolean moves = aiming || open > .004f || spoken < .99f;
        for (int index = 0; index < signs.length; index++) {
            float shown = index == target ? 1f : 0f;
            shownSigns[index] += (shown - shownSigns[index]) * (1f - (float) Math.exp(-15f * dt));
            if (Math.abs(shown - shownSigns[index]) < .01f) shownSigns[index] = shown; else moves = true;
        }
        if (!moves) { open = pull = pullSpeed = angleSpeed = 0f; spoken = 1f; }
        return moves;
    }

    /** Luce dentro il vetro dal lato del dito e, sull'anello, un arco che sfuma ai capi. */
    private void drawLens(Canvas canvas, float center, float radius) {
        float amount = open * Math.max(0f, Math.min(1.15f, pull));
        if (amount < .01f) return;
        double way = Math.toRadians(angle);
        // La luce resta dentro il vetro: sfuma a zero prima del bordo.
        float reach = radius * .62f, away = radius * .36f;
        if (spot == null) spot = new android.graphics.RadialGradient(0f, 0f, 1f, new int[] { 0xb04BE7E9, 0x5a4BE7E9, 0x1c4BE7E9, 0x004BE7E9 }, new float[] { 0f, .3f, .65f, 1f }, Shader.TileMode.CLAMP);
        canvas.save();
        canvas.translate(center + (float) Math.cos(way) * away, center + (float) Math.sin(way) * away);
        canvas.scale(reach, reach);
        paint.setStyle(Paint.Style.FILL);
        paint.setShader(spot);
        paint.setAlpha(Math.min(255, Math.round(255 * amount)));
        canvas.drawCircle(0f, 0f, 1f, paint);
        paint.setShader(null);
        canvas.restore();
        if (lens == null) lens = new SweepGradient(center, center, new int[] { 0x004BE7E9, 0x004BE7E9, NexusUi.ACCENT, Color.rgb(232, 255, 254), NexusUi.ACCENT, 0x004BE7E9, 0x004BE7E9 },
            new float[] { 0f, .39f, .455f, .5f, .545f, .61f, 1f });
        turning.setRotate(angle - 180f, center, center);
        lens.setLocalMatrix(turning);
        float stroke = size * .032f, half = 39f * Math.min(1f, .5f + .5f * amount);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.BUTT);
        paint.setShader(lens);
        arc(canvas, angle - half, half * 2f, stroke * 2.2f, Color.BLACK, Math.min(255, Math.round(80 * amount)));
        arc(canvas, angle - half, half * 2f, stroke * 1.25f, Color.BLACK, Math.min(255, Math.round(255 * amount)));
        paint.setShader(null);
    }

    private void finish(boolean chosen) {
        if (!aiming) return;
        int part = chosen && target >= 0 && aim.can(target) ? target : -1;
        pose(-1);
        aiming = aimingNow = false;
        target = -1;
        wantedPull = 0f;
        aim.lean(0f, 0f);
        aim.end(part);
        invalidate();
    }

    @Override protected void onDetachedFromWindow() { removeCallbacks(early); finish(false); super.onDetachedFromWindow(); }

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
        float dt = lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f), ease = motion.enabled() ? 1f - (float) Math.exp(-6f * dt) : 1f;
        boolean many = lamps.length > 1, waits = waiting();
        float center = size / 2f, radius = center - ui.dp(1) - (lamps.length == 0 ? 0f : size * (many ? .1f : .115f));
        float goal = level(), hot = waits ? 1f : 0f;
        glow += (goal - glow) * ease;
        heat += (hot - heat) * ease;
        boolean moves = Math.abs(goal - glow) > .004f || Math.abs(hot - heat) > .004f;
        if (!moves) { glow = goal; heat = hot; }
        moves |= followAim(dt);
        if (swapped < 1f) {
            swapped = motion.enabled() ? swapped + (1f - swapped) * (1f - (float) Math.exp(-11f * dt)) : 1f;
            if (swapped > .995f) { swapped = 1f; former = null; leaving = ""; } else moves = true;
        }

        drawGlass(canvas, center, radius);
        // Mentre si sceglie le luci dello stato fanno un passo indietro.
        shade = 1f - .55f * open;
        if (lamps.length > 0) moves |= drawLamps(canvas, now, ease, many);
        shade = 1f;
        drawLens(canvas, center, radius);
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

    /** Ogni luce è un arco solo, che cresce, cala e cambia colore senza stacchi; se il suo passo non si conosce, sopra corre una scia. Ferme non chiedono fotogrammi. */
    private boolean drawLamps(Canvas canvas, long now, float ease, boolean many) {
        float stroke = size * (many ? .032f : .05f), inset = stroke * 1.15f + ui.dp(1), part = 360f / lamps.length, full = many ? part - 16f : 360f;
        ring.set(inset, inset, size - inset, size - inset);
        paint.setShader(null);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(many ? Paint.Cap.ROUND : Paint.Cap.BUTT);
        boolean moves = false;
        for (int index = 0; index < lamps.length; index++) {
            boolean changing = lamps[index] == MOVING, known = changing && paced(index);
            float goal = known ? falls[index] ? 1f - progress(index) : progress(index) : lamps[index] == ON ? 1f : 0f, middle = 210f + part * index;
            lit[index] += (goal - lit[index]) * ease;
            // Chi segue il tempo è sempre un soffio indietro: non basta a chiedere fotogrammi in più.
            if (Math.abs(goal - lit[index]) > (changing ? .03f : .004f)) moves = true; else if (!changing) lit[index] = goal;
            moves |= toward(wait, index, changing ? 1f : 0f, ease) | changing && toward(sure, index, known ? 1f : 0f, ease) | toward(bloom, index, 0f, ease * .5f);
            float from = middle - full / 2f, tint = wait[index] * sure[index];
            arc(canvas, from, full, stroke, TRACK, 255);
            if (wait[index] > 0f) arc(canvas, from, full, stroke, WARM, Math.round(44 * wait[index]));
            if (lit[index] > 0f) {
                float sweep = full * lit[index], start = !edge[index] ? middle - sweep / 2f : many ? from : 270f, flash = Math.max((float) Math.sin(Math.PI * lit[index]) * (1f - tint), bloom[index]);
                int color = ControlCoreView.blend(NexusUi.ACCENT, WARM, tint);
                Paint.Cap cap = paint.getStrokeCap();
                if (tint > 0f) paint.setStrokeCap(Paint.Cap.ROUND);
                arc(canvas, start, sweep, stroke * 2.1f, color, Math.round(38 + 90 * flash));
                arc(canvas, start, sweep, stroke, color, 255);
                if (edge[index] && tint > 0f) arc(canvas, start + sweep, .1f, stroke * 1.15f, Color.rgb(255, 240, 220), Math.round(255 * tint));
                paint.setStrokeCap(cap);
            }
            float trailing = wait[index] * (1f - sure[index]);
            if (trailing > 0f) comet(canvas, now, from, full, stroke, many, trailing);
        }
        paint.setStrokeCap(Paint.Cap.BUTT);
        return moves;
    }

    /** Un passo verso la meta; vero finché non ci arriva. */
    private static boolean toward(float[] values, int index, float goal, float ease) {
        values[index] += (goal - values[index]) * ease;
        if (Math.abs(goal - values[index]) >= .01f) return true;
        values[index] = goal;
        return false;
    }

    /** Una scia che nasce a un capo e muore all'altro; su un anello intero gira senza fine. Una sfumatura sola, che ruota con la testa. */
    private void comet(Canvas canvas, long now, float from, float full, float stroke, boolean many, float shown) {
        float turn = motion.enabled() ? now % LAP_MS / (float) LAP_MS : .62f, tail = many ? full * .62f : 150f;
        float head = many ? from + (full + tail) * turn : from + 360f * turn;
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
        arc(canvas, start, stop - start, stroke, Color.BLACK, Math.round(255 * shown));
        paint.setShader(null);
        if (!many) paint.setStrokeCap(Paint.Cap.BUTT);
    }

    private void arc(Canvas canvas, float start, float sweep, float width, int color, int alpha) {
        paint.setStrokeWidth(width);
        paint.setColor(color);
        paint.setAlpha(Math.round(alpha * shade));
        canvas.drawArc(ring, start, sweep, false, paint);
    }

    private void drawSign(Canvas canvas, float center) {
        boolean written = !caption.isEmpty();
        float half = size * (written ? .155f : .21f), y = center - (written ? size * .07f : 0f), other = 0f;
        for (float shown : shownSigns) other = Math.max(other, shown);
        int bright = lamps.length == 0 ? 255 : Math.round(165 + 90 * Math.max(glow, heat));
        sign(canvas, glyph, center, y, half, (1f - other) * swapped, bright);
        if (former != null) sign(canvas, former, center, y, half, (1f - other) * (1f - swapped), bright);
        for (int index = 0; index < signs.length; index++) sign(canvas, signs[index], center, y, half, shownSigns[index], 255);
        if (!written) return;
        words.setTextSize(Math.min(size * .1f, 15f * getResources().getDisplayMetrics().scaledDensity));
        words.setColor(ControlCoreView.blend(NexusUi.TEXT, WARM, heat));
        if (!leaving.isEmpty()) {
            words.setAlpha(Math.round(255 * Math.max(0f, 1f - 2f * swapped)));
            canvas.drawText(leaving, center, center + size * (.205f - .035f * swapped), words);
        }
        float shown = leaving.isEmpty() ? spoken : Math.max(0f, 2f * swapped - 1f);
        words.setAlpha(Math.round(255 * shown));
        canvas.drawText(caption, center, center + size * (.205f + .035f * (1f - shown)), words);
    }

    /** Un segno lascia il posto all'altro: chi esce si raccoglie, chi entra cresce. */
    private static void sign(Canvas canvas, NexusGlyphDrawable sign, float x, float y, float half, float shown, int alpha) {
        if (shown < .01f) return;
        int reach = Math.round(half * (.6f + .4f * shown)), left = Math.round(x), top = Math.round(y);
        sign.setAlpha(Math.round(alpha * shown));
        sign.setBounds(left - reach, top - reach, left + reach, top + reach);
        sign.draw(canvas);
    }
}
