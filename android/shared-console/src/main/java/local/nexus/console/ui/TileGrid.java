package local.nexus.console.ui;

import local.nexus.console.R;
import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.view.View;
import android.view.ViewGroup;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Tessere che restano sempre le stesse viste: chi cambia posto ci scivola, chi arriva si posa, tutti gli altri non se ne
 * accorgono. Con una colonna sola è un elenco di righe, con il filo di luce tra l'una e l'altra.
 */
@SuppressLint("ViewConstructor")
public final class TileGrid extends ViewGroup {
    private final Motion motion;
    private final int gap, lineGap, travel;
    private final Paint divider;
    private int columns = 1;
    /** Posti di prima, da cui ripartire: vive solo tra un cambio e la misura che lo segue. */
    private Map<View, int[]> before;

    public TileGrid(NexusUi ui, int gap, int lineGap, boolean dividers) {
        super(ui.context());
        motion = ui.motion();
        this.gap = gap;
        this.lineGap = lineGap;
        travel = ui.dp(10);
        divider = dividers ? new Paint() : null;
        setClipChildren(false);
        if (dividers) setWillNotDraw(false);
    }

    /** Mette in fila queste viste. Restituisce falso se erano già così: non succede nulla. */
    public boolean show(List<? extends View> tiles, int columns, boolean animate) {
        boolean same = columns == this.columns && tiles.size() == getChildCount();
        for (int index = 0; same && index < tiles.size(); index++) same = getChildAt(index) == tiles.get(index);
        if (same) return false;
        this.columns = columns;
        if (animate && motion.enabled() && isLaidOut() && isShown()) {
            before = new HashMap<>();
            for (int index = 0; index < getChildCount(); index++) {
                View child = getChildAt(index);
                before.put(child, new int[] { child.getLeft() + Math.round(child.getTranslationX()), child.getTop() + Math.round(child.getTranslationY()) });
            }
        } else before = null;
        Set<View> kept = new HashSet<>(tiles);
        for (int index = getChildCount() - 1; index >= 0; index--) if (!kept.contains(getChildAt(index))) removeViewAt(index);
        for (int index = 0; index < tiles.size(); index++) {
            View tile = tiles.get(index);
            if (getChildAt(index) == tile) continue;
            if (tile.getParent() instanceof ViewGroup) ((ViewGroup) tile.getParent()).removeView(tile);
            if (before == null || !before.containsKey(tile)) still(tile);
            addView(tile, index);
        }
        requestLayout();
        invalidate();
        return true;
    }

    /**
     * Ordine che si muove il meno possibile: il posto di chi esce lo prende l'ultimo, chi arriva si mette in fondo. Con
     * tutte le tessere che scalano di uno, a ogni app aperta sembrava ricaricarsi la pagina.
     */
    public static List<String> steady(List<String> before, List<String> now) {
        List<String> next = new ArrayList<>(before);
        Set<String> wanted = new LinkedHashSet<>(now);
        for (int index = 0; index < next.size(); index++) {
            while (next.size() > index && !wanted.contains(next.get(next.size() - 1))) next.remove(next.size() - 1);
            if (index < next.size() && !wanted.contains(next.get(index))) next.set(index, next.remove(next.size() - 1));
        }
        wanted.removeAll(next);
        next.addAll(wanted);
        return next;
    }

    /** Trasparenza a riposo di una tessera spenta: l'arrivo si ferma lì, senza riaccenderla. */
    public static void rest(View tile, float alpha) {
        if (alpha == resting(tile)) return;
        tile.setTag(R.id.nexus_rest_alpha, alpha);
        tile.animate().cancel();
        still(tile);
    }

    private static float resting(View tile) {
        Object alpha = tile.getTag(R.id.nexus_rest_alpha);
        return alpha instanceof Float ? (Float) alpha : 1f;
    }

    private static void still(View tile) {
        tile.animate().cancel();
        tile.setAlpha(resting(tile));
        tile.setTranslationX(0f);
        tile.setTranslationY(0f);
        tile.setScaleX(1f);
        tile.setScaleY(1f);
    }

    @Override protected void onMeasure(int widthSpec, int heightSpec) {
        int width = MeasureSpec.getSize(widthSpec), cell = MeasureSpec.makeMeasureSpec((width - gap * (columns - 1)) / columns, MeasureSpec.EXACTLY);
        int free = MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED), height = 0;
        for (int line = 0; line * columns < getChildCount(); line++) {
            int first = line * columns, end = Math.min(getChildCount(), first + columns), tallest = 0;
            for (int index = first; index < end; index++) {
                getChildAt(index).measure(cell, free);
                tallest = Math.max(tallest, getChildAt(index).getMeasuredHeight());
            }
            for (int index = first; index < end; index++)
                if (getChildAt(index).getMeasuredHeight() != tallest) getChildAt(index).measure(cell, MeasureSpec.makeMeasureSpec(tallest, MeasureSpec.EXACTLY));
            height += tallest + (line == 0 ? 0 : lineGap);
        }
        setMeasuredDimension(width, height);
    }

    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        int y = 0;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            int column = index % columns;
            if (column == 0 && index > 0) y += getChildAt(index - 1).getMeasuredHeight() + lineGap;
            int x = column * (child.getMeasuredWidth() + gap);
            child.layout(x, y, x + child.getMeasuredWidth(), y + child.getMeasuredHeight());
        }
        if (before == null) return;
        Map<View, int[]> places = before;
        before = null;
        glide(places);
    }

    private void glide(Map<View, int[]> places) {
        boolean pushed = false;
        for (int index = 0; index < getChildCount(); index++) {
            int[] from = places.get(getChildAt(index));
            pushed |= from != null && getChildAt(index).getTop() > from[1];
        }
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            int[] from = places.get(child);
            int x = from == null ? 0 : from[0] - child.getLeft(), y = from == null ? 0 : from[1] - child.getTop();
            if (from != null && x == 0 && y == 0) continue;
            // In diagonale, o risalendo mentre gli altri scendono, le scritte si incrocerebbero: chi salta si riaccende al posto nuovo.
            if (from == null || y != 0 && (columns > 1 || y > 0 && pushed)) { settle(child); continue; }
            child.setTranslationX(x);
            child.setTranslationY(y);
            child.animate().translationX(0f).translationY(0f).setStartDelay(0L).setDuration(motion.duration(NexusMotion.SPRING)).setInterpolator(motion.spring()).start();
        }
    }

    private void settle(View child) {
        child.animate().cancel();
        child.setTranslationX(0f);
        child.setAlpha(0f);
        child.setTranslationY(columns == 1 ? travel : 0f);
        child.setScaleX(columns == 1 ? 1f : .9f);
        child.setScaleY(columns == 1 ? 1f : .9f);
        child.animate().alpha(resting(child)).translationY(0f).scaleX(1f).scaleY(1f).setStartDelay(motion.duration(NexusMotion.PRESS))
            .setDuration(motion.duration(NexusMotion.SPRING)).setInterpolator(motion.spring()).start();
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        // Lo stesso filo che separa le voci nelle altre schede: sfuma ai lati.
        if (divider != null) divider.setShader(new LinearGradient(0f, 0f, Math.max(1, width), 0f,
            new int[] { Color.TRANSPARENT, Color.argb(40, 132, 190, 192), Color.TRANSPARENT }, null, Shader.TileMode.CLAMP));
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (divider == null) return;
        float thick = Math.max(1f, lineGap);
        for (int index = 1; index < getChildCount(); index++) canvas.drawRect(0f, getChildAt(index).getTop() - thick, getWidth(), getChildAt(index).getTop(), divider);
    }

    @Override public boolean hasOverlappingRendering() { return false; }
}
