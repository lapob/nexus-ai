package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import android.os.SystemClock;
import android.view.View;

import java.util.ArrayList;
import java.util.List;

/**
 * Fili di luce dal tasto centrale alle parti che comanda: spento un filo scuro, acceso una linea piena; mentre si accende
 * un impulso parte dal centro, mentre si spegne vi ritorna. Sta dietro a tutto e ricava ogni punto da dove si trovano davvero i tasti.
 */
@SuppressLint("ViewConstructor")
public final class LightLinksView extends NexusCanvasView {
    private static final long LAP_MS = 1_500L;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path piece = new Path();
    private final List<Link> links = new ArrayList<>();
    private final float[] a = new float[3], b = new float[3];
    private final long waitFrameMs;
    private long lastFrame;
    /** Il filo svanisce con la parte a cui arriva. */
    private float veil = 1f;
    private int aimed = -1, fired = -1;
    private long firedAt;
    private static final long FIRE_MS = 420L;

    private static final class Link {
        View from, to;
        boolean module;
        int state = -1;
        /** `wait`: quanto si vede l'impulso; `falls`: la parte si sta spegnendo. */
        float lit, wait, aim, x1, y1, x2, y2;
        boolean falls;
        long since;
        final Path path = new Path();
        final PathMeasure measure = new PathMeasure();
    }

    /** `waitFrameMs`: pausa tra i fotogrammi mentre un impulso viaggia, 0 = segue lo schermo. */
    public LightLinksView(NexusUi ui, long waitFrameMs) {
        super(ui.context(), ui.motion());
        this.waitFrameMs = waitFrameMs;
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    /** `module`: la parte è un riquadro sotto il centro e il filo vi scende dall'alto; altrimenti è un tasto tondo e il filo è dritto. */
    public void link(View from, View to, boolean module) {
        Link link = new Link();
        link.from = from;
        link.to = to;
        link.module = module;
        links.add(link);
        to.addOnLayoutChangeListener((v, l, t, r, bottom, ol, ot, or, ob) -> invalidate());
    }

    public void states(int... values) {
        for (int index = 0; index < links.size(); index++) {
            Link link = links.get(index);
            if (link.state == values[index]) continue;
            // La prima lettura si mostra com'è; solo un cambio si vede arrivare.
            if (link.state < 0) link.lit = values[index] == CommandKeyView.ON ? 1f : 0f;
            if (values[index] == CommandKeyView.MOVING) {
                link.falls = link.state == CommandKeyView.ON;
                if (link.wait == 0f) link.since = SystemClock.uptimeMillis();
            }
            link.state = values[index];
            invalidate();
        }
    }

    /** Il filo verso la parte che il dito sta scegliendo; -1 nessuno. */
    public void aim(int index) {
        if (index == aimed) return;
        aimed = index;
        invalidate();
    }

    /** Scelta fatta: un impulso corre dal centro alla parte. */
    public void fire(int index) {
        if (!motion.enabled()) return;
        fired = index;
        firedAt = SystemClock.uptimeMillis();
        invalidate();
    }

    /** Centro e raggio di un tasto nelle misure del riquadro comune. */
    private void locate(View view, float[] out) {
        float x = view.getWidth() / 2f, y = view.getHeight() / 2f;
        for (View at = view; at != null && at != getParent(); at = at.getParent() instanceof View ? (View) at.getParent() : null) {
            x += at.getLeft() + at.getTranslationX();
            y += at.getTop() + at.getTranslationY();
        }
        out[0] = x - getLeft();
        out[1] = y - getTop();
        out[2] = view.getWidth() / 2f;
    }

    private void trace(Link link) {
        locate(link.from, a);
        locate(link.to, b);
        float x1, y1, x2, y2, dx = b[0] - a[0], dy = b[1] - a[1];
        if (link.module) {
            x2 = b[0];
            y2 = b[1] - link.to.getHeight() / 2f;
            // Il modulo sta sotto il tasto: si scende dritti dal bordo; più in là, si esce di lato e si piega.
            boolean below = Math.abs(dx) <= a[2] * .94f;
            x1 = below ? x2 : a[0] + Math.signum(dx) * (a[2] + dp(2));
            y1 = below ? a[1] + (float) Math.sqrt(a[2] * a[2] - dx * dx) + dp(2) : a[1];
        } else {
            float length = Math.max(1f, (float) Math.hypot(dx, dy)), gap = dp(2);
            x1 = a[0] + dx / length * (a[2] + gap);
            y1 = a[1] + dy / length * (a[2] + gap);
            x2 = b[0] - dx / length * (b[2] + gap);
            y2 = b[1] - dy / length * (b[2] + gap);
        }
        if (x1 == link.x1 && y1 == link.y1 && x2 == link.x2 && y2 == link.y2) return;
        link.x1 = x1; link.y1 = y1; link.x2 = x2; link.y2 = y2;
        link.path.rewind();
        link.path.moveTo(x1, y1);
        if (link.module && x1 != x2) {
            float bend = Math.min(Math.abs(x2 - x1), Math.min(dp(22), Math.abs(y2 - y1)));
            link.path.lineTo(x2 - Math.signum(x2 - x1) * bend, y1);
            link.path.quadTo(x2, y1, x2, y1 + bend);
        }
        link.path.lineTo(x2, y2);
        link.measure.setPath(link.path, false);
    }

    /** Si adatta a ciò che ha davanti: non chiede mai spazio suo. */
    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        setMeasuredDimension(MeasureSpec.getMode(widthSpec) == MeasureSpec.EXACTLY ? MeasureSpec.getSize(widthSpec) : 0,
            MeasureSpec.getMode(heightSpec) == MeasureSpec.EXACTLY ? MeasureSpec.getSize(heightSpec) : 0);
    }

    @Override public void onVisibilityAggregated(boolean visible) { super.onVisibilityAggregated(visible); if (visible) invalidate(); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        long now = SystemClock.uptimeMillis();
        float ease = motion.enabled() ? 1f - (float) Math.exp(-5f * (lastFrame == 0L ? .016f : Math.min(.05f, (now - lastFrame) / 1000f))) : 1f;
        boolean moves = false, waits = false;
        for (Link link : links) {
            if (link.to.getWidth() == 0 || !link.to.isShown()) continue;
            trace(link);
            veil = Math.min(1f, 2f * link.to.getAlpha());
            float goal = link.state == CommandKeyView.ON ? 1f : 0f, length = link.measure.getLength();
            link.lit += (goal - link.lit) * ease;
            if (Math.abs(goal - link.lit) < .004f) link.lit = goal; else moves = true;
            draw(canvas, link.path, 2f, Color.rgb(16, 40, 42), 255);
            if (link.lit > 0f) {
                piece.rewind();
                link.measure.getSegment(0f, length * link.lit, piece, true);
                draw(canvas, piece, 6f, NexusUi.ACCENT, 30);
                draw(canvas, piece, 2f, NexusUi.ACCENT, 190);
            }
            // Il filo indicato si tende dal centro verso la parte e, cambiando idea, si ritira.
            float wanted = aimed >= 0 && links.get(aimed) == link ? 1f : 0f;
            link.aim += (wanted - link.aim) * Math.min(1f, ease * 2.6f);
            if (Math.abs(wanted - link.aim) < .01f) link.aim = wanted; else moves = true;
            if (link.aim > 0f) {
                piece.rewind();
                link.measure.getSegment(0f, length * link.aim, piece, true);
                draw(canvas, piece, 8f, NexusUi.ACCENT, Math.round(56 * link.aim));
                draw(canvas, piece, 2.6f, NexusUi.ACCENT, 255);
            }
            if (fired >= 0 && links.get(fired) == link) {
                float run = (now - firedAt) / (float) FIRE_MS;
                if (run >= 1f) fired = -1;
                else {
                    moves = true;
                    float eased = 1f - (1f - run) * (1f - run) * (1f - run), tip = length * Math.min(1f, eased * 1.25f), back = length * Math.max(0f, eased * 1.5f - .5f);
                    piece.rewind();
                    if (tip > back && link.measure.getSegment(back, tip, piece, true)) {
                        draw(canvas, piece, 9f, NexusUi.ACCENT, Math.round(110 * (1f - run)));
                        draw(canvas, piece, 3.4f, Color.rgb(228, 254, 253), Math.round(255 * (1f - run * run)));
                    }
                }
            }
            boolean changing = link.state == CommandKeyView.MOVING;
            waits |= changing;
            link.wait += ((changing ? 1f : 0f) - link.wait) * ease;
            if (Math.abs((changing ? 1f : 0f) - link.wait) < .01f) link.wait = changing ? 1f : 0f; else moves = true;
            if (link.wait == 0f) continue;
            float turn = motion.enabled() ? (now - link.since) % LAP_MS / (float) LAP_MS : .6f, tail = length * .55f, head = (length + tail) * turn;
            float first = Math.max(0f, head - tail), last = Math.min(length, head);
            piece.rewind();
            if (!link.measure.getSegment(link.falls ? length - last : first, link.falls ? length - first : last, piece, true)) continue;
            draw(canvas, piece, 6f, CommandKeyView.WARM, Math.round(44 * link.wait));
            draw(canvas, piece, 2f, CommandKeyView.WARM, Math.round(255 * link.wait));
        }
        lastFrame = moves || waits ? now : 0L;
        if (!motion.enabled() || !isShown()) return;
        if (moves || waits && waitFrameMs == 0L) postInvalidateOnAnimation(); else if (waits) postInvalidateDelayed(waitFrameMs);
    }

    private void draw(Canvas canvas, Path path, float width, int color, int alpha) {
        paint.setStrokeWidth(width * getResources().getDisplayMetrics().density);
        paint.setColor(color);
        paint.setAlpha(Math.round(alpha * veil));
        canvas.drawPath(path, paint);
    }
}
