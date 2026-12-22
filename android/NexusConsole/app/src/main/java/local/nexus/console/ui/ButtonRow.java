package local.nexus.console.ui;

import android.content.Context;
import android.util.TypedValue;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;

import java.util.Map;
import java.util.WeakHashMap;

/**
 * Riga di pulsanti che si adatta alle parole, non al modello di telefono: tutti
 * larghi e alti uguali, etichette sempre su una riga. Se non ci stanno, prima il
 * testo si stringe un poco (uguale per tutti), poi la riga si divide in due
 * colonne e infine in una. Vale per ogni larghezza, zoom schermo e carattere.
 */
public final class ButtonRow extends LinearLayout {
    private static final float TIGHT = .88f;
    private final int gap;
    private final Map<View, Float> sizes = new WeakHashMap<>();
    private int columns = 1;

    ButtonRow(Context context, int gap) {
        super(context);
        this.gap = gap;
    }

    @Override public void onViewAdded(View child) {
        super.onViewAdded(child);
        if (child instanceof Button) sizes.put(child, ((Button) child).getTextSize());
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int count = visible();
        int sides = getPaddingLeft() + getPaddingRight();
        int widest = Math.round(widest(1f));
        int width = MeasureSpec.getMode(widthSpec) == MeasureSpec.EXACTLY ? MeasureSpec.getSize(widthSpec)
            : widest * count + gap * Math.max(0, count - 1) + sides;
        if (MeasureSpec.getMode(widthSpec) == MeasureSpec.AT_MOST) width = Math.min(width, MeasureSpec.getSize(widthSpec));
        int inner = Math.max(0, width - sides);

        columns = Math.max(1, count);
        float scale = 1f;
        while (columns > 1) {
            int cell = cell(inner);
            if (widest <= cell) break;
            if (widest(TIGHT) <= cell) { scale = TIGHT; break; }
            columns = columns > 2 ? 2 : 1;
        }
        int cell = cell(inner);
        int height = getPaddingTop() + getPaddingBottom();
        int tallest = 0;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() == GONE) continue;
            Float base = sizes.get(child);
            if (base != null && Math.abs(((Button) child).getTextSize() - base * scale) > .5f) ((Button) child).setTextSize(TypedValue.COMPLEX_UNIT_PX, base * scale);
            child.measure(MeasureSpec.makeMeasureSpec(cell, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            tallest = Math.max(tallest, child.getMeasuredHeight());
        }
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() != GONE) child.measure(MeasureSpec.makeMeasureSpec(cell, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(tallest, MeasureSpec.EXACTLY));
        }
        int rows = (count + columns - 1) / columns;
        setMeasuredDimension(width, resolveSize(height + rows * tallest + Math.max(0, rows - 1) * gap, heightSpec));
    }

    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        int position = 0;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            if (child.getVisibility() == GONE) continue;
            int x = getPaddingLeft() + position % columns * (child.getMeasuredWidth() + gap);
            int y = getPaddingTop() + position / columns * (child.getMeasuredHeight() + gap);
            child.layout(x, y, x + child.getMeasuredWidth(), y + child.getMeasuredHeight());
            position++;
        }
    }

    private int cell(int inner) { return (inner - gap * (columns - 1)) / columns; }

    private int visible() {
        int count = 0;
        for (int index = 0; index < getChildCount(); index++) if (getChildAt(index).getVisibility() != GONE) count++;
        return count;
    }

    /** Larghezza che serve al pulsante più lungo per stare su una riga, con il testo in quella scala. */
    private float widest(float scale) {
        float widest = 0;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            Float base = sizes.get(child);
            if (child.getVisibility() == GONE || base == null) continue;
            Button button = (Button) child;
            float text = button.getPaint().measureText(button.getText().toString()) * base * scale / button.getTextSize();
            widest = Math.max(widest, text + button.getCompoundPaddingLeft() + button.getCompoundPaddingRight() + 2);
        }
        return widest;
    }
}