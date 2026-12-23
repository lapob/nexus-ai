package local.nexus.console.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.widget.ScrollView;

/** Scroller della pagina: sa ridisegnare i soli contenuti per il vetro delle barre. */
public final class PageScrollView extends ScrollView {
    public PageScrollView(Context context) { super(context); }

    /** Disegno che per un attimo prende il posto dei contenuti, nelle coordinate dello schermo. */
    interface Scene { void draw(Canvas canvas); }

    private Scene scene;
    private long movedAt;
    private boolean touched;

    /** Vero col dito sullo schermo o con la pagina in corsa: i numeri aspettano, lo scorrimento no. */
    public boolean isMoving() { return touched || android.os.SystemClock.uptimeMillis() - movedAt < 120; }

    @Override protected void onScrollChanged(int left, int top, int oldLeft, int oldTop) {
        super.onScrollChanged(left, top, oldLeft, oldTop);
        movedAt = android.os.SystemClock.uptimeMillis();
    }

    @Override public boolean dispatchTouchEvent(android.view.MotionEvent event) {
        int action = event.getActionMasked();
        touched = action != android.view.MotionEvent.ACTION_UP && action != android.view.MotionEvent.ACTION_CANCEL;
        return super.dispatchTouchEvent(event);
    }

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
