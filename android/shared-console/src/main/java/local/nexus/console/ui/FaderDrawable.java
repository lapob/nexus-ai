package local.nexus.console.ui;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.SystemClock;
import android.view.View;

/**
 * Un cursore di livello dentro una capsula, lo stesso su telefono e orologio: il riempimento dice dove sta il cursore, la
 * luce che corre sul fondo quanto suono passa adesso, con una tacca che trattiene il picco. Fermo non chiede fotogrammi.
 */
public final class FaderDrawable extends Drawable {
    private static final int TRACK = Color.rgb(10, 27, 29), EDGE = Color.argb(34, 120, 226, 223);
    private static final long HOLD_MS = 700L;
    /** Quanto dura l'ultimo livello se non ne arriva un altro: una rete lenta non lascia una luce accesa. */
    private static final long STALE_MS = 700L;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF shape = new RectF();
    private final Motion motion;
    private final float unit, corner;
    private final Runnable next = this::invalidateSelf;
    private Shader calm, bright, edge;
    private float clearFrom = Float.MAX_VALUE, clearTo, aside = Float.NaN;
    private View words;
    private float gain = -1f, gainGoal, live, liveGoal, peak;
    private long lastFrame, liveAt, peakAt;
    private boolean dim, lit, pressed;

    /** `corner`: raggio degli angoli in dp. */
    public FaderDrawable(NexusUi ui, int corner) {
        motion = ui.motion();
        unit = ui.dp(1);
        this.corner = corner * unit;
    }

    /** Posizione del cursore tra 0 e 100; `silent`: il canale è muto. */
    public void setGain(float percent, boolean silent) {
        float goal = Math.max(0f, Math.min(1f, percent / 100f));
        if (goal == gainGoal && silent == dim && gain >= 0f) return;
        gainGoal = goal;
        dim = silent;
        if (gain < 0f || !motion.enabled()) gain = goal;
        invalidateSelf();
    }

    /** Il cursore sta sotto il dito: lo segue senza rincorsa. */
    public void hold(float percent) { gainGoal = gain = Math.max(0f, Math.min(1f, percent / 100f)); invalidateSelf(); }

    /** Il suono di adesso, tra 0 e 100. */
    public void setLive(int percent) {
        liveAt = SystemClock.uptimeMillis();
        float goal = Math.max(0f, Math.min(1f, percent / 100f));
        if (goal == liveGoal && goal == live) return;
        liveGoal = goal;
        invalidateSelf();
    }

    /** Tratto occupato dal valore scritto: quando il cursore ci arriva il valore gli lascia il posto, vedi {@link #aside()}. */
    public void setClear(float from, float to) { clearFrom = from; clearTo = to; }

    /** Come sopra per una vista figlia, che si sposta da sola. */
    public void setWords(View view) { words = view; }

    /** Di quanto il valore si scosta per non stare a cavallo del cursore. */
    public float aside() { return Float.isNaN(aside) ? 0f : aside; }

    private boolean yield(float end, float dt) {
        if (words != null) {
            float left = 0f;
            for (View part = words; part != getCallback() && part.getParent() instanceof View; part = (View) part.getParent()) left += part.getLeft();
            setClear(left, left + words.getWidth());
        }
        float gap = 7f * unit, goal = end > clearFrom - gap && end < clearTo + gap ? end - gap - clearTo : 0f;
        aside = Float.isNaN(aside) || !motion.enabled() ? goal : aside + (goal - aside) * (1f - (float) Math.exp(-20f * dt));
        boolean moves = Math.abs(goal - aside) > .3f;
        if (!moves) aside = goal;
        if (words != null) words.setTranslationX(aside);
        return moves;
    }

    /** Bordo acceso: scelto, o sotto il dito. */
    public void setLit(boolean value) { if (value == lit) return; lit = value; invalidateSelf(); }

    @Override public boolean isStateful() { return true; }

    @Override protected boolean onStateChange(int[] states) {
        boolean now = false;
        for (int state : states) now |= state == android.R.attr.state_pressed || state == android.R.attr.state_focused;
        if (now == pressed) return false;
        pressed = now;
        invalidateSelf();
        return true;
    }

    @Override protected void onBoundsChange(Rect bounds) {
        calm = new LinearGradient(bounds.left, 0, bounds.right, 0, Color.rgb(12, 56, 58), Color.rgb(26, 112, 113), Shader.TileMode.CLAMP);
        edge = new LinearGradient(bounds.left, 0, bounds.right, 0, Color.rgb(96, 214, 212), Color.rgb(142, 244, 240), Shader.TileMode.CLAMP);
        bright = new LinearGradient(bounds.left, 0, bounds.right, 0, new int[] { Color.rgb(52, 176, 176), Color.rgb(112, 238, 234), Color.rgb(246, 214, 160), Color.rgb(244, 140, 112) },
            new float[] { 0f, .7f, .86f, 1f }, Shader.TileMode.CLAMP);
    }

    @Override public void draw(Canvas canvas) {
        long now = SystemClock.uptimeMillis();
        float dt = lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f);
        boolean moves = follow(now, dt);
        Rect box = getBounds();
        shape.set(box);
        float width = box.width(), end = box.left + width * Math.max(0f, gain);
        moves |= yield(end, dt);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(TRACK);
        canvas.drawRoundRect(shape, corner, corner, paint);
        if (gain > .002f) {
            part(canvas, box.left, box.top, end, box.bottom, calm, dim ? 96 : 255);
            // Il filo del cursore: dove si afferra.
            if (gain < .995f) part(canvas, end - 2f * unit, box.top, end, box.bottom, edge, dim ? 90 : 230);
        }
        if (live > .004f) {
            float reach = box.left + width * live;
            part(canvas, box.left, box.top, reach, box.bottom, bright, dim ? 16 : 34);
            part(canvas, box.left, box.bottom - 3.5f * unit, reach, box.bottom, bright, dim ? 90 : 255);
        }
        if (peak > .01f) {
            float at = box.left + width * peak;
            part(canvas, at - 2f * unit, box.bottom - 9f * unit, at, box.bottom, bright, Math.round((dim ? 80 : 230) * Math.min(1f, peak * 8f)));
        }
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(lit || pressed ? 1.6f * unit : unit);
        paint.setColor(lit || pressed ? NexusUi.ACCENT : EDGE);
        float half = paint.getStrokeWidth() / 2f;
        shape.inset(half, half);
        canvas.drawRoundRect(shape, corner - half, corner - half, paint);
        lastFrame = moves ? now : 0L;
        if (moves) scheduleSelf(next, now + 1L);
    }

    /** La stessa capsula, vista solo da qui a lì: gli angoli restano sempre giusti. */
    private void part(Canvas canvas, float left, float top, float right, float bottom, Shader shader, int alpha) {
        canvas.save();
        canvas.clipRect(left, top, right, bottom);
        paint.setColor(Color.BLACK);
        paint.setShader(shader);
        paint.setAlpha(alpha);
        canvas.drawRoundRect(shape, corner, corner, paint);
        paint.setShader(null);
        canvas.restore();
    }

    /** Sale di scatto e scende con calma, come un vero indicatore; vero finché qualcosa si muove. */
    private boolean follow(long now, float dt) {
        if (gain < 0f) gain = gainGoal;
        gain += (gainGoal - gain) * (1f - (float) Math.exp(-14f * dt));
        boolean moves = Math.abs(gainGoal - gain) > .002f;
        if (!moves) gain = gainGoal;
        if (liveGoal > 0f && now - liveAt > STALE_MS) liveGoal = 0f;
        live += (liveGoal - live) * (1f - (float) Math.exp((liveGoal > live ? -38f : -9f) * dt));
        if (Math.abs(liveGoal - live) < .003f) live = liveGoal;
        if (live >= peak) { peak = live; peakAt = now; }
        else if (now - peakAt > HOLD_MS) peak = Math.max(live, peak - .55f * dt);
        // Finché c'è suono si resta svegli: è così che la luce si spegne da sola se smettono di arrivare notizie.
        return moves || live > 0f || liveGoal > 0f || peak > .01f;
    }

    @Override public void setAlpha(int alpha) { }
    @Override public void setColorFilter(ColorFilter filter) { }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
}
