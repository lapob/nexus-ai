package local.nexus.console;

import local.nexus.console.ui.LevelBarView;
import local.nexus.console.ui.NexusUi;

import android.text.TextUtils;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Download e giochi in arrivo sul PC, in Panoramica: compare solo quando c'è qualcosa e sparisce qualche ora dopo la fine.
 * I numeri si aggiornano sulle righe che ci sono già.
 */
final class ArrivalsCard {
    /** Le ultime cose arrivate restano in vista per un po', poi la Panoramica torna pulita. */
    private static final long RECENT_MS = 3 * 60 * 60_000L;
    private static final int MOST_DONE = 3;

    private static final class Item {
        String name, state;
        int percent = -1;
        boolean done;
    }

    private final NexusUi ui;
    private final LinearLayout slot;
    private final List<TextView> states = new ArrayList<>();
    private final List<LevelBarView> bars = new ArrayList<>();
    private String shape = "";

    ArrivalsCard(NexusUi ui, LinearLayout slot) { this.ui = ui; this.slot = slot; }

    void show(JSONObject snapshot) {
        List<Item> items = read(snapshot);
        StringBuilder next = new StringBuilder();
        for (Item item : items) next.append(item.name).append(item.done).append(item.percent < 0).append('\n');
        if (!next.toString().equals(shape)) { shape = next.toString(); build(items); }
        for (int index = 0; index < items.size(); index++) {
            Item item = items.get(index);
            if (!item.state.contentEquals(states.get(index).getText())) states.get(index).setText(item.state);
            if (bars.get(index) != null) bars.get(index).setLevel(item.percent, false);
        }
    }

    private static List<Item> read(JSONObject snapshot) {
        List<Item> items = new ArrayList<>();
        JSONObject arrivals = snapshot.optJSONObject("arrivals");
        if (arrivals == null) return items;
        JSONArray active = arrivals.optJSONArray("active"), finished = arrivals.optJSONArray("finished");
        for (int index = 0; active != null && index < active.length(); index++) {
            JSONObject entry = active.optJSONObject(index);
            if (entry == null) continue;
            boolean game = "game".equals(entry.optString("kind"));
            Item item = new Item();
            item.name = entry.optString("name").isEmpty() ? "Download in corso" : entry.optString("name");
            item.percent = entry.optInt("percent", -1);
            long bytes = entry.optLong("bytes");
            item.state = item.percent >= 0 ? "In arrivo, " + item.percent + "%" : game ? "Si prepara" : bytes > 0 ? "In arrivo, " + Formats.formatBytes(bytes) : "In arrivo";
            items.add(item);
        }
        long now = snapshot.optLong("updatedAt", System.currentTimeMillis());
        int shown = 0;
        for (int index = 0; finished != null && index < finished.length() && shown < MOST_DONE; index++) {
            JSONObject entry = finished.optJSONObject(index);
            if (entry == null || now - entry.optLong("at") > RECENT_MS) continue;
            Item item = new Item();
            item.name = entry.optString("name");
            item.done = true;
            item.state = ("game".equals(entry.optString("kind")) ? "Pronto dalle " : "Arrivato alle ") + Formats.clock(entry.optLong("at"));
            items.add(item);
            shown++;
        }
        return items;
    }

    private void build(List<Item> items) {
        slot.removeAllViews();
        states.clear();
        bars.clear();
        if (items.isEmpty()) return;
        LinearLayout card = ui.group(slot, "In arrivo sul PC");
        card.setTag("arrivals:card");
        // I quadranti che seguono non fanno parte di questo gruppo: un respiro in più li separa.
        ((LinearLayout.LayoutParams) card.getLayoutParams()).bottomMargin = ui.dp(18);
        for (int index = 0; index < items.size(); index++) {
            Item item = items.get(index);
            LinearLayout row = (LinearLayout) InboxSection.row(ui, item.done ? "ok" : "update", NexusUi.ACCENT, item.name, item.state, null, "");
            LinearLayout words = (LinearLayout) row.getChildAt(1);
            TextView name = (TextView) words.getChildAt(0);
            name.setMaxLines(2);
            name.setEllipsize(TextUtils.TruncateAt.MIDDLE);
            states.add((TextView) words.getChildAt(1));
            LevelBarView bar = null;
            if (item.percent >= 0) {
                bar = new LevelBarView(ui.context(), ui.motion(), null);
                bar.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
                params.topMargin = ui.dp(6);
                words.addView(bar, params);
            }
            bars.add(bar);
            card.addView(row);
        }
    }
}
