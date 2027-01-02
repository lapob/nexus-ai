package local.nexus.console.ui;

import android.content.Context;
import android.text.Layout;
import android.util.TypedValue;
import android.widget.TextView;

/** Una riga che non taglia i dati: se lo spazio non basta il carattere si stringe un po', e l'altezza resta la stessa. */
final class FitText extends TextView {
    private static final float SMALLEST = .7f;
    private float natural;

    FitText(Context context) { super(context); }

    /** Dopo che la grandezza è stata scelta: da qui in poi è il massimo. */
    void settle() {
        natural = getTextSize();
        setSingleLine();
        setEllipsize(android.text.TextUtils.TruncateAt.END);
        setGravity(android.view.Gravity.CENTER_VERTICAL);
    }

    private float fitting(int width) {
        int room = width - getCompoundPaddingLeft() - getCompoundPaddingRight();
        if (natural == 0f || room <= 0 || length() == 0) return natural;
        float now = getTextSize(), wide = Layout.getDesiredWidth(getText(), getPaint()) * natural / now;
        return wide <= room ? natural : Math.max(natural * SMALLEST, (float) Math.floor(natural * room / wide * 4f) / 4f - .25f);
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        if (natural > 0f) {
            if (getTextSize() != natural) setTextSize(TypedValue.COMPLEX_UNIT_PX, natural);
            int line = getLineHeight() + getPaddingTop() + getPaddingBottom();
            if (getMinHeight() != line) setMinHeight(line);
            float size = MeasureSpec.getMode(widthSpec) == MeasureSpec.UNSPECIFIED ? natural : fitting(MeasureSpec.getSize(widthSpec));
            if (size != getTextSize()) setTextSize(TypedValue.COMPLEX_UNIT_PX, size);
        }
        super.onMeasure(widthSpec, heightSpec);
    }

    @Override protected void onTextChanged(CharSequence text, int start, int before, int after) {
        super.onTextChanged(text, start, before, after);
        if (natural > 0f && getWidth() > 0 && fitting(getWidth()) != getTextSize()) requestLayout();
    }
}
