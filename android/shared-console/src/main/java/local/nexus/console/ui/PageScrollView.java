package local.nexus.console.ui;

import local.nexus.motion.NexusMotion;

import android.content.Context;
import android.graphics.Canvas;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.widget.OverScroller;
import android.widget.ScrollView;

/**
 * Scroller della pagina: sa ridisegnare i soli contenuti per il vetro delle barre, e tiene fermo ciò che si guarda.
 * Quando una scheda più in alto arriva, cresce o sparisce, la pagina si sposta della stessa misura nello stesso
 * fotogramma: a schermo non si muove nulla, neanche col dito sopra o in piena corsa.
 */
public final class PageScrollView extends ScrollView {
    public PageScrollView(Context context) { super(context); coast = new OverScroller(context); }

    /** Disegno che per un attimo prende il posto dei contenuti, nelle coordinate dello schermo. */
    interface Scene { void draw(Canvas canvas); }

    private Scene scene;
    private long movedAt;
    private boolean touched;

    private boolean claimed;

    /** Un contenuto (una barra, un grafico, una finestra) ha preso per sé il dito appoggiato: la pagina non si muove. */
    public boolean claimed() { return claimed; }

    @Override public void requestDisallowInterceptTouchEvent(boolean disallow) {
        claimed = disallow;
        super.requestDisallowInterceptTouchEvent(disallow);
    }

    /** Vero col dito sullo schermo o con la pagina in corsa: i numeri aspettano, lo scorrimento no. */
    public boolean isMoving() { return touched || android.os.SystemClock.uptimeMillis() - movedAt < 120; }

    @Override protected void onScrollChanged(int left, int top, int oldLeft, int oldTop) {
        super.onScrollChanged(left, top, oldLeft, oldTop);
        movedAt = android.os.SystemClock.uptimeMillis();
    }

    @Override public boolean dispatchTouchEvent(android.view.MotionEvent event) {
        int action = event.getActionMasked();
        touched = action != android.view.MotionEvent.ACTION_UP && action != android.view.MotionEvent.ACTION_CANCEL;
        touchY = event.getY();
        if (action == android.view.MotionEvent.ACTION_DOWN) claimed = false;
        if (action == android.view.MotionEvent.ACTION_DOWN) { coast.forceFinished(true); stopRise(); }
        return super.dispatchTouchEvent(event);
    }

    // #region Torna in cima

    private android.animation.ValueAnimator rising;
    private int risenTo;

    /** Risale fino in cima con una corsa sola: breve da vicino, mai lenta da lontano. Il dito, o chi sposta la pagina altrove, la ferma. */
    public void rise(Motion motion) {
        stopRise();
        int from = getScrollY();
        if (from <= 0) return;
        // Due volte: la prima apre uno scorrimento fermo, che terrebbe la pagina qui per un quarto di secondo; la seconda lo chiude.
        smoothScrollBy(0, 0);
        smoothScrollBy(0, 0);
        coast.forceFinished(true);
        if (!motion.enabled()) { scrollTo(getScrollX(), 0); return; }
        android.animation.ValueAnimator run = android.animation.ValueAnimator.ofFloat(1f, 0f);
        rising = run;
        risenTo = from;
        run.setDuration(motion.duration(Math.min(NexusMotion.RISE_MAX, NexusMotion.RISE + Math.round(from / getResources().getDisplayMetrics().density * .22f))));
        run.setInterpolator(motion.standard());
        run.addUpdateListener(animation -> {
            if (rising != run) return;
            if (getScrollY() != risenTo) { stopRise(); return; }
            scrollTo(getScrollX(), Math.round(from * (float) animation.getAnimatedValue()));
            risenTo = getScrollY();
        });
        run.start();
    }

    private void stopRise() {
        android.animation.ValueAnimator run = rising;
        rising = null;
        if (run != null) run.cancel();
    }

    /** Quanta pagina è già passata, da 0 a 1. */
    /** La pagina è lunga almeno mezzo schermo più di ciò che si vede: solo allora tornare in cima è un viaggio. */
    public boolean isLong() {
        View page = getChildAt(0);
        int view = getHeight() - getPaddingTop() - getPaddingBottom();
        return page != null && page.getHeight() - view > view * .5f;
    }

    public float passed() {
        View page = getChildAt(0);
        int road = page == null ? 0 : page.getHeight() - getHeight() + getPaddingTop() + getPaddingBottom();
        return road <= 0 ? 0f : Math.min(1f, Math.max(0f, getScrollY() / (float) road));
    }

    // #endregion

    // #region Pagina ferma

    private static final int WATCHED = 8;
    private final View[] watched = new View[WATCHED];
    private final int[] places = new int[WATCHED];
    private int watching;
    private float touchY;
    private View held;
    private long heldUntil;
    /** La stessa corsa dello scroller di Android, che non dice a che velocità va: serve per farla proseguire. */
    private final OverScroller coast;

    /** Questa vista resta dov'è anche se è in cima alla pagina: è quella appena toccata. */
    public void hold(View view, long millis) { held = view; heldUntil = SystemClock.uptimeMillis() + millis; }

    @Override public void fling(int velocity) {
        super.fling(velocity);
        View page = getChildAt(0);
        if (page == null) return;
        coast.fling(0, getScrollY(), 0, velocity, 0, 0, 0, Math.max(0, page.getHeight() - getHeight() + getPaddingTop() + getPaddingBottom()));
    }

    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        int before = getScrollY();
        watch();
        super.onLayout(changed, left, top, right, bottom);
        // Chi ha già spostato la pagina durante la misura sapeva dove voleva andare.
        int shift = getScrollY() == before ? shift() : 0;
        for (int index = 0; index < watching; index++) watched[index] = null;
        watching = 0;
        if (shift == 0) return;
        boolean coasting = !touched && coast.computeScrollOffset() && !coast.isFinished();
        float speed = coast.getCurrVelocity();
        boolean down = coast.getFinalY() >= coast.getCurrY();
        scrollTo(getScrollX(), before + shift);
        risenTo = getScrollY();
        if (coasting) fling(Math.round(down ? speed : -speed));
    }

    /** Che cosa si sta guardando: ciò che è sotto il dito, altrimenti le prime cose in vista. */
    private void watch() {
        watching = 0;
        if (getChildCount() == 0 || !(getChildAt(0) instanceof ViewGroup)) return;
        boolean holding = held != null && SystemClock.uptimeMillis() < heldUntil && held.isShown();
        if (!holding) held = null;
        if (holding) { watched[0] = held; places[0] = placeOf(held); watching = 1; return; }
        // In cima alla pagina ciò che arriva si deve vedere arrivare.
        if (getScrollY() <= 0) return;
        collect((ViewGroup) getChildAt(0), getChildAt(0).getTop(), getScrollY() + (touched ? Math.round(touchY) : getPaddingTop()), getScrollY() + getHeight());
    }

    private void collect(ViewGroup group, int offset, int from, int to) {
        for (int index = 0; index < group.getChildCount() && watching < WATCHED; index++) {
            View child = group.getChildAt(index);
            int top = offset + child.getTop();
            if (child.getVisibility() != VISIBLE || child.getHeight() == 0 || top + child.getHeight() <= from || top >= to) continue;
            // Le tessere si scambiano di posto tra loro: conta dov'è la griglia, non la singola tessera.
            if (child instanceof ViewGroup && !(child instanceof TileGrid) && ((ViewGroup) child).getChildCount() > 0) collect((ViewGroup) child, top, from, to);
            else { watched[watching] = child; places[watching++] = top; }
        }
    }

    /** Di quanto si è spostata la prima cosa in vista che c'è ancora. */
    private int shift() {
        for (int index = 0; index < watching; index++) {
            int now = placeOf(watched[index]);
            if (now != GONE_AWAY) return now - places[index];
        }
        return 0;
    }

    private static final int GONE_AWAY = Integer.MIN_VALUE;

    private int placeOf(View view) {
        int top = 0;
        for (View at = view; at != this; at = (View) at.getParent()) {
            if (at.getVisibility() != VISIBLE || !(at.getParent() instanceof View)) return GONE_AWAY;
            top += at.getTop();
        }
        return top;
    }

    // #endregion

    void setScene(Scene value) { scene = value; invalidate(); }

    @Override protected void dispatchDraw(Canvas canvas) {
        if (scene == null || !canvas.isHardwareAccelerated()) { super.dispatchDraw(canvas); return; }
        int saved = canvas.save();
        canvas.translate(getScrollX(), getScrollY());
        scene.draw(canvas);
        canvas.restoreToCount(saved);
    }

    /**
     * I contenuti alla posizione attuale, senza l'effetto elastico ai bordi: quello deforma il RenderNode su cui
     * disegna e, sulla copia sfocata del vetro, la deformazione restava per sempre (una riga netta sotto le schede).
     */
    public void drawPage(Canvas canvas) {
        int saved = canvas.save();
        canvas.translate(-getScrollX(), -getScrollY());
        dispatchDraw(canvas);
        canvas.restoreToCount(saved);
    }
}
