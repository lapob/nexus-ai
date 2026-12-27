package local.nexus.console;

import android.graphics.Rect;
import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
import android.widget.Button;
import android.widget.LinearLayout;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

/**
 * Il mixer Voicemeeter: ogni canale è una {@link ChannelRow}, e dentro il cursore si vede il suono che passa. Compare solo se sul
 * PC è aperto; se un canale va e viene le altre righe restano dove sono, aperte com'erano.
 */
final class MixerPanel {
    /** Mentre il mixer si riavvia o cambia uscita l'elenco è incompleto per un attimo: ciò che manca si toglie solo se manca ancora. */
    private static final long GONE_MS = 1_500L;

    private final NexusUi ui;
    private final Handler main;
    private final AudioCommands commands;
    private final Map<String, ChannelRow> channels = new HashMap<>();
    private final LiveLevels levels;
    private final Rect seen = new Rect();
    private final Runnable prune = () -> apply(true);
    private LinearLayout card, list;
    private JSONObject last;
    private String built = "";

    MixerPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground, AudioCommands commands) {
        this.ui = ui;
        this.main = main;
        this.commands = commands;
        levels = new LiveLevels(session, main, new LiveLevels.Watcher() {
            @Override public boolean wanted() { return foreground.active() && inView() && ui.motion().enabled() && !ui.motion().resting(); }
            @Override public void onLevels(JSONObject now) { for (ChannelRow channel : channels.values()) channel.level.bar.setLive(now.optInt(channel.id)); }
        });
    }

    void attach(LinearLayout target) {
        channels.clear();
        built = "";
        card = ui.card();
        card.setTag("audio:mixer");
        LinearLayout head = new LinearLayout(ui.context());
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.addView(ui.bold(ui.text("Voicemeeter", 14, NexusUi.TEXT)), new LinearLayout.LayoutParams(0, -2, 1));
        Button restart = ui.symbol("restart", NexusUi.ACCENT, false);
        restart.setContentDescription("Riavvia il motore audio");
        Notice.names(restart, "Riavvia il motore audio");
        restart.setOnClickListener(view -> commands.send("mixer-restart", null));
        head.addView(restart, new LinearLayout.LayoutParams(ui.dp(48), ui.dp(48)));
        card.addView(head, new LinearLayout.LayoutParams(-1, -2));
        list = new LinearLayout(ui.context());
        list.setOrientation(LinearLayout.VERTICAL);
        card.addView(list, new LinearLayout.LayoutParams(-1, -2));
        card.setVisibility(View.GONE);
        target.addView(card, ui.wrapBlock());
        // Scorrendo fin qui le luci partono subito, senza aspettare la lettura dopo.
        card.addOnAttachStateChangeListener(new View.OnAttachStateChangeListener() {
            private final ViewTreeObserver.OnScrollChangedListener scrolled = levels::follow;
            @Override public void onViewAttachedToWindow(View view) { view.getViewTreeObserver().addOnScrollChangedListener(scrolled); }
            @Override public void onViewDetachedFromWindow(View view) { view.getViewTreeObserver().removeOnScrollChangedListener(scrolled); levels.stop(); }
        });
    }

    void pause() { main.removeCallbacks(prune); levels.stop(); }

    /** I livelli dal vivo costano rete: solo con il mixer almeno in parte sullo schermo. */
    void follow() { levels.follow(); }

    private boolean inView() { return card != null && card.isShown() && list.getLocalVisibleRect(seen); }

    boolean busy() { for (ChannelRow channel : channels.values()) if (channel.busy()) return true; return false; }

    void show(JSONObject mixer) { last = mixer; apply(false); }

    private void apply(boolean sure) {
        if (card == null) return;
        main.removeCallbacks(prune);
        List<JSONObject> strips = MixerChannels.list(last, "strips"), buses = MixerChannels.list(last, "buses");
        StringBuilder shape = new StringBuilder();
        int known = 0;
        for (List<JSONObject> group : List.of(strips, buses)) for (JSONObject one : group) {
            shape.append(one.optString("id")).append(one.optString("name")).append('|');
            if (channels.containsKey(one.optString("id"))) known++;
        }
        if (!shape.toString().equals(built)) {
            if (known < channels.size() && !sure) main.postDelayed(prune, GONE_MS);
            else { built = shape.toString(); arrange(strips, buses); }
        }
        for (List<JSONObject> group : List.of(strips, buses)) for (JSONObject one : group) {
            ChannelRow channel = channels.get(one.optString("id"));
            if (channel != null) channel.show(one);
        }
        levels.follow();
    }

    private void arrange(List<JSONObject> strips, List<JSONObject> buses) {
        Map<String, ChannelRow> before = new HashMap<>(channels);
        channels.clear();
        list.removeAllViews();
        for (JSONObject one : strips) add(before, one).hearOn(buses);
        if (!strips.isEmpty() && !buses.isEmpty()) {
            LinearLayout.LayoutParams gap = new LinearLayout.LayoutParams(-1, ui.dp(1));
            gap.setMargins(0, ui.dp(7), 0, ui.dp(7));
            list.addView(ui.divider(), gap);
        }
        for (JSONObject one : buses) add(before, one);
        card.setVisibility(channels.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private ChannelRow add(Map<String, ChannelRow> before, JSONObject one) {
        ChannelRow row = before.get(one.optString("id"));
        if (row == null || !row.names(one)) row = new ChannelRow(ui, commands, one);
        channels.put(row.id, row);
        list.addView(row, new LinearLayout.LayoutParams(-1, -2));
        return row;
    }
}