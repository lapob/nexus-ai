package local.nexus.console;

import local.nexus.console.ui.ChoiceRow;
import local.nexus.console.ui.LoadBarsView;
import local.nexus.console.ui.NexusUi;

import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Chi sta usando il PC: i cinque programmi più pesanti per processore, memoria, scheda grafica o disco. Le cinque
 * righe sono sempre le stesse viste e tengono il posto anche vuote: la classifica cambia senza spostare la pagina.
 */
final class ProgramsPanel {
    private static final int ROWS = 5;
    private static final String[] KINDS = { "cpu", "memory", "gpu", "disk" };
    private static final String[] NAMES = { "CPU", "RAM", "GPU", "Disco" };
    private static final String[] SPOKEN = { "Programmi che usano di più il processore", "Programmi che occupano più memoria",
        "Programmi che usano di più la scheda grafica", "Programmi che leggono e scrivono di più" };
    private static final String[] EMPTY = { "Il processore è a riposo", "Lettura della memoria…", "Nessun programma usa la scheda grafica", "Nessun programma legge o scrive" };

    // Scelta tenuta quando la dashboard si ricostruisce (rotazione, nuovo collegamento).
    private static int kind;

    private final NexusUi ui;
    private final View[] rows = new View[ROWS];
    private final TextView[] names = new TextView[ROWS], values = new TextView[ROWS];
    private final LoadBarsView[] bars = new LoadBarsView[ROWS];
    private JSONObject last;

    ProgramsPanel(NexusUi ui) { this.ui = ui; }

    void build(LinearLayout card) {
        card.setTag("programs");
        ChoiceRow choice = new ChoiceRow(ui, KINDS.length, index -> { kind = index; draw(); });
        for (int index = 0; index < KINDS.length; index++) choice.name(index, NAMES[index], SPOKEN[index]);
        choice.select(kind);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = ui.dp(6);
        card.addView(choice.view(), params);
        for (int index = 0; index < ROWS; index++) card.addView(rows[index] = row(index), new LinearLayout.LayoutParams(-1, -2));
    }

    private View row(int index) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.VERTICAL);
        row.setPadding(0, ui.dp(6), 0, ui.dp(5));
        if (android.os.Build.VERSION.SDK_INT >= 28) row.setScreenReaderFocusable(true);
        LinearLayout line = new LinearLayout(ui.context());
        line.setGravity(Gravity.CENTER_VERTICAL);
        TextView name = names[index] = ui.text("", 13, NexusUi.TEXT);
        name.setMaxLines(1);
        name.setEllipsize(TextUtils.TruncateAt.END);
        name.setTag("program:" + index);
        TextView value = values[index] = ui.text("", 13, NexusUi.MUTED);
        value.setMaxLines(1);
        line.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        line.addView(value, ui.spaced(-2, -2, 0, 12));
        row.addView(line, new LinearLayout.LayoutParams(-1, -2));
        LoadBarsView bar = bars[index] = new LoadBarsView(ui.context(), ui.motion(), false).calm();
        LinearLayout.LayoutParams track = new LinearLayout.LayoutParams(-1, ui.dp(3));
        track.topMargin = ui.dp(5);
        row.addView(bar, track);
        return row;
    }

    /** Il programma che impegna di più il processore; vuoto a PC tranquillo. */
    static String heaviest(JSONObject snapshot) {
        JSONObject activity = snapshot.optJSONObject("activity"), programs = activity == null ? null : activity.optJSONObject("programs");
        JSONArray list = programs == null ? null : programs.optJSONArray("cpu");
        JSONObject first = list == null ? null : list.optJSONObject(0);
        return first == null ? "" : first.optString("name");
    }
    void update(JSONObject snapshot) { last = snapshot; draw(); }

    private void draw() {
        if (last == null || rows[0] == null) return;
        JSONObject activity = last.optJSONObject("activity");
        JSONObject programs = activity == null ? null : activity.optJSONObject("programs");
        JSONArray list = programs == null ? null : programs.optJSONArray(KINDS[kind]);
        int count = list == null ? 0 : Math.min(ROWS, list.length());
        double full = kind == 1 ? Formats.big(last, "memory", "totalBytes") : kind == 3 && count > 0 ? list.optJSONObject(0).optDouble("value") : 100;
        for (int index = 0; index < ROWS; index++) {
            JSONObject program = index < count ? list.optJSONObject(index) : null;
            boolean note = program == null && index == 0;
            show(rows[index], program != null || note);
            show(bars[index], program != null);
            set(names[index], program != null ? program.optString("name") : note ? list == null ? "Lettura in corso…" : EMPTY[kind] : "");
            names[index].setTextColor(note ? NexusUi.MUTED : NexusUi.TEXT);
            double value = program == null ? 0 : program.optDouble("value");
            set(values[index], program == null ? "" : label(value));
            bars[index].setValues(full <= 0 ? 0 : (int) Math.round(Math.min(100, value * 100 / full)));
        }
    }

    private static String label(double value) {
        if (kind == 1) return Formats.formatBytes((long) value);
        if (kind == 3) return Formats.formatRate((long) value);
        return String.format(Locale.ITALIAN, value < 10 ? "%.1f%%" : "%.0f%%", value);
    }

    /** Invisibile, non assente: la scheda resta alta uguale. */
    private static void show(View view, boolean visible) {
        int next = visible ? View.VISIBLE : View.INVISIBLE;
        if (view.getVisibility() != next) view.setVisibility(next);
    }

    /** Lo spazio fisso al posto del vuoto: una riga senza lettere sarebbe un punto più bassa e sposterebbe la pagina. */
    private static void set(TextView view, String value) {
        String text = value.isEmpty() ? "\u00a0" : value;
        if (!text.contentEquals(view.getText())) view.setText(text);
    }
}
