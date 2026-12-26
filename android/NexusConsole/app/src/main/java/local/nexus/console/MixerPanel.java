package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.LevelBarView;
import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.os.Handler;
import android.os.SystemClock;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Il mixer Voicemeeter dentro la scheda dell'audio: ogni ingresso e ogni uscita con muto e livello; per gli ingressi, anche
 * dove si sentono. Compare solo se sul PC è aperto.
 */
final class MixerPanel {
    interface Sender { void send(JSONObject change); }

    private static final String OPEN = "media.mixer";
    private static final long DRAG_MS = 90L, QUIET_MS = 400L;

    private final NexusUi ui;
    private final Handler main;
    private final Sender sender;
    private final android.content.SharedPreferences memory;
    private final List<Channel> channels = new ArrayList<>();
    private LinearLayout slot;
    private String built = "";
    private JSONObject waiting;
    private long quietUntil;
    private final Runnable flush = this::flush;

    MixerPanel(NexusUi ui, Handler main, Sender sender) {
        this.ui = ui;
        this.main = main;
        this.sender = sender;
        memory = ui.context().getSharedPreferences("nexus_panels", android.content.Context.MODE_PRIVATE);
    }

    void attach(LinearLayout card) {
        slot = new LinearLayout(ui.context());
        slot.setOrientation(LinearLayout.VERTICAL);
        card.addView(slot, new LinearLayout.LayoutParams(-1, -2));
        built = "";
        channels.clear();
    }

    void pause() { main.removeCallbacks(flush); waiting = null; }

    /** Un cursore è sotto il dito, o il suo ultimo valore non è ancora tornato: una lettura di prima lo sposterebbe. */
    boolean busy() {
        if (waiting != null || SystemClock.uptimeMillis() < quietUntil) return true;
        for (Channel channel : channels) if (channel.bar.dragging()) return true;
        return false;
    }

    void update(JSONObject mixer) {
        if (slot == null) return;
        List<JSONObject> strips = MixerChannels.list(mixer, "strips"), buses = MixerChannels.list(mixer, "buses");
        StringBuilder shape = new StringBuilder();
        for (List<JSONObject> group : List.of(strips, buses)) for (JSONObject one : group) shape.append(one.optString("id")).append(one.optString("name")).append('|');
        if (!shape.toString().equals(built)) { built = shape.toString(); build(strips, buses); }
        for (Channel channel : channels) channel.show(MixerChannels.find(mixer, channel.id));
    }

    private void build(List<JSONObject> strips, List<JSONObject> buses) {
        slot.removeAllViews();
        channels.clear();
        if (strips.isEmpty() && buses.isEmpty()) return;
        FoldView fold = new FoldView(ui, memory.getBoolean(OPEN, true));
        Button toggle = ui.fold("Voicemeeter", fold);
        toggle.setOnClickListener(view -> { fold.setOpen(!fold.isOpen(), true); memory.edit().putBoolean(OPEN, fold.isOpen()).apply(); });
        LinearLayout.LayoutParams params = ui.foldRow();
        params.topMargin = -ui.dp(8);
        slot.addView(toggle, params);
        slot.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        for (JSONObject one : strips) add(fold.body(), one, buses);
        fold.body().addView(ui.divider(), gap());
        for (JSONObject one : buses) add(fold.body(), one, List.of());
    }

    private LinearLayout.LayoutParams gap() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, ui.dp(1));
        params.setMargins(0, ui.dp(6), 0, ui.dp(10));
        return params;
    }

    private void add(LinearLayout body, JSONObject one, List<JSONObject> buses) {
        Channel channel = new Channel(one, buses);
        channels.add(channel);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = ui.dp(4);
        body.addView(channel.root, params);
    }

    private void change(JSONObject value) { quietUntil = 0L; sender.send(value); }

    private void flush() {
        if (waiting == null) return;
        JSONObject value = waiting;
        waiting = null;
        sender.send(value);
        quietUntil = SystemClock.uptimeMillis() + QUIET_MS;
    }

    /** Una riga: nome e uscite sopra, muto, livello e decibel sotto. */
    private final class Channel {
        final String id, name;
        final LinearLayout root = new LinearLayout(ui.context());
        final LevelBarView bar;
        private final MediaKeyView mute;
        private final TextView title, value;
        private final List<TextView> routes = new ArrayList<>();
        private boolean muted;

        Channel(JSONObject one, List<JSONObject> buses) {
            id = one.optString("id");
            name = MixerChannels.name(one);
            root.setOrientation(LinearLayout.VERTICAL);
            LinearLayout top = row();
            title = ui.medium(ui.text(one.optString("tag").isEmpty() ? name : one.optString("tag") + "  " + name, 13, NexusUi.TEXT));
            title.setMaxLines(1);
            title.setEllipsize(android.text.TextUtils.TruncateAt.END);
            top.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
            for (JSONObject bus : buses) top.addView(route(bus), new LinearLayout.LayoutParams(ui.dp(42), ui.dp(40)));
            top.setMinimumHeight(ui.dp(buses.isEmpty() ? 26 : 40));
            root.addView(top, new LinearLayout.LayoutParams(-1, -2));

            LinearLayout level = row();
            mute = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.MUTE);
            mute.setOnClickListener(view -> { mute.setOn(!muted); change(ConsoleSession.json("id", id, "muted", !muted)); });
            LinearLayout.LayoutParams muteParams = new LinearLayout.LayoutParams(-2, -2);
            muteParams.leftMargin = -ui.dp(12);
            level.addView(mute, muteParams);
            bar = new LevelBarView(ui.context(), ui.motion(), this::moved);
            bar.setContentDescription("Livello di " + name);
            level.addView(bar, new LinearLayout.LayoutParams(0, -2, 1));
            value = ui.medium(ui.text("", 12, NexusUi.TEXT));
            value.setGravity(Gravity.END);
            value.setMinWidth((int) Math.ceil(value.getPaint().measureText("−88,8 dB")) + ui.dp(12));
            value.setMaxLines(1);
            level.addView(value);
            root.addView(level, new LinearLayout.LayoutParams(-1, -2));
        }

        private LinearLayout row() {
            LinearLayout row = new LinearLayout(ui.context());
            row.setGravity(Gravity.CENTER_VERTICAL);
            return row;
        }

        /** Un'uscita dove questo canale si sente: accesa o spenta con un tocco. */
        private TextView route(JSONObject bus) {
            TextView key = ui.medium(ui.text(bus.optString("tag"), 12, NexusUi.MUTED));
            key.setTag(bus.optString("id"));
            key.setGravity(Gravity.CENTER);
            key.setFocusable(true);
            key.setClickable(true);
            key.setOnClickListener(view -> {
                boolean on = !key.isSelected();
                light(key, on);
                change(ConsoleSession.json("id", id, "route", bus.optString("id"), "on", on));
            });
            key.setContentDescription(name + " su " + MixerChannels.name(bus));
            routes.add(key);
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

        private void moved(int level, boolean settled) {
            double gain = MixerChannels.fromBar(level);
            value.setText(MixerChannels.decibels(gain));
            boolean idle = waiting == null;
            waiting = ConsoleSession.json("id", id, "gain", gain);
            if (settled) { main.removeCallbacks(flush); flush(); }
            else if (idle) main.postDelayed(flush, DRAG_MS);
        }

        void show(JSONObject one) {
            if (one == null) return;
            muted = one.optBoolean("muted");
            double gain = one.optDouble("gain");
            bar.setLevel(MixerChannels.bar(gain), muted);
            String level = MixerChannels.decibels(gain);
            value.setAlpha(muted ? .45f : 1f);
            if (!level.contentEquals(value.getText())) value.setText(level);
            mute.setOn(muted);
            mute.setContentDescription((muted ? "Riattiva " : "Togli l'audio a ") + name);
            // Il nome si accende sul canale che sta suonando.
            title.setTextColor(one.optBoolean("live") ? NexusUi.ACCENT : NexusUi.TEXT);
            String on = String.valueOf(one.optJSONArray("routes") == null ? new JSONArray() : one.optJSONArray("routes"));
            for (TextView key : routes) light(key, on.contains("\"" + key.getTag() + "\""));
        }
    }
}