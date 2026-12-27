package local.nexus.console;

import android.annotation.SuppressLint;
import android.view.Gravity;
import android.widget.LinearLayout;

import local.nexus.console.ui.FaderView;
import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusUi;

/** Un livello da regolare, sempre uguale: muto a sinistra e cursore. Volume generale, programmi e canali del mixer. */
@SuppressLint("ViewConstructor")
final class LevelRow extends LinearLayout {
    interface Mute { void set(boolean muted); }

    final FaderView bar;
    private final MediaKeyView mute;
    private final String name;
    private boolean muted;

    LevelRow(NexusUi ui, String name, String description, FaderView.Listener listener, Mute change) {
        super(ui.context());
        this.name = name;
        setGravity(Gravity.CENTER_VERTICAL);
        mute = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.MUTE);
        mute.setOnClickListener(view -> { muted = !muted; reflect(); change.set(muted); });
        LayoutParams params = new LayoutParams(-2, -2);
        params.leftMargin = -ui.dp(12);
        addView(mute, params);
        bar = new FaderView(ui, listener);
        bar.setContentDescription(description);
        addView(bar, new LayoutParams(0, -2, 1));
    }

    void show(int level, String value, boolean silent) {
        muted = silent;
        bar.setLevel(level, silent);
        if (!bar.dragging()) bar.setValue(value);
        reflect();
    }

    private void reflect() {
        mute.setOn(muted);
        mute.setContentDescription((muted ? "Riattiva " : "Togli l'audio a ") + name);
    }
}