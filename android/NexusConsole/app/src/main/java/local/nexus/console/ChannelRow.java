package local.nexus.console;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

import local.nexus.console.ui.EqualizerView;
import local.nexus.console.ui.FaderView;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;

/**
 * Un canale di Voicemeeter: muto e livello; toccandolo si apre sul posto tutto ciò che quel canale sa fare davvero, cioè dove si
 * sente, equalizzatore, mono e solo, e per i microfoni gli effetti della voce.
 */
@SuppressLint("ViewConstructor")
final class ChannelRow extends LinearLayout {
    private static final String[] VOICE = { "comp", "gate", "denoiser" }, VOICE_NAMES = { "Compressore", "Gate", "Rumore" };

    final String id;
    final LevelRow level;
    private final String name, tag;
    private final NexusUi ui;
    private final AudioCommands commands;
    private final FoldView fold;
    private final LinearLayout routes, switches;
    private final EqualizerView equalizer;
    private final List<TextView> keys = new ArrayList<>();
    private final List<FaderView> voice = new ArrayList<>();
    private String buses = "";

    ChannelRow(NexusUi ui, AudioCommands commands, JSONObject one) {
        super(ui.context());
        this.ui = ui;
        this.commands = commands;
        id = one.optString("id");
        name = MixerChannels.name(one);
        tag = one.optString("tag");
        setOrientation(VERTICAL);
        level = new LevelRow(ui, name, "Livello di " + name, this::moved, muted -> change("muted", muted));
        level.bar.setDetent(MixerChannels.bar(0d));
        level.bar.setName(name, tag);
        addView(level, new LayoutParams(-1, -2));
        fold = new FoldView(ui, false);
        level.bar.setOnClickListener(view -> fold.setOpen(!fold.isOpen(), true));
        addView(fold, new LayoutParams(-1, -2));
        LinearLayout body = fold.body();
        body.setPadding(ui.dp(36), 0, 0, ui.dp(8));
        routes = keysRow();
        body.addView(routes, keysPlace());
        equalizer = new EqualizerView(ui, (band, gain) -> commands.send("channel", ConsoleSession.json("id", id, "band", band, "gain", gain)));
        body.addView(equalizer, new LayoutParams(-1, -2));
        switches = keysRow();
        body.addView(switches, keysPlace());
        JSONObject eq = one.optJSONObject("eq");
        equalizer.setVisibility(eq == null ? GONE : VISIBLE);
        if (eq != null && eq.has("on")) toggle(switches, "eq", "EQ", "Equalizzatore di " + name);
        if (one.has("mono")) toggle(switches, "mono", "Mono", "Mono su " + name);
        if (one.has("solo")) toggle(switches, "solo", "Solo", "Ascolta solo " + name);
        if (eq != null) {
            TextView flat = key("0 dB", "Azzera l'equalizzatore di " + name);
            flat.setOnClickListener(view -> commands.send("channel", ConsoleSession.json("id", id, "flat", true)));
            switches.addView(flat, new LayoutParams(0, ui.dp(44), 1));
        }
        JSONArray effects = one.optJSONArray("voice");
        for (int index = 0; effects != null && index < Math.min(effects.length(), VOICE.length); index++) body.addView(effect(index), new LayoutParams(-1, -2));
    }

    /** È ancora lo stesso canale, con le stesse possibilità: la riga resta com'è, aperta o chiusa. */
    boolean names(JSONObject one) { return name.equals(MixerChannels.name(one)) && tag.equals(one.optString("tag")); }

    boolean busy() {
        for (FaderView one : voice) if (one.dragging()) return true;
        return level.bar.dragging() || equalizer.dragging();
    }

    private void change(String what, Object value) { commands.send("channel", ConsoleSession.json("id", id, what, value)); }

    private void moved(int at, boolean settled) {
        double gain = MixerChannels.fromBar(at);
        level.bar.setValue(MixerChannels.decibels(gain));
        change("gain", gain);
    }

    /** I tasti hanno aria attorno: la riga sporge di altrettanto, e i bordi restano in linea con i cursori. */
    private LayoutParams keysPlace() {
        LayoutParams params = new LayoutParams(-1, -2);
        params.setMargins(-ui.dp(3), 0, -ui.dp(3), 0);
        return params;
    }

    private LinearLayout keysRow() {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        return row;
    }

    private FaderView effect(int index) {
        FaderView[] made = new FaderView[1];
        made[0] = new FaderView(ui, (at, settled) -> { made[0].setValue(amount(at / 10d)); change(VOICE[index], at / 10d); });
        made[0].setName(VOICE_NAMES[index], "");
        made[0].setContentDescription(VOICE_NAMES[index] + " di " + name);
        voice.add(made[0]);
        return made[0];
    }

    private static String amount(double value) { return String.format(java.util.Locale.ITALIAN, "%.1f", value); }

    /** Acceso o spento con un tocco; la chiave è il nome del comando. */
    private void toggle(LinearLayout row, String what, String text, String description) {
        TextView key = key(text, description);
        key.setTag(what);
        key.setOnClickListener(view -> { boolean on = !key.isSelected(); light(key, on); change(what, on); });
        keys.add(key);
        row.addView(key, new LayoutParams(0, ui.dp(44), 1));
    }

    /** Dove si sente: le uscite possono comparire o sparire senza che la riga si chiuda. */
    void hearOn(List<JSONObject> outputs) {
        StringBuilder shape = new StringBuilder();
        for (JSONObject bus : outputs) shape.append(bus.optString("id")).append(bus.optString("tag")).append('|');
        if (shape.toString().equals(buses)) return;
        buses = shape.toString();
        for (int index = 0; index < routes.getChildCount(); index++) keys.remove((TextView) routes.getChildAt(index));
        routes.removeAllViews();
        for (JSONObject bus : outputs) {
            String target = bus.optString("id");
            TextView key = key(bus.optString("tag"), name + " su " + MixerChannels.name(bus));
            key.setTag(target);
            key.setOnClickListener(view -> {
                boolean on = !key.isSelected();
                light(key, on);
                commands.send("channel", ConsoleSession.json("id", id, "route", target, "on", on));
            });
            keys.add(key);
            routes.addView(key, new LayoutParams(0, ui.dp(44), 1));
        }
    }

    private TextView key(String text, String description) {
        TextView key = ui.medium(ui.text(text, 12, NexusUi.MUTED));
        key.setGravity(Gravity.CENTER);
        key.setMaxLines(1);
        key.setFocusable(true);
        key.setClickable(true);
        key.setContentDescription(description);
        light(key, false);
        return key;
    }

    private void light(TextView key, boolean on) {
        if (key.getBackground() != null && key.isSelected() == on) return;
        key.setSelected(on);
        key.setTextColor(on ? NexusUi.ACCENT : NexusUi.MUTED);
        // Il segno resta dentro l'area di tocco, con la sua aria attorno.
        key.setBackground(new android.graphics.drawable.InsetDrawable(ui.pressable(
            ui.rounded(on ? Color.rgb(10, 44, 46) : Color.TRANSPARENT, 10, on ? Color.argb(150, 101, 221, 218) : Color.argb(50, 150, 190, 192)), NexusUi.SURFACE, 10, false), ui.dp(3), ui.dp(6), ui.dp(3), ui.dp(6)));
    }

    void show(JSONObject one) {
        double gain = one.optDouble("gain");
        level.show(MixerChannels.bar(gain), MixerChannels.decibels(gain), one.optBoolean("muted"));
        JSONObject eq = one.optJSONObject("eq");
        if (eq != null) equalizer.show(name, MixerChannels.tones(eq), MixerChannels.toneNames(eq), eq.optBoolean("on", true));
        String heard = String.valueOf(one.optJSONArray("routes"));
        StringBuilder where = new StringBuilder();
        for (TextView key : keys) {
            String what = String.valueOf(key.getTag());
            boolean route = key.getParent() == routes, on = route ? heard.contains("\"" + what + "\"") : "eq".equals(what) ? eq != null && eq.optBoolean("on") : one.optBoolean(what);
            light(key, on);
            if (route && on) where.append(where.length() == 0 ? "" : " ").append(key.getText());
        }
        if (tag.isEmpty()) level.bar.setName(name, where.toString());
        JSONArray effects = one.optJSONArray("voice");
        for (int index = 0; effects != null && index < voice.size(); index++) {
            FaderView bar = voice.get(index);
            if (bar.dragging()) continue;
            bar.setLevel((int) Math.round(effects.optDouble(index) * 10d), false);
            bar.setValue(amount(effects.optDouble(index)));
        }
    }
}