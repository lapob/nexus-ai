package local.nexus.console;

import local.nexus.console.ui.ChoiceRow;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.PowerToggleView;

import android.graphics.Color;
import android.os.Handler;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * «Se succede, allora» nel Nucleo: soglie su temperature e RAM che avvisano o spengono l'AI. La scheda si costruisce
 * una volta sola; ogni regola entra, cambia ed esce sul posto, così nessun movimento viene interrotto da un dato nuovo.
 */
final class RulesPanel {
    private static final long POLL_MS = 30_000L;

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private final Map<String, Rule> rules = new LinkedHashMap<>();
    private LinearLayout slot, list;
    private FoldView builder;
    private ChoiceRow levels;
    private TextView intro;
    private JSONObject last;
    private int sensor, level = 1, action;
    private boolean inFlight, sending;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (slot.isShown() || last == null) refresh();
            main.postDelayed(this, POLL_MS);
        }
    };

    RulesPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
    }

    void attach(LinearLayout target) { slot = target; list = null; rules.clear(); render(); resume(); }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); }

    // #region Dati

    private void refresh() {
        if (inFlight || sending || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/rules", null, true, this::received, true, () -> inFlight = false);
    }

    private void received(JSONObject result) {
        inFlight = false;
        // Una lettura partita prima di un comando riporterebbe indietro l'interruttore appena toccato.
        if (sending) return;
        last = result.optBoolean("available") ? result : null;
        render();
    }

    private void send(String op, Object... fields) {
        if (sending) return;
        sending = true;
        JSONObject body = new JSONObject();
        try {
            body.put("op", op);
            for (int index = 0; index + 1 < fields.length; index += 2) body.put((String) fields[index], fields[index + 1]);
        } catch (Exception ignored) { }
        session.request("POST", "/api/rules", body, true, result -> { sending = false; received(result); }, false, () -> { sending = false; render(); });
    }

    // #endregion

    // #region Scheda

    private void render() {
        if (slot == null) return;
        if (last == null) { if (list != null) { slot.removeAllViews(); list = null; rules.clear(); } return; }
        if (list == null) build();
        JSONArray items = last.optJSONArray("rules");
        Set<String> alive = new HashSet<>();
        for (int index = 0; items != null && index < items.length(); index++) {
            JSONObject item = items.optJSONObject(index);
            if (item == null) continue;
            String id = item.optString("id");
            alive.add(id);
            Rule rule = rules.get(id);
            if (rule == null) {
                rule = new Rule(id);
                rules.put(id, rule);
                rule.show(item);
                list.addView(rule.shell, new LinearLayout.LayoutParams(-1, -2));
                rule.shell.setOpen(true);
            } else rule.show(item);
            // Il filo separa una regola dall'altra: sopra la prima non serve.
            rule.shell.body().getChildAt(0).setVisibility(alive.size() == 1 ? android.view.View.GONE : android.view.View.VISIBLE);
        }
        for (String id : new ArrayList<>(rules.keySet())) if (!alive.contains(id)) rules.remove(id).leave();
        intro.setText(alive.isEmpty() ? "Un avviso quando il PC si scalda o la RAM si riempie." : "");
        intro.setVisibility(alive.isEmpty() ? android.view.View.VISIBLE : android.view.View.GONE);
    }

    private void build() {
        slot.removeAllViews();
        LinearLayout card = ui.group(slot, "Se succede, allora");
        card.setTag("rules");
        intro = note("");
        card.addView(intro);
        list = new LinearLayout(ui.context());
        list.setOrientation(LinearLayout.VERTICAL);
        card.addView(list, new LinearLayout.LayoutParams(-1, -2));
        builder = new FoldView(ui, builder != null && builder.isOpen());
        Button toggle = ui.fold("Nuova regola", builder);
        toggle.setTag("rules:new");
        toggle.setOnClickListener(view -> builder.setOpen(!builder.isOpen(), true));
        card.addView(toggle, ui.foldRow());
        card.addView(builder, new LinearLayout.LayoutParams(-1, -2));
        buildForm(builder.body());
    }

    /** Tre scelte e un pulsante: cosa, oltre quanto, che fare. */
    private void buildForm(LinearLayout form) {
        JSONArray sensors = last.optJSONArray("sensors"), actions = last.optJSONArray("actions");
        if (sensors == null || actions == null || sensors.length() == 0) return;
        form.addView(label("Se supera la soglia"));
        ChoiceRow what = new ChoiceRow(ui, sensors.length(), index -> { sensor = index; nameLevels(); });
        for (int index = 0; index < sensors.length(); index++) {
            String name = sensors.optJSONObject(index).optString("label");
            what.name(index, name.replace("Temperatura ", "").replace(" occupata", ""), name);
        }
        what.select(sensor);
        form.addView(what.view(), new LinearLayout.LayoutParams(-1, -2));
        levels = new ChoiceRow(ui, sensors.optJSONObject(0).optJSONArray("choices").length(), index -> level = index);
        nameLevels();
        levels.select(level);
        LinearLayout.LayoutParams gap = new LinearLayout.LayoutParams(-1, -2);
        gap.topMargin = ui.dp(8);
        form.addView(levels.view(), gap);
        form.addView(label("Allora"));
        ChoiceRow then = new ChoiceRow(ui, actions.length(), index -> action = index);
        for (int index = 0; index < actions.length(); index++) {
            JSONObject item = actions.optJSONObject(index);
            then.name(index, "ai-stop".equals(item.optString("id")) ? "Spegni anche l'AI" : item.optString("label"), item.optString("label"));
        }
        then.select(action);
        form.addView(then.view(), new LinearLayout.LayoutParams(-1, -2));
        Button create = ui.button("Crea la regola", true, false);
        create.setTag("rules:create");
        create.setOnClickListener(view -> {
            JSONObject chosen = last == null ? null : last.optJSONArray("sensors").optJSONObject(sensor);
            if (chosen == null) return;
            builder.setOpen(false);
            send("rule", "sensor", chosen.optString("id"), "above", chosen.optJSONArray("choices").optInt(level),
                "action", last.optJSONArray("actions").optJSONObject(action).optString("id"));
        });
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(0, ui.dp(12), 0, ui.dp(8));
        form.addView(create, params);
    }

    /** Ogni misura ha le sue soglie: cambiano i numeri, non i pulsanti. */
    private void nameLevels() {
        JSONObject chosen = last.optJSONArray("sensors").optJSONObject(sensor);
        String unit = chosen.optString("unit");
        JSONArray choices = chosen.optJSONArray("choices");
        for (int index = 0; index < choices.length(); index++) levels.name(index, choices.optInt(index) + unit.trim().replace("°C", "°"), "Oltre " + choices.optInt(index) + unit);
    }

    private TextView note(String text) {
        TextView view = ui.text(text, 12, NexusUi.MUTED);
        view.setLineSpacing(ui.dp(2), 1f);
        return view;
    }

    private TextView label(String text) {
        TextView view = ui.text(text, 12, NexusUi.MUTED);
        view.setPadding(0, ui.dp(12), 0, ui.dp(7));
        return view;
    }

    // #endregion

    // #region Una regola

    /** Riga viva: il testo apre i dettagli, l'interruttore sospende. Entra ed esce a fisarmonica. */
    private final class Rule {
        final FoldView shell = new FoldView(ui, false);
        private final FoldView more = new FoldView(ui, false);
        private final TextView name, detail;
        private final LinearLayout words;
        private final PowerToggleView toggle;
        private boolean enabled;

        Rule(String id) {
            LinearLayout body = shell.body();
            LinearLayout row = new LinearLayout(ui.context());
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(0, ui.dp(4), 0, ui.dp(4));
            words = new LinearLayout(ui.context());
            words.setOrientation(LinearLayout.VERTICAL);
            words.setPadding(ui.dp(8), ui.dp(6), ui.dp(8), ui.dp(6));
            words.setMinimumHeight(ui.dp(48));
            words.setGravity(Gravity.CENTER_VERTICAL);
            words.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 14, Color.TRANSPARENT), Color.rgb(9, 30, 32), 14, false));
            words.setClickable(true);
            words.setFocusable(true);
            words.setOnClickListener(view -> more.setOpen(!more.isOpen(), true));
            name = ui.bold(ui.text("", 14, NexusUi.TEXT));
            detail = note("");
            detail.setPadding(0, ui.dp(2), 0, 0);
            words.addView(name);
            words.addView(detail);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
            params.leftMargin = -ui.dp(8);
            params.rightMargin = ui.dp(8);
            row.addView(words, params);
            toggle = new PowerToggleView(ui.context(), ui.motion());
            toggle.setOnClickListener(view -> { if (sending) return; toggle.setState(PowerToggleView.MOVING); send("enable", "id", id, "on", !enabled); });
            row.addView(toggle, new LinearLayout.LayoutParams(-2, -2));
            body.setPadding(0, ui.dp(8), 0, 0);
            body.addView(ui.divider());
            body.addView(row, new LinearLayout.LayoutParams(-1, -2));
            Button remove = ui.button("Togli la regola", false, true);
            remove.setOnClickListener(view -> send("remove", "id", id));
            LinearLayout.LayoutParams removeParams = new LinearLayout.LayoutParams(-1, -2);
            removeParams.bottomMargin = ui.dp(8);
            more.body().addView(remove, removeParams);
            body.addView(more, new LinearLayout.LayoutParams(-1, -2));
        }

        void show(JSONObject item) {
            enabled = item.optBoolean("enabled");
            String title = item.optString("title"), text = item.optString("actionLabel") + (item.optLong("lastAt") > 0
                ? "\nScattata il " + Formats.date(item.optLong("lastAt")) + " alle " + Formats.clock(item.optLong("lastAt")) + ": " + item.optString("lastValue") : "");
            if (!title.contentEquals(name.getText())) name.setText(title);
            if (!text.contentEquals(detail.getText())) detail.setText(text);
            name.setTextColor(enabled ? NexusUi.TEXT : NexusUi.MUTED);
            words.setContentDescription(title + ". " + text.replace('\n', ' ') + ". Tocca per aprire.");
            toggle.setContentDescription(title);
            toggle.setState(enabled ? PowerToggleView.ON : PowerToggleView.OFF);
        }

        void leave() {
            LinearLayout from = list;
            shell.whenClosed(() -> from.removeView(shell));
            shell.setOpen(false);
        }
    }

    // #endregion
}
