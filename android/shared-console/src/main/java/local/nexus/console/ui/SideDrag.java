package local.nexus.console.ui;

import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;

/**
 * Un dito che trascina di lato, sul telefono e sull'orologio: finché non si capisce dove va, né le pagine né lo scorrimento
 * glielo portano via; se sale o scende lo riprendono loro.
 */
public final class SideDrag {
    public interface Track {
        void begins();
        /** Quanta strada ha fatto da dove si è mosso. */
        void moves(float distance);
        /** {@code speed} in pixel al secondo; {@code dropped}: il gesto è stato interrotto. */
        void ends(float speed, boolean dropped);
    }

    private final View host;
    private final Track track;
    private final int slop;
    private VelocityTracker velocity;
    private float startX, startY, lost;
    private boolean dragging, over;

    public SideDrag(View host, Track track) {
        this.host = host;
        this.track = track;
        slop = ViewConfiguration.get(host.getContext()).getScaledTouchSlop();
    }

    public boolean dragging() { return dragging; }

    /** @return true quando il gesto è un trascinamento, e quindi è suo. */
    public boolean feed(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            if (velocity != null) velocity.recycle();
            velocity = VelocityTracker.obtain();
            startX = event.getRawX();
            startY = event.getRawY();
            dragging = over = false;
            hold(true);
        }
        if (velocity == null) return false;
        MotionEvent screen = MotionEvent.obtain(event);
        screen.setLocation(event.getRawX(), event.getRawY());
        velocity.addMovement(screen);
        screen.recycle();
        float across = event.getRawX() - startX, along = event.getRawY() - startY;
        if (action == MotionEvent.ACTION_MOVE) {
            if (!dragging && !over) {
                if (Math.abs(across) > slop && Math.abs(across) > Math.abs(along)) {
                    dragging = true;
                    // Si parte da dove il gesto è stato capito: la luce non salta sotto il dito.
                    lost = Math.signum(across) * slop;
                    track.begins();
                } else if (Math.abs(along) > slop) { over = true; hold(false); }
            }
            if (dragging) track.moves(across - lost);
            return dragging;
        }
        boolean mine = dragging;
        if (action != MotionEvent.ACTION_UP && action != MotionEvent.ACTION_CANCEL) return mine;
        velocity.computeCurrentVelocity(1_000);
        float speed = velocity.getXVelocity();
        velocity.recycle();
        velocity = null;
        dragging = false;
        hold(false);
        if (mine) track.ends(speed, action == MotionEvent.ACTION_CANCEL);
        return mine;
    }

    private void hold(boolean value) { if (host.getParent() != null) host.getParent().requestDisallowInterceptTouchEvent(value); }
}