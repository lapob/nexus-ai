package local.nexus.console;

import android.annotation.SuppressLint;
import android.graphics.drawable.Drawable;
import android.util.TypedValue;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;

import local.nexus.console.ui.NexusUi;

/**
 * I comandi in fondo a Control: Riavvia, l’assistente al centro, Spegni. L’assistente è un quadrato; gli altri due si dividono il resto.
 * Se le parole non ci stanno il testo si stringe un poco, poi le icone lasciano il posto e infine i due comandi vanno uno sopra l'altro.
 */
@SuppressLint("ViewConstructor")
final class CommandDock extends LinearLayout {
    private static final float TIGHT = .88f;

    private final Button left, centre, right;
    private final Drawable leftIcon, rightIcon;
    private final float size;
    private final int gap;
    private boolean stacked;

    CommandDock(NexusUi ui, Button left, Button centre, Button right) {
        super(ui.context());
        this.left = left;
        this.centre = centre;
        this.right = right;
        gap = ui.dp(8);
        size = left.getTextSize();
        leftIcon = left.getCompoundDrawables()[0];
        rightIcon = right.getCompoundDrawables()[0];
        for (Button button : new Button[] { left, centre, right }) addView(button);
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec), inner = Math.max(0, width - getPaddingLeft() - getPaddingRight());
        int square = Math.max(centre.getMinimumHeight(), left.getMinimumHeight()), cell = Math.max(0, (inner - square) / 2 - gap);
        stacked = false;
        if (!fits(1f, true, cell) && !fits(TIGHT, true, cell) && !fits(1f, false, cell) && !fits(TIGHT, false, cell)) {
            stacked = true;
            cell = Math.max(0, inner - square - gap);
            if (!fits(1f, true, cell)) fits(TIGHT, false, cell);
        }
        int tall = 0;
        for (Button side : new Button[] { left, right }) {
            side.measure(exactly(cell), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
            tall = Math.max(tall, side.getMeasuredHeight());
        }
        for (Button side : new Button[] { left, right }) side.measure(exactly(cell), exactly(tall));
        int height = stacked ? tall * 2 + gap : tall;
        // Il segno sta al centro anche quando il quadrato cresce.
        int above = (height - centre.getCompoundDrawables()[1].getBounds().height()) / 2;
        if (centre.getPaddingTop() != above) centre.setPadding(0, above, 0, 0);
        centre.measure(exactly(square), exactly(height));
        setMeasuredDimension(width, height + getPaddingTop() + getPaddingBottom());
    }

    private static int exactly(int value) { return MeasureSpec.makeMeasureSpec(value, MeasureSpec.EXACTLY); }

    /** Prova una misura; se le due scritte ci stanno resta quella. */
    private boolean fits(float scale, boolean icons, int cell) {
        for (Button side : new Button[] { left, right }) {
            Drawable icon = icons ? side == left ? leftIcon : rightIcon : null;
            if (side.getCompoundDrawables()[0] != icon) side.setCompoundDrawables(icon, null, null, null);
            if (Math.abs(side.getTextSize() - size * scale) > .5f) side.setTextSize(TypedValue.COMPLEX_UNIT_PX, size * scale);
        }
        for (Button side : new Button[] { left, right })
            if (side.getPaint().measureText(side.getText().toString()) + side.getCompoundPaddingLeft() + side.getCompoundPaddingRight() + 2 > cell) return false;
        return true;
    }

    @Override protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int x = getPaddingLeft(), y = getPaddingTop();
        if (stacked) {
            put(left, x, y);
            put(right, x, y + left.getMeasuredHeight() + gap);
            put(centre, x + left.getMeasuredWidth() + gap, y);
            return;
        }
        put(left, x, y);
        put(centre, x + left.getMeasuredWidth() + gap, y);
        put(right, getWidth() - getPaddingRight() - right.getMeasuredWidth(), y);
    }

    private static void put(View child, int x, int y) { child.layout(x, y, x + child.getMeasuredWidth(), y + child.getMeasuredHeight()); }
}