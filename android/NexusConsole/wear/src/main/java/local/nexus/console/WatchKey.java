package local.nexus.console;

import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.NexusUi;

import android.annotation.SuppressLint;

/** Il tasto di Control al polso: stesso vetro e stesse luci del telefono, con il colpetto dell'orologio e meno fotogrammi nell'attesa. */
@SuppressLint("ViewConstructor")
final class WatchKey extends CommandKeyView {
    static final long WAIT_FRAME_MS = 33L;

    WatchKey(NexusUi ui, int size) { super(ui, size); }

    @Override public WatchKey set(String icon, String description, boolean red, boolean primary) { super.set(icon, description, red, primary); return this; }

    @Override public WatchKey lamps(int... states) { super.lamps(states); return this; }

    @Override protected long waitFrameMs() { return WAIT_FRAME_MS; }

    @Override protected void feel() { WatchTouch.feel(WatchTouch.PRESS); }
}
