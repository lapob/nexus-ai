package local.nexus.console;

import local.nexus.console.ui.EqualizerView;
import local.nexus.console.ui.NexusUi;

import android.annotation.SuppressLint;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.AbsListView;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * L'equalizzatore di un canale a tutto schermo: il dito prende una banda, la corona la regola. Sotto, lungo la cornice, acceso
 * o spento e ritorno a zero; il nome in alto porta agli altri canali.
 */
@SuppressLint("ViewConstructor")
final class WatchEqualizer extends FrameLayout implements WatchSheet {
    interface Commands { void change(JSONObject value); void channels(View from); }

    private static final float ORBIT = .37f, KEY = .165f;

    private final TextView title;
    private final EqualizerView bands;
    private final WatchKey power, flat;
    private final int size;
    private String id = "";
    private boolean on;
    private Boolean switched;

    WatchEqualizer(NexusUi ui, int size, Commands commands) {
        super(ui.context());
        this.size = size;
        title = ui.bold(ui.text("", 14, NexusUi.TEXT));
        title.setGravity(Gravity.CENTER);
        title.setMaxLines(1);
        title.setEllipsize(TextUtils.TruncateAt.END);
        title.setMinHeight(ui.dp(40));
        title.setFocusable(true);
        title.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); commands.channels(view); });
        WatchPages.place(this, title, size, .5f, .135f, .52f);
        bands = new EqualizerView(ui, (band, gain) -> commands.change(ConsoleSession.json("id", id, "band", band, "gain", gain))).wrist(Math.round(size * .54f), Math.round(size * .1f));
        WatchPages.place(this, bands, size, .5f, .485f, .82f);
        int diameter = Math.round(size * KEY);
        power = new WatchKey(ui, diameter).set("pulse", "Equalizzatore", false, true);
        power.setOnClickListener(view -> { on = !on; light(); commands.change(ConsoleSession.json("id", id, "eq", on)); });
        flat = new WatchKey(ui, diameter).set("restart", "Riporta tutte le bande a zero", false, true);
        flat.setOnClickListener(view -> commands.change(ConsoleSession.json("id", id, "flat", true)));
        WatchPages.place(this, power, size, .5f, .87f, 0f);
        WatchPages.place(this, flat, size, .5f, .87f, 0f);
    }

    /** Il canale con un equalizzatore tra quelli del mixer: quello scelto, o l'uscita che si sente di più. */
    static JSONObject target(JSONObject mixer, String tuned) {
        JSONObject chosen = tuned.isEmpty() ? null : MixerChannels.find(mixer, tuned), best = null;
        if (chosen != null && chosen.has("eq")) return chosen;
        for (JSONObject bus : MixerChannels.list(mixer, "buses")) {
            if (!bus.has("eq") || !bus.optString("tag").startsWith("A")) continue;
            if (best == null || best.optBoolean("muted") && !bus.optBoolean("muted") || best.optBoolean("muted") == bus.optBoolean("muted") && bus.optDouble("gain") > best.optDouble("gain")) best = bus;
        }
        return best;
    }

    String channel() { return id; }

    void show(JSONObject channel) {
        JSONObject eq = channel == null ? null : channel.optJSONObject("eq");
        if (eq == null) return;
        id = channel.optString("id");
        String name = MixerChannels.name(channel);
        if (!name.contentEquals(title.getText())) title.setText(name);
        title.setContentDescription(name + ". Scegli un altro canale");
        boolean switches = eq.has("on");
        on = eq.optBoolean("on", true);
        bands.show(name, MixerChannels.tones(eq), MixerChannels.toneNames(eq), on);
        light();
        if (switched != null && switched == switches) return;
        switched = switches;
        power.setVisibility(switches ? VISIBLE : INVISIBLE);
        side(power, switches ? 115f : 90f);
        side(flat, switches ? 65f : 90f);
    }

    /** Due tasti lungo la cornice, o uno solo al centro quando il canale non ha un interruttore. */
    private void side(View key, float degrees) {
        double angle = Math.toRadians(degrees);
        WatchPages.reposition(key, .5f + ORBIT * (float) Math.cos(angle), .5f + ORBIT * (float) Math.sin(angle), size);
    }

    private void light() {
        power.lamps(on ? WatchKey.ON : WatchKey.OFF);
        power.setContentDescription(on ? "Spegni l'equalizzatore" : "Accendi l'equalizzatore");
    }

    @Override public View view() { return this; }
    @Override public AbsListView list() { return null; }
    @Override public void step(int direction) { bands.step(direction); WatchTouch.feel(WatchTouch.FINE); }
}