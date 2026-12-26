package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.TimeInterpolator;
import android.animation.ValueAnimator;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RecordingCanvas;
import android.graphics.RenderNode;
import android.graphics.drawable.Drawable;
import android.view.View;

import androidx.annotation.RequiresApi;

/**
 * Passaggio tra due sezioni, uguale nei due versi: aprendo, la nuova arriva da destra come una lastra; tornando, la pagina diventa una lastra che segue il dito e sotto si vede già quella vera a cui si torna.
 * Trascinando di lato, invece, le due pagine scorrono affiancate e seguono il dito.
 * Durante il gesto lo scroller disegna questa scena al posto dei contenuti. Le due pagine restano vive: a ogni
 * fotogramma si rimandano i disegni già pronti delle loro schede, senza misure, disposizioni o immagini. Una copia
 * fatta una volta sola perdeva le schede che un aggiornamento del PC sostituiva durante il gesto.
 */
@RequiresApi(29)
public final class BackScene implements PageScrollView.Scene {
    private static final int EDGE = Color.rgb(101, 221, 218);
    /** Quanto la pagina sotto si accende già durante il gesto, prima che il dito si alzi. */
    private static final float GLIMPSE = .8f;

    private final PageScrollView scroll;
    private final Motion motion;
    private final Runnable onFrame;
    private final float density;
    private final RenderNode front = new RenderNode("pagina che esce"), below = new RenderNode("pagina di ritorno");
    /** Il fondo della lastra è il cielo stesso, fermo al suo posto: con una tinta sua, a fine passaggio lo sfondo lampeggiava. */
    private final Drawable sky;
    private final Paint edge = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path shape = new Path();
    private int width, height, top;
    private View page, destination;
    private int left, pageY, destinationY;
    private long recordedAt;
    private int side = 1;
    private float lift, leave, sway;
    /** Pagine affiancate: da che parte aspetta l'altra (1 a destra, -1 a sinistra, 0 non è questo il caso) e quanto si è già spostata la fila. */
    private int step;
    private float across;
    private ValueAnimator animator;
    private boolean showing;
    /** Punto della pagina in arrivo da tenere in cima: ciò che si carica sopra di lui durante il passaggio non lo sposta. */
    private View anchor;
    private int anchorTop;

    public BackScene(PageScrollView scroll, Motion motion, Drawable sky, Runnable onFrame) {
        this.scroll = scroll;
        this.motion = motion;
        this.sky = sky;
        this.onFrame = onFrame;
        density = scroll.getResources().getDisplayMetrics().density;
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(density);
        edge.setColor(EDGE);
    }

    public boolean showing() { return showing; }

    /** Torna: {@code page} è aperta e uscirà, {@code destination} aspetta sotto, già scorsa di {@code at} o fino ad {@code anchor}. */
    public boolean begin(View page, View destination, int left, int pageTop, View anchor, int at) {
        if (!prepare(page, destination, page, left, pageTop - scroll.getScrollY(), pageTop)) return false;
        destinationY -= anchor == null ? Math.max(0, Math.min(end(destination, pageTop), at)) : landing(destination, anchor, pageTop);
        return true;
    }

    /** Apre: {@code next} arriva da destra sopra {@code page}. */
    public boolean open(View page, View next, int left, int pageTop, View anchor) {
        if (!prepare(next, page, page, left, pageTop, pageTop - scroll.getScrollY())) return false;
        pageY -= landing(next, anchor, pageTop);
        this.anchor = anchor;
        anchorTop = pageTop;
        lift = leave = 1f;
        run(0f, 0f, NexusMotion.BACK_COMMIT, motion.standard());
        return true;
    }

    /** Affianca a {@code page} la vicina, già scorsa di {@code at}; null in fondo alla fila, dove la pagina cede appena e torna. */
    public boolean beside(View page, View next, int step, int left, int pageTop, int at) {
        if (!prepare(page, next, page, left, pageTop - scroll.getScrollY(), pageTop)) return false;
        if (next != null) destinationY -= Math.max(0, Math.min(end(next, pageTop), at));
        this.step = step;
        return true;
    }

    /** @param share spostamento del dito in larghezze di pagina, negativo verso sinistra. */
    public void carry(float share) {
        if (!showing || step == 0 || animator != null) return;
        across = share;
        frame();
    }

    /** Fin dove può scorrere la pagina. */
    private int end(View page, int pageTop) {
        return Math.max(0, pageTop - scroll.getPaddingTop() + page.getHeight() + scroll.getChildAt(0).getPaddingBottom() - (height - scroll.getPaddingTop() - scroll.getPaddingBottom()));
    }

    /** Quanto sarà scorsa la pagina con {@code anchor} in cima, entro la sua fine: la lastra arriva già lì, senza saltarci dopo. */
    private int landing(View page, View anchor, int pageTop) {
        if (anchor == null) return 0;
        int offset = pageTop - scroll.getPaddingTop();
        for (View step = anchor; step != page; step = (View) step.getParent()) {
            offset += step.getTop();
            if (!(step.getParent() instanceof View)) return 0;
        }
        return Math.max(0, Math.min(end(page, pageTop), offset));
    }

    /** {@code open} è la pagina ora a schermo: l'altra, nascosta, prende da lei larghezza e posto. */
    private boolean prepare(View page, View destination, View open, int left, int pageY, int destinationY) {
        finish();
        width = scroll.getWidth();
        height = scroll.getHeight();
        if (width == 0 || height == 0 || open.getWidth() == 0) return false;
        View hidden = open == page ? destination : page;
        if (hidden != null && (hidden.isLayoutRequested() || hidden.getWidth() != open.getWidth())) {
            hidden.measure(View.MeasureSpec.makeMeasureSpec(open.getWidth(), View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED));
            hidden.layout(open.getLeft(), open.getTop(), open.getLeft() + open.getWidth(), open.getTop() + hidden.getMeasuredHeight());
        }
        top = Math.max(0, scroll.getPaddingTop() - Math.round(10 * density));
        this.page = page;
        this.destination = destination;
        this.left = left;
        this.pageY = pageY;
        this.destinationY = destinationY;
        recordedAt = -1L;
        lift = leave = sway = across = 0f;
        side = 1;
        step = 0;
        showing = true;
        scroll.setScene(this);
        return true;
    }

    private void record(RenderNode node, View view, int y) {
        node.setPosition(0, 0, width, height);
        RecordingCanvas canvas = node.beginRecording();
        canvas.translate(left, y);
        view.draw(canvas);
        node.endRecording();
    }

    /** @param drift spostamento verticale del dito dall'inizio, in frazione dell'altezza. */
    public void drag(float progress, boolean fromLeft, float drift) {
        if (!showing || animator != null) return;
        side = fromLeft ? 1 : -1;
        // Risponde subito al dito e poi oppone resistenza, come una pagina vera.
        lift = 1f - (1f - progress) * (1f - progress);
        sway = Math.max(-1f, Math.min(1f, drift * 2f));
        frame();
    }

    /** Il dito si è alzato: la lastra prosegue da dove si trova e la pagina sotto viene avanti. */
    public void commit() {
        // Di lato la fila era già in corsa: rallenta soltanto, senza ripartire da ferma.
        if (step != 0) run(0f, 0f, NexusMotion.SECTION_SWAP, new android.view.animation.DecelerateInterpolator(2.2f));
        else run(1f, 1f, NexusMotion.BACK_COMMIT, motion.standard());
    }

    /** Gesto annullato: la pagina torna al suo posto con una molla. */
    public void cancel() {
        dropped = true;
        run(0f, 0f, NexusMotion.SPRING, motion.spring());
        dropped = false;
    }

    private boolean dropped;

    private void run(float toLift, float toLeave, int baseMs, TimeInterpolator curve) {
        if (!showing) return;
        if (animator != null) animator.cancel();
        if (!motion.enabled()) { finish(); return; }
        float fromLift = lift, fromLeave = leave, fromSway = sway, fromAcross = across, toAcross = dropped ? 0f : -step;
        ValueAnimator next = ValueAnimator.ofFloat(0f, 1f);
        animator = next;
        next.setDuration(motion.duration(baseMs));
        next.setInterpolator(curve);
        next.addUpdateListener(animation -> {
            float t = (float) animation.getAnimatedValue();
            lift = Math.max(0f, fromLift + (toLift - fromLift) * t);
            leave = fromLeave + (toLeave - fromLeave) * t;
            sway = fromSway * (1f - t);
            across = fromAcross + (toAcross - fromAcross) * t;
            frame();
        });
        next.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) { if (animator == next) finish(); }
        });
        next.start();
    }

    /** Torna a disegnare i contenuti veri; chiamabile sempre. */
    public void finish() {
        if (!showing) return;
        showing = false;
        ValueAnimator running = animator;
        animator = null;
        if (running != null) running.cancel();
        scroll.setScene(null);
        page = destination = anchor = null;
        front.discardDisplayList();
        below.discardDisplayList();
        onFrame.run();
    }

    private void frame() {
        scroll.invalidate();
        onFrame.run();
    }

    private void slab(RecordingCanvas canvas, RenderNode node, float x, float near) {
        int saved = canvas.save();
        float size = .92f + .08f * near;
        canvas.translate(x, 0f);
        canvas.scale(size, size, width / 2f, height * .45f);
        node.setAlpha(.35f + .65f * near);
        canvas.drawRenderNode(node);
        canvas.restoreToCount(saved);
    }

    @Override public void draw(Canvas target) {
        if (!target.isHardwareAccelerated()) return;
        RecordingCanvas canvas = (RecordingCanvas) target;
        // Il vetro delle barre ridisegna la scena nello stesso fotogramma: le pagine si registrano una volta.
        if (recordedAt != scroll.getDrawingTime()) {
            recordedAt = scroll.getDrawingTime();
            if (anchor != null && !page.isLayoutRequested()) pageY = anchorTop - landing(page, anchor, anchorTop);
            record(front, page, pageY);
            if (destination != null) record(below, destination, destinationY);
        }
        if (step != 0) {
            // Chi esce si raccoglie e si spegne, chi entra si apre: al centro c'è sempre una pagina sola a piena luce.
            float gone = Math.min(1f, Math.abs(across));
            slab(canvas, front, across * width, 1f - gone);
            if (destination != null) slab(canvas, below, (across + step) * width, gone);
            return;
        }
        float glimpse = GLIMPSE * Math.min(1f, lift);
        int saved = canvas.save();
        float near = .94f + .06f * leave;
        canvas.translate(-side * 14 * density * (1f - leave), 0f);
        canvas.scale(near, near, width / 2f, height * .4f);
        below.setAlpha(glimpse + (1f - glimpse) * leave);
        canvas.drawRenderNode(below);
        canvas.restoreToCount(saved);

        // Esce piena, mai in trasparenza: due testi uno sopra l'altro non si leggono.
        if (leave >= 1f) return;
        saved = canvas.save();
        float size = 1f - .09f * lift - .06f * leave;
        float across = side * (34 * density * lift + width * leave), down = sway * 14 * density * lift;
        canvas.translate(across, down);
        canvas.scale(size, size, width / 2f, height * .5f);
        // Il bordo si forma nei primi millimetri, senza stacchi.
        float formed = Math.min(1f, lift * 6f);
        float radius = 28 * density * formed;
        shape.rewind();
        shape.addRoundRect(0f, top * formed, width, height, radius, radius, Path.Direction.CW);
        int clip = canvas.save();
        canvas.clipPath(shape);
        int moved = canvas.save();
        canvas.scale(1f / size, 1f / size, width / 2f, height * .5f);
        canvas.translate(-across, -down);
        sky.draw(canvas);
        canvas.restoreToCount(moved);
        canvas.drawRenderNode(front);
        canvas.restoreToCount(clip);
        edge.setAlpha(Math.round(80 * formed));
        canvas.drawPath(shape, edge);
        canvas.restoreToCount(saved);
    }
}
