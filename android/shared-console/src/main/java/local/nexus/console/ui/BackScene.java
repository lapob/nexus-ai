package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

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
    /** Una sezione arriva in un attimo; col dito prosegue alla velocità che aveva. */
    private static final int PASSAGE = NexusMotion.SECTION_SWAP;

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
    private final Glide lifting, leaving, swaying, row;
    private boolean released;
    private boolean showing;
    /** Punto della pagina in arrivo da tenere in cima: ciò che si carica sopra di lui durante il passaggio non lo sposta. */
    private View anchor;
    private int anchorTop;

    public BackScene(PageScrollView scroll, Motion motion, Drawable sky, Runnable onFrame) {
        this.scroll = scroll;
        this.motion = motion;
        this.sky = sky;
        this.onFrame = onFrame;
        lifting = new Glide(motion, true, .002f, value -> { lift = Math.max(0f, value); frame(); });
        leaving = new Glide(motion, true, .0006f, value -> { leave = value; frame(); });
        swaying = new Glide(motion, true, .01f, value -> sway = value);
        row = new Glide(motion, true, .0006f, value -> { across = value; frame(); });
        density = scroll.getResources().getDisplayMetrics().density;
        edge.setStyle(Paint.Style.STROKE);
        edge.setStrokeWidth(density);
        edge.setColor(EDGE);
    }

    public boolean showing() { return showing; }
    public boolean held() { return showing && !released; }

    /** Torna: {@code page} è aperta e uscirà, {@code destination} aspetta sotto, già scorsa di {@code at} o fino ad {@code anchor}. */
    public boolean begin(View page, View destination, int left, int pageTop, View anchor, int at) {
        // Sta ancora entrando proprio da lì: prosegue, e a gesto compiuto torna indietro dal punto in cui è.
        if (joins(page, destination)) return true;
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
        lifting.place(lift = 1f);
        leaving.place(leave = 1f);
        run(0f, 0f, 0f);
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
        if (!showing || step == 0 || released) return;
        row.follow(across = share);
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
        for (Glide part : new Glide[] { lifting, leaving, swaying, row }) part.place(0f);
        released = false;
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
        if (!showing || released) return;
        side = fromLeft ? 1 : -1;
        // Risponde subito al dito e poi oppone resistenza, come una pagina vera.
        lift = 1f - (1f - progress) * (1f - progress);
        sway = Math.max(-1f, Math.min(1f, drift * 2f));
        lifting.follow(lift);
        swaying.follow(sway);
        frame();
    }

    /** Il dito si è alzato: tutto prosegue da dove si trova e alla velocità che aveva, e la pagina sotto viene avanti. */
    public void commit() { run(1f, 1f, -step); }

    /** Il passaggio in corso, già lasciato andare, è proprio fra queste due pagine. */
    public boolean joins(View one, View other) {
        return showing && released && (one == page && other == destination || one == destination && other == page);
    }

    /** Una delle due pagine del passaggio in corso è di nuovo quella voluta: ci si volta senza tagliare e senza ricominciare. */
    public boolean turn(View wanted) {
        if (!showing || !released || wanted == null || wanted != page && wanted != destination) return false;
        anchor = null;
        if (wanted == page) run(0f, 0f, 0f); else commit();
        return true;
    }

    /** Gesto annullato: la pagina torna al suo posto con una molla. */
    public void cancel() { if (!released) run(0f, 0f, 0f); }

    private void run(float toLift, float toLeave, float toAcross) {
        if (!showing) return;
        if (!motion.enabled()) { finish(); return; }
        released = true;
        // Chi fa più strada decide quando la scena è finita; gli altri sono già al loro posto.
        if (step != 0) { row.to(toAcross, PASSAGE, this::finish); return; }
        swaying.to(0f, PASSAGE);
        // Appena partita è ancora al suo inizio ma sta già andando altrove: conta anche dove era diretta.
        if (leave == toLeave && !leaving.running()) { lifting.to(toLift, PASSAGE, this::finish); return; }
        lifting.to(toLift, PASSAGE);
        leaving.to(toLeave, PASSAGE, this::finish);
    }

    /** Torna a disegnare i contenuti veri; chiamabile sempre. */
    public void finish() {
        if (!showing) return;
        showing = false;
        for (Glide part : new Glide[] { lifting, leaving, swaying, row }) part.stop();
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

    private static void beside(RecordingCanvas canvas, RenderNode node, float x) {
        int saved = canvas.save();
        canvas.translate(x, 0f);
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
            // Una fila di pagine vere, affiancate e sempre piene: nessuna trasparenza da aspettare.
            beside(canvas, front, across * width);
            if (destination != null) beside(canvas, below, (across + step) * width);
            return;
        }
        int saved = canvas.save();
        float near = .94f + .06f * leave;
        canvas.translate(-side * 14 * density * (1f - leave), 0f);
        canvas.scale(near, near, width / 2f, height * .4f);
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
