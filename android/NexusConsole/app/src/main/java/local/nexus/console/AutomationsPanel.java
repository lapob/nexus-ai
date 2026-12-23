package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.PowerToggleView;

import android.graphics.Color;
import android.os.Handler;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/**
 * «Da sola» in Servizi: attività AI programmate, con l'ultimo risultato, e regole «se succede, allora» sul PC.
 * Le attività si scrivono in chat a parole; qui si parte da quelle pronte, si provano, si sospendono e si tolgono.
 */
final class AutomationsPanel {
    private static final long POLL_MS = 30_000L, RUNNING_MS = 3_000L;
    /** Pronte da aggiungere con un tocco: nome, richiesta, ora. */
    private static final Object[][] READY = {
        { "Notizie, 8:00", "Riassumi le notizie più importanti di oggi in Italia e nel mondo, in cinque punti", 8 },
        { "Meteo, 7:00", "Dimmi il meteo di oggi in Italia e se serve l'ombrello", 7 },
        { "Inglese, 18:00", "Insegnami cinque parole inglesi utili, con pronuncia e una frase d'esempio", 18 },
        { "Curiosità, 21:00", "Raccontami una curiosità scientifica che pochi conoscono", 21 }
    };

    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private final ResourcePanel.Foreground foreground;
    private final Set<String> open = new HashSet<>();
    private LinearLayout slot;
    private JSONObject last;
    private String signature = "", sensor = "", action = "notify";
    private int above;
    private boolean inFlight, sending;

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            main.removeCallbacks(this);
            if (slot == null || !foreground.active()) return;
            if (slot.isShown() || last == null) refresh();
            main.postDelayed(this, running() ? RUNNING_MS : POLL_MS);
        }
    };

    AutomationsPanel(NexusUi ui, ConsoleSession session, Handler main, ResourcePanel.Foreground foreground) {
        this.ui = ui;
        this.session = session;
        this.main = main;
        this.foreground = foreground;
    }

    void attach(LinearLayout target) { slot = target; signature = ""; render(); resume(); }

    void resume() { main.removeCallbacks(poll); main.post(poll); }

    void pause() { main.removeCallbacks(poll); }

    // #region Dati

    private boolean running() {
        JSONArray tasks = last == null ? null : last.optJSONArray("tasks");
        for (int index = 0; tasks != null && index < tasks.length(); index++) if ("running".equals(tasks.optJSONObject(index).optString("status"))) return true;
        return false;
    }

    private void refresh() {
        if (inFlight || !session.signedIn()) return;
        inFlight = true;
        session.request("GET", "/api/automations", null, true, this::received, true, () -> inFlight = false);
    }

    private void received(JSONObject result) {
        inFlight = false;
        sending = false;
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
        session.request("POST", "/api/automations", body, true, result -> { received(result); main.removeCallbacks(poll); main.postDelayed(poll, 1_200L); },
            false, () -> { sending = false; signature = ""; render(); });
    }

    // #endregion

    // #region Attività

    private void render() {
        if (slot == null) return;
        String next = last == null ? "" : last.toString();
        if (next.equals(signature)) return;
        signature = next;
        slot.removeAllViews();
        if (last == null) return;
        slot.addView(tasksCard(), ui.wrapBlock());
        slot.addView(rulesCard(), ui.wrapBlock());
    }

    private LinearLayout card(String tag, String name, String note) {
        LinearLayout card = ui.card();
        card.setTag(tag);
        TextView title = ui.bold(ui.text(name, 16, NexusUi.TEXT));
        title.setPadding(0, 0, 0, ui.dp(4));
        card.addView(title);
        card.addView(note(note));
        return card;
    }

    private TextView note(String text) {
        TextView view = ui.text(text, 12, NexusUi.MUTED);
        view.setLineSpacing(ui.dp(2), 1f);
        view.setPadding(0, 0, 0, ui.dp(8));
        return view;
    }

    private LinearLayout tasksCard() {
        JSONArray tasks = last.optJSONArray("tasks");
        int count = tasks == null ? 0 : tasks.length();
        LinearLayout card = card("automations:tasks", "Attività programmate", count == 0
            ? "Scrivi in chat, ad esempio «Ogni giorno alle 8 riassumi le notizie», oppure parti da una pronta."
            : "Partono solo a motore AI acceso; se è spento, appena lo accendi in giornata.");
        for (int index = 0; index < count; index++) task(card, tasks.optJSONObject(index));
        Button[] ready = new Button[READY.length];
        for (int index = 0; index < READY.length; index++) {
            Object[] idea = READY[index];
            ready[index] = ui.button((String) idea[0], false, false);
            ready[index].setTag("automation:ready-" + index);
            ready[index].setContentDescription("Aggiungi ogni giorno: " + idea[0]);
            ready[index].setOnClickListener(view -> send("task", "prompt", idea[1], "hour", idea[2], "minute", 0, "days", new JSONArray(java.util.Arrays.asList(0, 1, 2, 3, 4, 5, 6)), "web", (int) idea[2] < 12));
        }
        LinearLayout ideas = ui.buttons(ready);
        ideas.setPadding(0, ui.dp(10), 0, 0);
        if (count == 0) { card.addView(ideas, new LinearLayout.LayoutParams(-1, -2)); return card; }
        fold(card, "Aggiungi", "nuova").addView(ideas, new LinearLayout.LayoutParams(-1, -2));
        return card;
    }

    private void task(LinearLayout card, JSONObject task) {
        if (task == null) return;
        String id = task.optString("id"), status = task.optString("status"), answer = task.optString("answer");
        boolean enabled = task.optBoolean("enabled"), moving = "running".equals(status);
        card.addView(ui.divider());
        String state = moving ? "In corso…" : "waiting".equals(status) ? "In attesa del motore AI" : "failed".equals(status) ? "L'ultima volta non è riuscita"
            : "missed".equals(status) ? "Saltata: il motore AI era spento" : task.optLong("lastAt") > 0 ? "Ultima volta: " + Formats.date(task.optLong("lastAt")) + " alle " + Formats.clock(task.optLong("lastAt")) : "";
        FoldView more = new FoldView(ui, open.contains(id));
        card.addView(row(task.optString("prompt"), capital(task.optString("when")) + (state.isEmpty() ? "" : "\n" + state),
            enabled, moving, on -> send("enable", "id", id, "on", on), () -> toggle(more, id)), rowParams());
        LinearLayout body = more.body();
        if (!answer.isEmpty()) {
            TextView result = ui.text(plain(answer), 13, NexusUi.TEXT);
            result.setLineSpacing(ui.dp(3), 1f);
            result.setPadding(0, ui.dp(2), 0, ui.dp(10));
            result.setTextIsSelectable(true);
            body.addView(result);
        }
        Button now = ui.button(moving ? "In corso…" : "Esegui ora", true, false);
        now.setEnabled(!moving && last.optBoolean("aiOn"));
        now.setContentDescription(last.optBoolean("aiOn") ? "Esegui ora questa attività" : "Esegui ora: serve il motore AI acceso");
        now.setOnClickListener(view -> send("run", "id", id));
        Button remove = ui.button("Togli", false, true);
        remove.setOnClickListener(view -> send("remove", "id", id));
        LinearLayout actions = ui.buttons(now, remove);
        actions.setPadding(0, 0, 0, ui.dp(10));
        body.addView(actions, new LinearLayout.LayoutParams(-1, -2));
        card.addView(more, new LinearLayout.LayoutParams(-1, -2));
    }

    // #endregion

    // #region Regole

    private LinearLayout rulesCard() {
        JSONArray rules = last.optJSONArray("rules");
        int count = rules == null ? 0 : rules.length();
        LinearLayout card = card("automations:rules", "Se succede, allora",
            "Quando il PC resta oltre una soglia per 45 secondi ti avviso, e se vuoi spengo l'AI. Mai il PC, mai un'app.");
        for (int index = 0; index < count; index++) {
            JSONObject rule = rules.optJSONObject(index);
            if (rule == null) continue;
            String id = rule.optString("id");
            card.addView(ui.divider());
            FoldView more = new FoldView(ui, open.contains(id));
            card.addView(row(rule.optString("title"), rule.optString("actionLabel") + (rule.optLong("lastAt") > 0
                ? "\nScattata il " + Formats.date(rule.optLong("lastAt")) + " alle " + Formats.clock(rule.optLong("lastAt")) + ": " + rule.optString("lastValue") : ""),
                rule.optBoolean("enabled"), false, on -> send("enable", "id", id, "on", on), () -> toggle(more, id)), rowParams());
            Button remove = ui.button("Togli la regola", false, true);
            remove.setOnClickListener(view -> send("remove", "id", id));
            LinearLayout actions = ui.buttons(remove);
            actions.setPadding(0, 0, 0, ui.dp(10));
            more.body().addView(actions, new LinearLayout.LayoutParams(-1, -2));
            card.addView(more, new LinearLayout.LayoutParams(-1, -2));
        }
        LinearLayout builder = fold(card, "Nuova regola", "regola");
        buildRule(builder);
        return card;
    }

    /** Tre scelte e un pulsante: cosa, oltre quanto, che fare. */
    private void buildRule(LinearLayout builder) {
        builder.removeAllViews();
        JSONArray sensors = last.optJSONArray("sensors"), actions = last.optJSONArray("actions");
        if (sensors == null || actions == null || sensors.length() == 0) return;
        if (sensor.isEmpty()) { sensor = sensors.optJSONObject(0).optString("id"); above = 85; }
        JSONArray choices = null;
        String unit = "";
        Button[] what = new Button[sensors.length()];
        for (int index = 0; index < what.length; index++) {
            JSONObject item = sensors.optJSONObject(index);
            String id = item.optString("id");
            if (id.equals(sensor)) { choices = item.optJSONArray("choices"); unit = item.optString("unit"); }
            what[index] = choice(item.optString("label").replace("Temperatura ", "").replace(" occupata", ""), id.equals(sensor), () -> { sensor = id; buildRule(builder); });
            what[index].setContentDescription(item.optString("label"));
        }
        builder.addView(label("Se supera la soglia"));
        builder.addView(ui.buttons(what), new LinearLayout.LayoutParams(-1, -2));
        boolean known = false;
        for (int index = 0; choices != null && index < choices.length(); index++) known |= choices.optInt(index) == above;
        if (!known && choices != null) above = choices.optInt(choices.length() / 2);
        Button[] levels = new Button[choices == null ? 0 : choices.length()];
        for (int index = 0; index < levels.length; index++) {
            int value = choices.optInt(index);
            levels[index] = choice(value + unit.trim().replace("°C", "°"), value == above, () -> { above = value; buildRule(builder); });
            levels[index].setContentDescription("Oltre " + value + unit);
        }
        LinearLayout levelRow = ui.buttons(levels);
        levelRow.setPadding(0, ui.dp(8), 0, 0);
        builder.addView(levelRow, new LinearLayout.LayoutParams(-1, -2));
        builder.addView(label("Allora"));
        Button[] then = new Button[actions.length()];
        for (int index = 0; index < then.length; index++) {
            JSONObject item = actions.optJSONObject(index);
            String id = item.optString("id");
            then[index] = choice("ai-stop".equals(id) ? "Spegni anche l'AI" : item.optString("label"), id.equals(action), () -> { action = id; buildRule(builder); });
            then[index].setContentDescription(item.optString("label"));
        }
        builder.addView(ui.buttons(then), new LinearLayout.LayoutParams(-1, -2));
        Button create = ui.button("Crea la regola", true, false);
        create.setTag("automation:create-rule");
        create.setOnClickListener(view -> { open.remove("regola"); send("rule", "sensor", sensor, "above", above, "action", action); });
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(0, ui.dp(12), 0, ui.dp(8));
        builder.addView(create, params);
    }

    private TextView label(String text) {
        TextView view = ui.text(text, 12, NexusUi.MUTED);
        view.setPadding(0, ui.dp(12), 0, ui.dp(7));
        return view;
    }

    private Button choice(String text, boolean chosen, Runnable choose) {
        Button button = ui.button(text, chosen, false);
        if (chosen) button.setBackground(ui.pressable(ui.rounded(Color.rgb(11, 58, 60), 19, Color.argb(150, 101, 221, 218)), Color.rgb(16, 66, 68), 19, false));
        button.setSelected(chosen);
        button.setOnClickListener(view -> choose.run());
        return button;
    }

    // #endregion

    // #region Elementi comuni

    private void toggle(FoldView fold, String id) {
        fold.setOpen(!fold.isOpen(), true);
        if (fold.isOpen()) open.add(id); else open.remove(id);
    }

    private LinearLayout fold(LinearLayout card, String label, String key) {
        FoldView fold = new FoldView(ui, open.contains(key));
        Button toggle = ui.fold(label, fold);
        toggle.setTag("automation:" + key);
        toggle.setOnClickListener(view -> toggle(fold, key));
        card.addView(toggle, ui.foldRow());
        card.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        return fold.body();
    }

    private LinearLayout.LayoutParams rowParams() { return new LinearLayout.LayoutParams(-1, -2); }

    /** Testo che apre i dettagli, interruttore che sospende: due bersagli distinti sulla stessa riga. */
    private View row(String title, String detail, boolean on, boolean moving, java.util.function.Consumer<Boolean> change, Runnable expand) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(4), 0, ui.dp(4));
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        words.setPadding(ui.dp(8), ui.dp(6), ui.dp(8), ui.dp(6));
        words.setMinimumHeight(ui.dp(48));
        words.setGravity(Gravity.CENTER_VERTICAL);
        words.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 14, Color.TRANSPARENT), Color.rgb(9, 30, 32), 14, false));
        words.setClickable(true);
        words.setFocusable(true);
        words.setContentDescription(title + ". " + detail.replace('\n', ' ') + ". Tocca per aprire.");
        words.setOnClickListener(view -> expand.run());
        TextView name = ui.bold(ui.text(title, 14, on ? NexusUi.TEXT : NexusUi.MUTED));
        name.setMaxLines(2);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        words.addView(name);
        TextView info = note(detail);
        info.setPadding(0, ui.dp(2), 0, 0);
        words.addView(info);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1);
        params.leftMargin = -ui.dp(8);
        params.rightMargin = ui.dp(8);
        row.addView(words, params);
        PowerToggleView toggle = new PowerToggleView(ui.context(), ui.motion());
        toggle.setContentDescription(title);
        toggle.setState(moving ? PowerToggleView.MOVING : on ? PowerToggleView.ON : PowerToggleView.OFF);
        toggle.setEnabled(!moving);
        toggle.setOnClickListener(view -> { toggle.setState(PowerToggleView.MOVING); change.accept(!on); });
        row.addView(toggle, new LinearLayout.LayoutParams(-2, -2));
        return row;
    }

    private static String capital(String text) { return text.isEmpty() ? text : Character.toUpperCase(text.charAt(0)) + text.substring(1); }

    /** Il risultato si legge come testo: via i segni di impaginazione della chat. */
    private static String plain(String markdown) {
        return markdown.replaceAll("(?m)^>\\s*\\[![A-Z]+]\\s*\\n?", "").replaceAll("(?m)^>\\s?", "").replaceAll("(?m)^#{1,6}\\s*", "").replaceAll("\\*\\*([^*]+)\\*\\*", "$1").replaceAll("(?m)^\\s*[-*]\\s+", "• ")
            .replaceAll("\\[([^\\]]+)]\\([^)]*\\)", "$1").replaceAll("\\n{3,}", "\n\n").trim();
    }

    // #endregion
}