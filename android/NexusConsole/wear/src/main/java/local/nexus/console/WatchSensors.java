package local.nexus.console;

import static local.nexus.console.Formats.big;
import static local.nexus.console.Formats.number;

import local.nexus.console.ui.LevelRingView;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * La pagina Sistema: i sensori del PC in orbita attorno al valore di quello che si guarda. Un tocco o la corona
 * passano al successivo. Un sensore che il PC non ha non lascia un posto vuoto: gli altri si ridistribuiscono.
 */
final class WatchSensors {
    private static final float ORBIT = .335f, NODE = .165f, NEAR = 1.18f, WORDS = .44f;
    private static final int VALUE_SP = 30;

    private static final class Sensor {
        final String name, glyph, value, note;
        final int level, alarm;

        /** {@code level} negativo: nessun anello. Da {@code alarm} in su il colore avvisa. */
        Sensor(String name, String glyph, String value, String note, int level, int alarm) {
            this.name = name;
            this.glyph = glyph;
            this.value = value;
            this.note = note == null ? "" : note;
            this.level = level;
            this.alarm = alarm;
        }

        boolean hot() { return level >= alarm; }
    }

    private final NexusUi ui;
    private final int size;
    private final FrameLayout page;
    private final Runnable settings;
    private final TextView name, value, note;
    private final List<LevelRingView> nodes = new ArrayList<>();
    private List<Sensor> sensors = new ArrayList<>();
    private String shape = "", chosen = "";

    WatchSensors(NexusUi ui, int size, FrameLayout page, Runnable settings) {
        this.ui = ui;
        this.size = size;
        this.page = page;
        this.settings = settings;
        name = line(12, NexusUi.MUTED);
        value = ui.bold(line(VALUE_SP, NexusUi.TEXT));
        note = line(12, NexusUi.MUTED);
        WatchPages.place(page, name, size, .5f, .4f, WORDS);
        WatchPages.place(page, value, size, .5f, .5f, WORDS);
        WatchPages.place(page, note, size, .5f, .603f, WORDS);
        for (TextView view : new TextView[] { name, note }) view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        value.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    }

    private TextView line(int sp, int color) {
        TextView view = ui.text("", sp, color);
        view.setGravity(Gravity.CENTER);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    // #region Letture

    void update(JSONObject s) {
        List<Sensor> next = new ArrayList<>();
        int cpu = number(s, "activity", "cpuTemperatureC"), gpu = number(s, "activity", "gpuTemperatureC"), fan = number(s, "activity", "gpuFanRpm");
        if (cpu > 0) next.add(new Sensor("Processore", "system", cpu + "°", join(Formats.gigahertz(number(s, "activity", "cpuMhz")), watts(s, "cpuPowerW")), cpu, 90));
        if (gpu > 0) next.add(new Sensor("Grafica", "gpu", gpu + "°", join(fan > 0 ? fan + " giri" : null, watts(s, "gpuPowerW")), gpu, 90));
        disks(next, s);
        next.add(new Sensor("Rete", "network", Formats.formatRate(big(s, "activity", "networkBytesPerSecond")), "", -1, 0));
        JSONObject energy = s.optJSONObject("energy");
        if (energy != null && energy.optInt("watts") > 0) next.add(new Sensor("Corrente", "energy", energy.optInt("watts") + " W",
            energy.optInt("todayWh") > 0 ? String.format(Locale.ITALIAN, "oggi %.1f kWh", energy.optInt("todayWh") / 1000d) : "", -1, 0));
        next.add(new Sensor("Acceso da", "timer", Formats.formatUptime(s.optLong("uptimeSeconds")), "", -1, 0));
        sensors = next;
        StringBuilder now = new StringBuilder();
        for (Sensor sensor : next) now.append(sensor.glyph).append(' ');
        if (!shape.contentEquals(now)) { shape = now.toString(); rebuild(); }
        for (int index = 0; index < sensors.size(); index++) {
            Sensor sensor = sensors.get(index);
            nodes.get(index).setLevel(sensor.level, sensor.hot() ? NexusUi.DANGER : NexusUi.ACCENT);
            nodes.get(index).setContentDescription(sensor.name + ", " + sensor.value + (sensor.note.isEmpty() ? "" : ", " + sensor.note));
        }
        write(false);
    }

    /** Il disco più pieno: gli altri stanno meglio di così. */
    private static void disks(List<Sensor> list, JSONObject s) {
        JSONArray volumes = s.optJSONArray("storage");
        JSONObject fullest = null;
        int most = -1;
        for (int index = 0; volumes != null && index < volumes.length(); index++) {
            JSONObject volume = volumes.optJSONObject(index);
            long total = volume == null ? 0L : volume.optLong("totalBytes");
            if (total <= 0) continue;
            int used = (int) Math.round(100d * (total - volume.optLong("freeBytes")) / total);
            if (used > most) { most = used; fullest = volume; }
        }
        if (fullest != null) list.add(new Sensor("Disco " + fullest.optString("name"), "disk", most + "%", Formats.formatBytes(fullest.optLong("freeBytes")) + " liberi", most, 95));
    }

    private static String watts(JSONObject s, String field) { int value = number(s, "activity", field); return value > 0 ? value + " W" : null; }
    private static String join(String first, String second) { return first == null ? second : second == null ? first : first + "  " + second; }

    // #endregion

    // #region Orbita

    private void rebuild() {
        for (View node : nodes) page.removeView(node);
        nodes.clear();
        int side = Math.round(size * NODE), count = sensors.size() + 1;
        for (int index = 0; index < count; index++) {
            boolean last = index == count - 1;
            LevelRingView node = new LevelRingView(ui, last ? "tune" : sensors.get(index).glyph);
            node.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
            if (last) node.setContentDescription("Impostazioni di Control");
            int at = index;
            node.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); if (last) settings.run(); else choose(at); });
            double angle = Math.toRadians(-90d + 360d * index / count);
            WatchPages.place(page, node, size, .5f + ORBIT * (float) Math.cos(angle), .5f + ORBIT * (float) Math.sin(angle), NODE);
            node.getLayoutParams().height = side;
            nodes.add(node);
        }
    }

    private int at() {
        for (int index = 0; index < sensors.size(); index++) if (sensors.get(index).glyph.equals(chosen)) return index;
        return 0;
    }

    private void choose(int index) { chosen = sensors.get(index).glyph; write(true); }

    /** Il sensore accanto; falso al capo dell'orbita, dove la corona torna a cambiare pagina. */
    boolean step(int direction) {
        int next = at() + direction;
        if (sensors.isEmpty() || next < 0 || next >= sensors.size()) return false;
        WatchTouch.feel(WatchTouch.STEP);
        choose(next);
        return true;
    }

    private void write(boolean moved) {
        int now = at();
        Sensor sensor = sensors.get(now);
        for (int index = 0; index < nodes.size(); index++) {
            LevelRingView node = nodes.get(index);
            node.setLit(index == now);
            float scale = index == now ? NEAR : 1f;
            if (node.getScaleX() == scale) continue;
            if (!moved || !ui.motion().enabled()) { node.animate().cancel(); node.setScaleX(scale); node.setScaleY(scale); }
            else node.animate().scaleX(scale).scaleY(scale).setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP)).setInterpolator(ui.motion().spring()).start();
        }
        // Un valore lungo si stringe quanto basta: tra i sensori non si taglia.
        float full = android.util.TypedValue.applyDimension(android.util.TypedValue.COMPLEX_UNIT_SP, VALUE_SP, value.getResources().getDisplayMetrics());
        value.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, full);
        float wide = value.getPaint().measureText(sensor.value), room = size * WORDS - 2f;
        if (wide > room) value.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, (float) Math.floor(full * room / wide));
        value.setTextColor(sensor.hot() ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
        say(name, sensor.name, moved);
        say(value, sensor.value, moved);
        say(note, sensor.note, moved);
        value.setContentDescription(sensor.name + ", " + sensor.value);
    }

    private void say(TextView view, String text, boolean moved) {
        if (text.contentEquals(view.getText())) return;
        if (moved) ui.motion().say(view, text); else view.setText(text);
    }

    // #endregion
}
