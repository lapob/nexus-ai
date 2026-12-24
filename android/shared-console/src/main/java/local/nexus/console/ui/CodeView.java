package local.nexus.console.ui;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;

import java.util.List;

/** Codice QR già calcolato dal PC, una riga di 0 e 1 per volta: scuro su una lastra chiara, come lo vuole ogni fotocamera. */
@SuppressLint("ViewConstructor")
public final class CodeView extends NexusCanvasView {
    /** Bordo chiaro richiesto dallo standard, in quadratini. */
    private static final int QUIET = 4;
    private final Paint plate = new Paint(Paint.ANTI_ALIAS_FLAG), ink = new Paint();
    private final List<String> rows;
    private final int most;

    public CodeView(NexusUi ui, List<String> rows, int most) {
        super(ui.context(), ui.motion());
        this.rows = rows;
        this.most = most;
        plate.setColor(Color.rgb(233, 255, 253));
        ink.setColor(Color.rgb(3, 32, 33));
    }

    /** Lato multiplo esatto dei quadratini: bordi netti a ogni densità. */
    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int count = rows.size() + 2 * QUIET, side = Math.max(1, Math.min(most, MeasureSpec.getSize(widthSpec)) / count) * count;
        setMeasuredDimension(side, side);
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        canvas.drawRoundRect(0f, 0f, getWidth(), getHeight(), dp(14), dp(14), plate);
        int cell = getWidth() / (rows.size() + 2 * QUIET);
        for (int row = 0; row < rows.size(); row++) {
            String line = rows.get(row);
            // I quadratini vicini si disegnano insieme: nessun filo chiaro tra l'uno e l'altro.
            for (int from = line.indexOf('1'); from >= 0; ) {
                int to = line.indexOf('0', from);
                if (to < 0) to = line.length();
                canvas.drawRect((QUIET + from) * cell, (QUIET + row) * cell, (QUIET + to) * cell, (QUIET + row + 1) * cell, ink);
                from = line.indexOf('1', to);
            }
        }
    }
}
