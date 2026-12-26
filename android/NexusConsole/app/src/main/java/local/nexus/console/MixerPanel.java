package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.FaderView;
import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.graphics.Rect;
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
 * Il mixer Voicemeeter dentro la scheda dell'audio: ogni canale è una riga con muto e cursore, e dentro il cursore si vede
 * il suono che passa. Toccando un ingresso si apre dove si sente. Compare solo se sul PC è aperto.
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
    private final LiveLevels levels;
    private FoldView fold;

    MixerPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground, Sender sender) {
        this.ui = ui;
        this.main = main;
        this.sender = sender;
        levels = new LiveLevels(session, main, new LiveLevels.Watcher() {
            @Override public boolean wanted() { return foreground.active() && inView() && ui.motion().enabled() && !ui.motion().resting(); }
            @Override public void onLevels(JSONObject now) { for (Channel channel : channels) channel.bar.setLive(now.optInt(channel.id)); }
        });
        memory = ui.context().getSharedPreferences("nexus_panels", android.content.Context.MODE_PRIVATE);
    }

    void attach(LinearLayout card) {
        slot = new LinearLayout(ui.context());
        slot.setOrientation(LinearLayout.VERTICAL);
        card.addView(slot, new LinearLayout.LayoutParams(-1, -2));
        built = "";
        fold = null;
        channels.clear();
        // Scorrendo fin qui le luci partono subito, senza aspettare la lettura dopo.
        slot.addOnAttachStateChangeListener(new android.view.View.OnAttachStateChangeListener() {
            private final android.view.ViewTreeObserver.OnScrollChangedListener scrolled = levels::follow;
            @Override public void onViewAttachedToWindow(android.view.View view) { view.getViewTreeObserver().addOnScrollChangedListener(scrolled); }
            @Override public void onViewDetachedFromWindow(android.view.View view) { view.getViewTreeObserver().removeOnScrollChangedListener(scrolled); levels.stop(); }
        });
    }

    void pause() { main.removeCallbacks(flush); waiting = null; levels.stop(); }

    /** I livelli dal vivo costano rete: solo con il mixer aperto e almeno in parte sullo schermo. */
    void follow() { levels.follow(); }

    private final Rect seen = new Rect();
    private boolean inView() { return fold != null && fold.isOpen() && fold.isShown() && fold.getLocalVisibleRect(seen); }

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
        fold = null;
        if (strips.isEmpty() && buses.isEmpty()) return;
        fold = new FoldView(ui, memory.getBoolean(OPEN, true));
        Button toggle = ui.fold("Voicemeeter", fold);
        toggle.setOnClickListener(view -> { fold.setOpen(!fold.isOpen(), true); memory.edit().putBoolean(OPEN, fold.isOpen()).apply(); levels.follow(); });
        LinearLayout.LayoutParams params = ui.foldRow();
        slot.addView(toggle, params);
        slot.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        for (JSONObject one : strips) add(fold.body(), one, buses);
        fold.body().addView(ui.divider(), gap());
        for (JSONObject one : buses) add(fold.body(), one, List.of());
    }

    private LinearLayout.LayoutParams gap() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, ui.dp(1));
        params.setMargins(0, ui.dp(7), 0, ui.dp(7));
        return params;
    }

    private void add(LinearLayout body, JSONObject one, List<JSONObject> buses) {
        Channel channel = new Channel(one, buses);
        channels.add(channel);
        body.addView(channel.root, new LinearLayout.LayoutParams(-1, -2));
    }

    private void change(JSONObject value) { quietUntil = 0L; sender.send(value); }

    private void flush() {
        if (waiting == null) return;
        JSONObject value = waiting;
        waiting = null;
        sender.send(value);
        quietUntil = SystemClock.uptimeMillis() + QUIET_MS;
    }

    /** Muto e cursore; sotto, a richiesta, le uscite dove il canale si sente. */
    private final class Channel {
        final String id, name;
        final LinearLayout root = new LinearLayout(ui.context());
        final FaderView bar;
        private final MediaKeyView mute;
        private final List<TextView> routes = new ArrayList<>();
        private boolean muted;

        Channel(JSONObject one, List<JSONObject> buses) {
            id = one.optString("id");
            name = MixerChannels.name(one);
            root.setOrientation(LinearLayout.VERTICAL);
            LinearLayout level = row();
            mute = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.MUTE);
            mute.setOnClickListener(view -> { mute.setOn(!muted); change(ConsoleSession.json("id", id, "muted", !muted)); });
            LinearLayout.LayoutParams muteParams = new LinearLayout.LayoutParams(-2, -2);
            muteParams.leftMargin = -ui.dp(12);
            level.addView(mute, muteParams);
            bar = new FaderView(ui, this::moved);
            bar.setDetent(MixerChannels.bar(0d));
            bar.setContentDescription("Livello di " + name + (buses.isEmpty() ? "" : ". Tocca per scegliere dove si sente"));
            level.addView(bar, new LinearLayout.LayoutParams(0, -2, 1));
            root.addView(level, new LinearLayout.LayoutParams(-1, -2));
            if (buses.isEmpty()) { bar.setName(name, one.optString("tag")); return; }
            FoldView where = new FoldView(ui, false);
            LinearLayout keys = row();
            keys.setPadding(ui.dp(34), 0, 0, ui.dp(4));
            for (JSONObject bus : buses) keys.addView(route(bus), new LinearLayout.LayoutParams(0, ui.dp(44), 1));
            where.body().addView(keys, new LinearLayout.LayoutParams(-1, -2));
            root.addView(where, new LinearLayout.LayoutParams(-1, -2));
            bar.setOnClickListener(view -> where.setOpen(!where.isOpen(), true));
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
            bar.setValue(MixerChannels.decibels(gain));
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
            if (!bar.dragging()) bar.setValue(MixerChannels.decibels(gain));
            mute.setOn(muted);
            mute.setContentDescription((muted ? "Riattiva " : "Togli l'audio a ") + name);
            if (routes.isEmpty()) return;
            String on = String.valueOf(one.optJSONArray("routes") == null ? new JSONArray() : one.optJSONArray("routes"));
            StringBuilder where = new StringBuilder();
            for (TextView key : routes) {
                boolean heard = on.contains("\"" + key.getTag() + "\"");
                light(key, heard);
                if (heard) where.append(where.length() == 0 ? "" : " ").append(key.getText());
            }
            bar.setName(name, where.toString());
        }
    }
}