package local.nexus.console.ui;

import android.content.Context;
import android.graphics.Canvas;
import android.widget.ScrollView;

/** Scroller della pagina: sa ridisegnare i soli contenuti per il vetro delle barre. */
public final class PageScrollView extends ScrollView {
    public PageScrollView(Context context) { super(context); }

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
