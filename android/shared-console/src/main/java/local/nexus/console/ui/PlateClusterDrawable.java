package local.nexus.console.ui;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;

import java.util.List;

/** Fino a quattro app nello spazio di una lastra: una intera, due in diagonale, tre o quattro a quadrato. */
public final class PlateClusterDrawable extends Drawable implements Drawable.Callback {
    public static final int MOST = 4;
    /** Centro di ogni lastra, in quota del lato, per due e per tre o quattro app. */
    private static final float[][] PAIR = { { .31f, .31f }, { .69f, .69f } }, SQUARE = { { .25f, .25f }, { .75f, .25f }, { .25f, .75f }, { .75f, .75f } };
    private final List<AppPlateDrawable> plates;

    public PlateClusterDrawable(List<AppPlateDrawable> plates) {
        this.plates = plates;
        for (AppPlateDrawable plate : plates) plate.setCallback(this);
    }

    @Override public void draw(Canvas canvas) {
        int count = plates.size();
        float side = Math.min(getBounds().width(), getBounds().height()), scale = count == 1 ? 1f : count == 2 ? .6f : .46f;
        for (int index = 0; index < count; index++) {
            AppPlateDrawable plate = plates.get(index);
            float[] at = count == 1 ? new float[] { .5f, .5f } : count == 2 ? PAIR[index] : SQUARE[index];
            float fit = scale * side / plate.getIntrinsicWidth();
            canvas.save();
            canvas.translate(getBounds().exactCenterX() + (at[0] - .5f) * side, getBounds().exactCenterY() + (at[1] - .5f) * side);
            canvas.scale(fit, fit);
            canvas.translate(-plate.getBounds().exactCenterX(), -plate.getBounds().exactCenterY());
            plate.draw(canvas);
            canvas.restore();
        }
    }

    @Override public void invalidateDrawable(Drawable who) { invalidateSelf(); }
    @Override public void scheduleDrawable(Drawable who, Runnable what, long when) { scheduleSelf(what, when); }
    @Override public void unscheduleDrawable(Drawable who, Runnable what) { unscheduleSelf(what); }
    @Override public boolean setVisible(boolean visible, boolean restart) {
        for (AppPlateDrawable plate : plates) plate.setVisible(visible, restart);
        return super.setVisible(visible, restart);
    }
    @Override public void setAlpha(int alpha) { for (AppPlateDrawable plate : plates) plate.setAlpha(alpha); }
    @Override public void setColorFilter(ColorFilter filter) { for (AppPlateDrawable plate : plates) plate.setColorFilter(filter); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    @Override public int getIntrinsicWidth() { return plates.get(0).getIntrinsicWidth(); }
    @Override public int getIntrinsicHeight() { return plates.get(0).getIntrinsicHeight(); }
}
