package local.nexus.console;

import static local.nexus.console.Formats.formatBytes;
import static local.nexus.console.Formats.formatRate;
import static local.nexus.console.Formats.big;
import static local.nexus.console.Formats.number;

import local.nexus.console.ui.MetricHistory;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.SparklineView;
import local.nexus.console.ui.Surge;

import android.content.res.Configuration;
import android.graphics.Color;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Quadro strumenti: un riquadro per componente con valore vivo, picco e curva dell'ultimo minuto, dati tecnici sotto.
 * Un tocco apre la scheda completa in Sistema. Un sensore che manca non lascia uno zero finto: la voce non c'è.
 */
final class InstrumentBoard {
    private interface Reading { int of(JSONObject snapshot); }
    private interface Note { String of(JSONObject snapshot); }

    private final class Tile {
        String key;
        /** true: valore in KB/s con scala automatica; false: percentuale. */
        boolean rate;
        /** Letto dai sensori del PC, che si svegliano solo quando qualcuno guarda. */
        boolean sensor;
        Reading reading;
        Note note;
        TextView value, peak, detail;
        SparklineView chart;
    }

    private final DashboardScreen dashboard;
    private final NexusUi ui;
    private final List<Tile> tiles = new ArrayList<>();
    private final Surge surge = new Surge(8);
    private TextView engineState, engineDetail, energyNow, energyDetail;
    private View energy;
    private Runnable resized = () -> { };

    InstrumentBoard(DashboardScreen dashboard, NexusUi ui) {
        this.dashboard = dashboard;
        this.ui = ui;
    }

    /** {@code resized}: un riquadro è comparso, sparito o ha cambiato righe. */
    LinearLayout build(JSONObject snapshot, Runnable resized) {
        this.resized = resized;
        tiles.clear();
        LinearLayout board = new LinearLayout(ui.context());
        board.setOrientation(LinearLayout.VERTICAL);
        board.setTag("instrument-board");
        List<View> views = new ArrayList<>();
        views.add(tile("CPU", "system", "Processore", s -> number(s, "cpu", "percent"),
            s -> parts(Formats.gigahertz(number(s, "activity", "cpuMhz")), degrees(s, "cpuTemperatureC"), watts(s, "cpuPowerW"))));
        views.add(tile("GPU", "gpu", "Scheda grafica", s -> number(s, "activity", "gpuPercent"),
            s -> parts(degrees(s, "gpuTemperatureC"), power(s), fan(s))));
        views.add(tile("RAM", "ram", "Memoria", s -> number(s, "memory", "percent"),
            s -> usage(big(s, "memory", "usedBytes"), big(s, "memory", "totalBytes"))));
        views.add(tile("VRAM", "ram", "Scheda grafica", Formats::vramPercent, s -> {
            JSONObject gpu = Formats.mainGpu(s);
            long heat = HardwarePanel.measure(s, "board", "memoryC");
            return gpu == null ? null : parts(usage(big(s, "activity", "gpuMemoryUsedBytes"), gpu.optLong("memoryBytes")), heat > 0 ? heat + " °C" : null);
        }));
        views.add(tile("Disco", "disk", "Archiviazione", s -> number(s, "activity", "diskPercent"),
            s -> Formats.formatRates("L", big(s, "activity", "diskReadBytesPerSecond"), "S", big(s, "activity", "diskWriteBytesPerSecond"))));
        views.add(tile("Rete", "network", "Rete", s -> kilobytes(big(s, "activity", "networkBytesPerSecond")),
            s -> Formats.formatRates("↓", big(s, "activity", "networkReceiveBytesPerSecond"), "↑", big(s, "activity", "networkSendBytesPerSecond"))));
        grid(board, views);
        grid(board, List.of(energy = energy(), engine()));
        update(snapshot);
        return board;
    }

    void update(JSONObject snapshot) {
        for (Tile tile : tiles) {
            tile.chart.setStill(ui.motion().resting());
            if (tile.sensor && Formats.waiting(snapshot)) {
                set(tile.value, "…");
                tile.value.setTextColor(NexusUi.MUTED);
                set(tile.detail, "");
                continue;
            }
            int value = tile.reading.of(snapshot);
            // Un punto al secondo: due flussi insieme o una ricostruzione non accorciano il minuto.
            if (MetricHistory.record(tile.key, value)) tile.chart.add(value);
            int peak = Math.round(MetricHistory.peak(tile.key));
            if (tile.rate) { set(tile.value, formatRate(value * 1024L)); tile.value.setTextColor(NexusUi.TEXT); }
            else {
                ui.motion().countTo(tile.value, value, "%");
                if (surge.rises(tiles.indexOf(tile), value, android.os.SystemClock.uptimeMillis())) Surge.beat(ui.motion(), tile.value);
                // La memoria video piena è normale con un modello caricato: colore d'allarme solo dove conta.
                tile.value.setTextColor(value >= 90 && !"VRAM".equals(tile.key) ? NexusUi.DANGER : NexusUi.TEXT);
            }
            showPeak(tile, tile.rate ? formatRate(peak * 1024L) : peak + "%");
            String note = tile.note.of(snapshot);
            set(tile.detail, note == null ? "" : note);
        }
        JSONObject power = snapshot.optJSONObject("energy");
        // Un server senza registro della corrente non lascia un riquadro vuoto.
        show(energy, power != null);
        if (power != null) {
            set(energyNow, power.optInt("watts") > 0 ? power.optInt("watts") + " W" : "…");
            set(energyDetail, energyNote(power));
            show(energyDetail, energyDetail.length() > 0);
        }
        int ai = AiPower.state(snapshot);
        // Una luce accanto al nome; le parole solo se il motore non risponde.
        set(engineState, ai == AiPower.DOWN ? "Non risponde" : "●");
        engineState.setTextColor(ai == AiPower.DOWN ? NexusUi.DANGER_TEXT : ai == AiPower.READY ? NexusUi.ACCENT : ai == AiPower.PAUSED || ai == AiPower.UNKNOWN ? Color.rgb(62, 84, 86) : CommandKeyView.WARM);
        engineState.setContentDescription(engineLabel(ai));
        set(engineDetail, engineNote(snapshot));
        show(engineDetail, engineDetail.length() > 0);
    }

    private void show(View view, boolean visible) {
        if ((view.getVisibility() == View.VISIBLE) == visible) return;
        view.setVisibility(visible ? View.VISIBLE : View.GONE);
        resized.run();
    }

    /** Il picco non spinge mai via il nome: se lo spazio è poco resta il solo valore, poi più niente. */
    private void showPeak(Tile tile, String peak) {
        LinearLayout head = (LinearLayout) tile.peak.getParent();
        TextView label = (TextView) head.getChildAt(1);
        float name = label.getPaint().measureText(tile.key) + label.getPaddingLeft() + label.getPaddingRight() + label.getLeft() + head.getPaddingRight() + ui.dp(10);
        String full = "max " + peak;
        float room = head.getWidth() == 0 ? Float.MAX_VALUE : head.getWidth() - name;
        set(tile.peak, tile.peak.getPaint().measureText(full) <= room ? full : tile.peak.getPaint().measureText(peak) <= room ? peak : "");
        tile.peak.setContentDescription("Picco " + peak);
    }

    // #region Riquadri

    /** Due colonne sul telefono dritto, tre di lato, una sola con caratteri molto grandi. */
    private int columns() {
        Configuration screen = ui.context().getResources().getConfiguration();
        if (screen.fontScale >= 1.5f || screen.screenWidthDp < 330) return 1;
        return screen.screenWidthDp >= 600 ? 3 : 2;
    }

    private void grid(LinearLayout board, List<View> views) {
        int columns = columns();
        for (int start = 0; start < views.size(); start += columns) {
            LinearLayout line = new LinearLayout(ui.context());
            line.setBaselineAligned(false);
            for (int index = start; index < Math.min(views.size(), start + columns); index++)
                line.addView(views.get(index), ui.spaced(0, -1, 1, index == start ? 0 : 8));
            board.addView(line, row());
        }
    }

    private LinearLayout.LayoutParams row() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = ui.dp(8);
        return params;
    }

    private LinearLayout surface(String group, String spoken) {
        LinearLayout card = ui.card();
        card.setPadding(ui.dp(14), ui.dp(12), ui.dp(14), ui.dp(10));
        card.setBackground(ui.pressable(card.getBackground(), NexusUi.lighten(NexusUi.SURFACE, 6), 22, false));
        card.setClickable(true);
        card.setFocusable(true);
        card.setOnClickListener(view -> dashboard.openAt(DashboardScreen.SYSTEM, group));
        if (android.os.Build.VERSION.SDK_INT >= 30) card.setStateDescription(spoken);
        return card;
    }

    private LinearLayout heading(String glyph, String label, TextView right) {
        LinearLayout head = new LinearLayout(ui.context());
        head.setGravity(Gravity.CENTER_VERTICAL);
        ImageView icon = new ImageView(ui.context());
        icon.setImageDrawable(new NexusGlyphDrawable(ui.motion(), glyph, Color.rgb(140, 184, 186), ui.dp(16)));
        icon.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        head.addView(icon, new LinearLayout.LayoutParams(ui.dp(16), ui.dp(16)));
        TextView name = ui.text(label, 13, NexusUi.MUTED);
        name.setPadding(ui.dp(7), 0, ui.dp(6), 0);
        name.setMaxLines(1);
        head.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(right);
        return head;
    }

    private View tile(String key, String glyph, String group, Reading reading, Note note) {
        Tile tile = new Tile();
        tile.key = key;
        tile.rate = "Rete".equals(key);
        tile.sensor = !"CPU".equals(key) && !"RAM".equals(key);
        tile.reading = reading;
        tile.note = note;
        LinearLayout card = surface(group, "Tocca per la scheda completa");
        card.setTag("tile:" + key);
        tile.peak = line(12, Color.rgb(113, 143, 144));
        card.addView(heading(glyph, key, tile.peak));
        tile.value = ui.bold(line(24, NexusUi.TEXT));
        tile.value.setPadding(0, ui.dp(2), 0, 0);
        card.addView(tile.value);
        tile.chart = new SparklineView(ui.context());
        tile.chart.setAutoScale(tile.rate);
        tile.chart.seed(MetricHistory.values(key));
        card.addView(tile.chart, new LinearLayout.LayoutParams(-1, ui.dp(34)));
        tile.detail = line(12, NexusUi.MUTED);
        tile.detail.setPadding(0, ui.dp(4), 0, 0);
        card.addView(tile.detail);
        tiles.add(tile);
        return card;
    }

    /** Il motore AI non ha una curva: stato, modello in memoria e tempo della prima parola. */
    private View engine() {
        LinearLayout card = surface("Motore AI", "Tocca per la salute del motore");
        card.setTag("tile:AI");
        // Spento non ha una salute da mostrare: si va dove si accende.
        card.setOnClickListener(view -> dashboard.openAt(DashboardScreen.SYSTEM, "Motore AI", "Nucleo"));
        engineState = ui.bold(line(15, NexusUi.TEXT));
        card.addView(heading("nexus", "AI", engineState));
        engineDetail = ui.text("", 12, NexusUi.MUTED);
        engineDetail.setPadding(0, ui.dp(5), 0, 0);
        card.addView(engineDetail);
        return card;
    }

    /** Corrente di tutta la postazione: watt di adesso, costo all'ora e di oggi. */
    private View energy() {
        LinearLayout card = surface("Corrente", "Tocca per vedere che cosa consuma");
        card.setTag("tile:Corrente");
        energyNow = ui.bold(line(15, NexusUi.TEXT));
        card.addView(heading("energy", "Corrente", energyNow));
        energyDetail = ui.text("", 12, NexusUi.MUTED);
        energyDetail.setPadding(0, ui.dp(5), 0, 0);
        card.addView(energyDetail);
        return card;
    }

    private TextView line(int size, int color) {
        TextView text = ui.text("", size, color);
        text.setMaxLines(1);
        text.setEllipsize(TextUtils.TruncateAt.END);
        return text;
    }

    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }

    // #endregion

    // #region Testi

    private static String engineLabel(int state) {
        switch (state) {
            case AiPower.READY: return "Pronto";
            case AiPower.STARTING: return "In accensione";
            case AiPower.PAUSED: return "Spento";
            case AiPower.DOWN: return "Non risponde";
            case AiPower.BUSY: return "Un momento…";
            default: return "Verifico…";
        }
    }

    private static String engineNote(JSONObject snapshot) {
        JSONObject runtime = SystemSection.runtime(snapshot);
        JSONArray models = runtime.optJSONArray("models");
        // Senza modelli in memoria non c'è altro da dire: lo stato accanto al nome basta.
        if (models == null || models.length() == 0) return "";
        String first = SystemSection.measured(snapshot, "firstTokenP95Ms", true);
        JSONObject service = snapshot.optJSONObject("nexusService");
        int requests = service == null ? 0 : Formats.requestCount(service.optJSONObject("requests"));
        String note = parts(SystemSection.runtimeModels(runtime),
            // Numero e unità restano insieme: la «s» da sola a capo non si legge.
            first == null ? null : "prima parola " + first.replace(' ', '\u00A0'), requests > 0 ? requests + (requests == 1 ? " richiesta" : " richieste") : null);
        return note == null ? "" : note;
    }

    private static String energyNote(JSONObject power) {
        double euro = power.optDouble("cents") / 100_000d;
        // Prezzo non ancora noto: bastano i watt.
        if (Double.isNaN(euro)) return "";
        String today = power.optBoolean("partial")
            ? String.format(Locale.ITALIAN, "oggi da %.2f a %.2f €", power.optDouble("lowWh") * euro, power.optDouble("highWh") * euro)
            : String.format(Locale.ITALIAN, "oggi %.2f €", power.optDouble("todayWh") * euro);
        String note = parts(power.optInt("watts") > 0 ? String.format(Locale.ITALIAN, "%.2f € l'ora", power.optInt("watts") * euro) : null, today);
        return note == null ? "" : note;
    }

    private static String parts(String... values) {
        StringBuilder text = new StringBuilder();
        for (String value : values) if (value != null && !value.isEmpty()) text.append(text.length() > 0 ? " · " : "").append(value);
        return text.length() == 0 ? null : text.toString();
    }

    private static String degrees(JSONObject s, String field) { int value = number(s, "activity", field); return value > 0 ? value + " °C" : null; }
    private static String watts(JSONObject s, String field) { int value = number(s, "activity", field); return value > 0 ? value + " W" : null; }

    private static String fan(JSONObject s) {
        int turns = number(s, "activity", "gpuFanRpm");
        return turns > 0 ? turns + " rpm" : null;
    }

    private static String power(JSONObject s) {
        String watts = watts(s, "gpuPowerW");
        int share = number(s, "activity", "gpuPowerPercent");
        return watts != null ? watts : share > 0 ? "potenza " + share + "%" : null;
    }

    /** «17,6 di 31,2 GB»: l'unità una volta sola quando è la stessa. */
    private static String usage(long used, long total) {
        if (total <= 0 || used <= 0) return null;
        return String.format(Locale.ITALIAN, "%.1f di ", used / 1073741824d) + formatBytes(total);
    }

    private static int kilobytes(long bytesPerSecond) { return (int) Math.min(Integer.MAX_VALUE, Math.max(0, bytesPerSecond) / 1024L); }

    // #endregion
}