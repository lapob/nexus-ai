package local.nexus.console;

import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.WindowView;

import android.os.Handler;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.AbsListView;
import android.widget.FrameLayout;
import android.widget.TextView;

/** Che cosa mostra un'app sul PC, dal polso: un tocco o la corona avvicinano, il dito sposta, il tasto la porta davanti. */
final class WatchLook implements WatchSheet {
    private final FrameLayout root;
    private final WindowView picture;
    private final WindowPeek peek;

    WatchLook(NexusUi ui, ConsoleSession session, Handler main, int size, String id, String label, java.util.function.BooleanSupplier awake, Runnable front) {
        root = new FrameLayout(ui.context());
        TextView name = ui.bold(ui.text(label, 13, NexusUi.TEXT));
        name.setGravity(Gravity.CENTER);
        name.setMaxLines(1);
        name.setEllipsize(TextUtils.TruncateAt.END);
        WatchPages.place(root, name, size, .5f, .14f, .52f);
        picture = new WindowView(ui, 1f);
        FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(Math.round(size * .82f), Math.round(size * .49f), Gravity.CENTER_HORIZONTAL);
        place.topMargin = Math.round(size * .225f);
        root.addView(picture, place);
        WatchKey key = new WatchKey(ui, Math.round(size * .19f)).set("front", "Porta " + label + " davanti sul PC", false, true);
        key.setOnClickListener(view -> front.run());
        WatchPages.place(root, key, size, .5f, .84f, 0f);
        peek = new WindowPeek(session, main, picture, true, awake);
        root.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
            @Override public void onViewAttachedToWindow(View view) { peek.open(id, label); }
            @Override public void onViewDetachedFromWindow(View view) { peek.close(); }
        });
    }

    @Override public View view() { return root; }
    @Override public AbsListView list() { return null; }
    @Override public void step(int direction) { WatchTouch.feel(WatchTouch.STEP); picture.step(direction); }
}
