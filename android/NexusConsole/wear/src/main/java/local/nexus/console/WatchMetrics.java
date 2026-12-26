package local.nexus.console;

import static local.nexus.console.Formats.big;
import static local.nexus.console.Formats.number;

import local.nexus.console.ui.LevelRingView;
import local.nexus.console.ui.MetricHistory;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.SparklineView;
import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.AbsListView;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.Locale;

/** Un valore del PC a tutto schermo, con il suo ultimo minuto. Dito e corona passano al valore accanto. */
@SuppressLint("ViewConstructor")
final class WatchMetrics extends FrameLayout implements WatchSheet {
    private static final String[] NAMES = { "CPU", "GPU", "RAM", "VRAM" };
    private static final String[] SERIES = { "watch-cpu", "watch-gpu", "watch-ram", "watch-vram" };

    interface Chosen { void on(int metric); }

    private final NexusUi ui;
    private final Chosen chosen;
    private final TextView name, value, note, peak, ago;
    private final SparklineView chart;
    private JSONObject last;
    private int metric;

    WatchMetrics(NexusUi ui, int size, Chosen chosen) {
        super(ui.context());
        this.ui = ui;
        this.chosen = chosen;
        name = line(13, NexusUi.MUTED);
        value = ui.bold(line(46, NexusUi.TEXT));
        note = line(13, NexusUi.TEXT);
        peak = line(12, NexusUi.MUTED);
        chart = new SparklineView(ui.context());
        // Il massimo del minuto tocca l'alto, ed è scritto sotto: anche un carico basso si legge.
        chart.setAutoScale(true);
        WatchPages.place(this, name, size, .5f, .165f, .4f);
        WatchPages.place(this, value, size, .5f, .305f, .7f);
        WatchPages.place(this, note, size, .5f, .45f, .74f);
        FrameLayout frame = new FrameLayout(ui.context());
        frame.addView(chart, new LayoutParams(-1, Math.round(size * .2f)));
        WatchPages.place(this, frame, size, .5f, .625f, .7f);
        WatchPages.place(this, peak, size, .5f, .775f, .5f);
        // Nel varco dell'anello, con il colore della sua tacca.
        ago = line(13, LevelRingView.YESTERDAY);
        WatchPages.place(this, ago, size, .5f, .88f, .34f);
    }

    private TextView line(int sp, int color) {
        TextView view = ui.text("", sp, color);
        view.setGravity(Gravity.CENTER);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    static int[] percents(JSONObject s) {
        return new int[] { number(s, "cpu", "percent"), number(s, "activity", "gpuPercent"), number(s, "memory", "percent"), Formats.vramPercent(s) };
    }

    /** Ieri a quest'ora, nello stesso ordine; -1 se il PC era spento o quel valore non fu misurato. */
    static int[] yesterday(JSONObject s) {
        JSONObject day = s.optJSONObject("yesterday");
        return day == null ? new int[] { -1, -1, -1, -1 } : new int[] { day.optInt("cpu", -1), day.optInt("gpu", -1), day.optInt("ram", -1), day.optInt("vram", -1) };
    }

    private static boolean sensor(int metric) { return metric == WatchDial.GPU || metric == WatchDial.VRAM; }

    /** Ogni lettura entra nella storia, anche a foglio chiuso: aprendolo il grafico c'è già. */
    void update(JSONObject s) {
        last = s;
        int[] now = percents(s);
        for (int index = 0; index < NAMES.length; index++)
            if (!(sensor(index) && Formats.waiting(s)) && MetricHistory.record(SERIES[index], now[index]) && index == metric && isShown()) chart.add(now[index]);
        if (isShown()) write();
    }

    void open(int index) {
        metric = index;
        chart.seed(MetricHistory.values(SERIES[metric]));
        write();
        chosen.on(metric);
    }

    @Override public View view() { return this; }
    @Override public AbsListView list() { return null; }

    @Override public void step(int direction) {
        WatchTouch.feel(WatchTouch.STEP);
        open((metric + direction + NAMES.length) % NAMES.length);
        if (!ui.motion().enabled()) return;
        for (int index = 0; index < getChildCount(); index++) {
            View child = getChildAt(index);
            child.animate().cancel();
            child.setAlpha(0f);
            child.animate().alpha(1f).setStartDelay(index * 28L).setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP)).start();
        }
    }

    private void write() {
        if (last == null) return;
        int percent = percents(last)[metric];
        set(name, NAMES[metric]);
        if (sensor(metric) && Formats.waiting(last)) set(value, "…"); else ui.motion().countTo(value, percent, "%");
        value.setTextColor(percent >= 90 && metric != WatchDial.VRAM ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
        set(note, note());
        set(peak, "max " + Math.max(percent, Math.round(MetricHistory.peak(SERIES[metric]))) + "%");
        int before = yesterday(last)[metric];
        set(ago, before < 0 ? "" : "ieri " + before + "%");
        setContentDescription(NAMES[metric] + " " + percent + "%, " + note.getText() + (before < 0 ? "" : ", ieri a quest'ora " + before + "%"));
    }

    private String note() {
        switch (metric) {
            case WatchDial.CPU: return join(Formats.gigahertz(number(last, "activity", "cpuMhz")), degrees("cpuTemperatureC"));
            case WatchDial.GPU: return degrees("gpuTemperatureC");
            case WatchDial.RAM: return amount(big(last, "memory", "usedBytes"), big(last, "memory", "totalBytes"));
            default:
                JSONObject gpu = Formats.mainGpu(last);
                return amount(big(last, "activity", "gpuMemoryUsedBytes"), gpu == null ? 0L : gpu.optLong("memoryBytes"));
        }
    }

    private String degrees(String field) { int heat = number(last, "activity", field); return heat > 0 ? heat + " °C" : ""; }
    private static String join(String first, String second) { return first == null ? second : second.isEmpty() ? first : first + "  " + second; }
    private static String amount(long used, long total) { return used <= 0 || total <= 0 ? "" : String.format(Locale.ITALIAN, "%.1f di %.0f GB", used / 1073741824d, total / 1073741824d); }
    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }
}
