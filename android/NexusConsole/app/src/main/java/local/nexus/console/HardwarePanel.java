package local.nexus.console;

import static local.nexus.console.Formats.big;
import static local.nexus.console.Formats.gigahertz;
import static local.nexus.console.Formats.mainGpu;
import static local.nexus.console.Formats.number;

import static local.nexus.console.Formats.formatBytes;
import static local.nexus.console.Formats.formatRate;

import local.nexus.console.ui.TopicBoard;
import local.nexus.console.ui.LoadBarsView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Surge;

import android.view.Gravity;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Il PC pezzo per pezzo: processore, scheda grafica, memoria, archiviazione, rete, computer. In vista i valori
 * che cambiano, dietro «Dettagli» la scheda tecnica. Ogni dato arriva dalla telemetria; se manca, la riga non c'è.
 */
final class HardwarePanel {
    interface Feed { void with(TopicBoard.Topic topic, JSONObject snapshot); }
    /** Apre un riquadro e restituisce la scheda da riempire; `feed` ne tiene vivi valore e anello. */
    interface Group { LinearLayout open(String title, String label, String glyph, Feed feed); }

    private final NexusUi ui;
    private final LiveRows rows;
    private final ProgramsPanel programs;

    HardwarePanel(NexusUi ui, LiveRows rows) {
        this.ui = ui;
        this.rows = rows;
        programs = new ProgramsPanel(ui);
    }

    void build(Group group, JSONObject snapshot, java.util.List<Runnable> steps) {
        // Un server più vecchio non manda la classifica: la scheda non compare. I primi secondi dice che sta leggendo.
        if (block(snapshot, "cpu").has("kernelPercent")) steps.add(() -> {
            programs.build(group.open("Che cosa lavora adesso", "Al lavoro", "pulse", (topic, s) -> topic.say(ProgramsPanel.heaviest(s), "")));
            rows.onRefresh(programs::update);
        });
        steps.add(() -> processor(group.open("Processore", "Processore", "system", (topic, s) -> percent(topic, number(s, "cpu", "percent"), degrees(s, "cpuTemperatureC"), yesterday(s, "cpu")))));
        steps.add(() -> graphics(group.open("Scheda grafica", "Grafica", "gpu", (topic, s) -> percent(topic, number(s, "activity", "gpuPercent"), degrees(s, "gpuTemperatureC"), yesterday(s, "gpu")))));
        steps.add(() -> memory(group.open("Memoria", "Memoria", "ram", (topic, s) -> percent(topic, number(s, "memory", "percent"), formatBytes(big(s, "memory", "usedBytes")), yesterday(s, "ram")))));
        steps.add(() -> storage(group.open("Archiviazione", "Dischi", "disk", HardwarePanel::fullest), snapshot));
        steps.add(() -> network(group.open("Rete", "Rete", "network", (topic, s) -> topic.say(formatRate(big(s, "activity", "networkBytesPerSecond")), ""))));
        steps.add(() -> computer(group.open("Computer", "Computer", "supremo", (topic, s) -> topic.say(Formats.formatUptime(s.optLong("uptimeSeconds")), ""))));
    }
    private static void percent(TopicBoard.Topic topic, int percent, String detail, int yesterday) {
        topic.level(percent, 90);
        topic.yesterday(yesterday);
        topic.say(percent + "%", detail);
    }

    /** Ieri a quest'ora; -1 se il PC era spento o quel valore non fu misurato. */
    private static int yesterday(JSONObject s, String key) { JSONObject day = s.optJSONObject("yesterday"); return day == null ? -1 : day.optInt(key, -1); }

    private static String ago(JSONObject s, String key) { int percent = yesterday(s, key); return percent < 0 ? null : percent + "%"; }
    private static String degrees(JSONObject s, String field) { int value = number(s, "activity", field); return value > 0 ? value + " °C" : ""; }
    /** L'unità più piena: è quella che finisce per prima. */
    private static void fullest(TopicBoard.Topic topic, JSONObject snapshot) {
        JSONArray volumes = snapshot.optJSONArray("storage");
        int most = -1;
        String name = "";
        boolean low = false;
        for (int index = 0; volumes != null && index < volumes.length(); index++) {
            JSONObject volume = volumes.optJSONObject(index);
            if (volume == null || volume.optLong("totalBytes") <= 0) continue;
            long free = volume.optLong("freeBytes"), total = volume.optLong("totalBytes");
            boolean ending = SystemSection.diskLow(free, total);
            int used = share(total - free, total);
            // Un disco che sta finendo passa davanti a uno solo più pieno.
            if (ending == low ? used <= most : low) continue;
            most = used;
            low = ending;
            name = volume.optString("name");
        }
        if (most < 0) { topic.say(number(snapshot, "activity", "diskPercent") + "%", ""); return; }
        topic.level(most, low ? 0 : 101);
        topic.say(most + "%", name);
    }

    // #region Schede

    private void processor(LinearLayout card) {
        head(card, "CPU", s -> cpuName(text(s, "cpu", "model")), s -> number(s, "cpu", "percent"));
        LoadBarsView threads = new LoadBarsView(ui.context(), ui.motion(), true);
        threads.setTag("cpu-threads");
        card.addView(threads, bar(38));
        rows.onRefresh(s -> {
            JSONArray loads = array(s, "cpu", "threads");
            int[] values = new int[loads.length()];
            for (int index = 0; index < values.length; index++) values[index] = loads.optInt(index);
            threads.setVisibility(values.length == 0 ? android.view.View.GONE : android.view.View.VISIBLE);
            threads.setValues(values);
        });
        rows.add(card, "Ieri a quest'ora", s -> ago(s, "cpu"));
        rows.add(card, "Frequenza", s -> gigahertz(number(s, "activity", "cpuMhz")));
        rows.add(card, "Core più veloce", s -> gigahertz(number(s, "activity", "cpuPeakMhz")));
        rows.add(card, "Temperatura CPU", s -> unit(number(s, "activity", "cpuTemperatureC"), " °C"));
        rows.add(card, "Consumo CPU", s -> unit(number(s, "activity", "cpuPowerW"), " W"));
        // Profilo "PC occupato": quando un altro programma satura la CPU, NexusNXS gli lascia spazio.
        rows.add(card, "Profilo PC", Formats::hostProfile);
        LinearLayout more = rows.details(card, "processore");
        rows.add(more, "Core", s -> {
            int cores = number(hardware(s), "cpu", "cores"), logical = number(s, "cpu", "logicalCores");
            return cores > 0 ? cores + " core · " + logical + " thread" : unit(logical, " thread");
        });
        rows.add(more, "Frequenza di base", s -> gigahertz(number(hardware(s), "cpu", "baseMhz")));
        rows.add(more, "Cache", s -> {
            long l2 = big(hardware(s), "cpu", "l2Bytes"), l3 = big(hardware(s), "cpu", "l3Bytes");
            return l3 > 0 ? "L2 " + formatBytes(l2) + " · L3 " + formatBytes(l3) : null;
        });
        rows.add(more, "Socket", s -> text(hardware(s), "cpu", "socket"));
        // Quota di Windows (driver, dischi, rete) dentro il totale: alta senza programmi pesanti indica un driver.
        rows.add(more, "Programmi e Windows", s -> {
            int total = number(s, "cpu", "percent"), kernel = number(s, "cpu", "kernelPercent");
            return block(s, "cpu").has("kernelPercent") ? Math.max(0, total - kernel) + "% e " + kernel + "%" : null;
        });
        rows.add(more, "In attesa di un core", s -> count(measure(s, "system", "queue"), " lavori", " lavoro"));
        rows.add(more, "Cambi di lavoro", s -> count(measure(s, "system", "switchesPerSecond"), " al secondo", " al secondo"));
        rows.add(more, "Temperatura VRM", s -> unit(number(s, "activity", "vrmTemperatureC"), " °C"));
    }

    private void graphics(LinearLayout card) {
        head(card, "GPU", s -> { JSONObject gpu = mainGpu(s); return gpu == null ? "Non rilevata" : gpu.optString("name"); }, s -> number(s, "activity", "gpuPercent"));
        level(card, s -> number(s, "activity", "gpuPercent")).calm();
        rows.add(card, "Ieri a quest'ora", s -> ago(s, "gpu"));
        rows.add(card, "Memoria video", s -> {
            JSONObject gpu = mainGpu(s);
            long total = gpu == null ? 0 : gpu.optLong("memoryBytes"), used = big(s, "activity", "gpuMemoryUsedBytes");
            return total <= 0 ? null : used > 0 ? usage(used, total) : formatBytes(total);
        });
        level(card, Formats::vramPercent).calm();
        rows.add(card, "Frequenza GPU", s -> measure(s, "board", "coreMhz") == 0 ? "A riposo" : count(measure(s, "board", "coreMhz"), " MHz", " MHz"));
        rows.add(card, "Temperatura GPU", s -> unit(number(s, "activity", "gpuTemperatureC"), " °C"));
        rows.add(card, "Punto più caldo", s -> unit((int) measure(s, "board", "hotspotC"), " °C"));
        rows.add(card, "Temperatura VRAM", s -> unit((int) measure(s, "board", "memoryC"), " °C"));
        rows.add(card, "Consumo GPU", s -> {
            int watts = number(s, "activity", "gpuPowerW");
            return watts > 0 ? watts + " W" : unit(number(s, "activity", "gpuPowerPercent"), "% del limite");
        });
        rows.add(card, "Ventola GPU", s -> {
            int turns = number(s, "activity", "gpuFanRpm");
            long share = measure(s, "board", "fanPercent");
            // Sotto carico leggero la scheda ferma le ventole: è una misura, non un sensore mancante.
            if (turns <= 0) return measure(s, "board", "fanRpm") == 0 ? "Ferma" : null;
            return turns + " giri/min" + (share > 0 ? " · " + share + "%" : "");
        });
        LinearLayout more = rows.details(card, "scheda grafica");
        rows.add(more, "Grafica e giochi", s -> share(s, "graphics"));
        rows.add(more, "Calcolo e AI", s -> share(s, "compute"));
        rows.add(more, "Video", s -> share(s, "video"));
        rows.add(more, "Copie di memoria", s -> share(s, "copy"));
        rows.add(more, "In prestito dalla RAM", s -> { long shared = big(s, "activity", "gpuMemorySharedBytes"); return shared > 0 ? formatBytes(shared) : null; });
        rows.add(more, "Tensione", s -> { long millivolts = measure(s, "board", "coreMv"); return millivolts <= 0 ? null : String.format(Locale.ITALIAN, "%.2f V", millivolts / 1000d); });
        rows.add(more, "Bus", s -> { long lanes = measure(s, "board", "busLanes"); return lanes <= 0 ? null : "PCI Express × " + lanes; });
        rows.add(more, "Driver", s -> { JSONObject gpu = mainGpu(s); return gpu == null ? null : dated(gpu.optString("driverVersion"), gpu.optLong("driverAt")); });
        rows.add(more, "Frequenza memoria", s -> unit(number(s, "activity", "gpuMemoryMhz"), " MHz"));
        rows.add(more, "Schermo", s -> {
            JSONObject gpu = mainGpu(s);
            return gpu == null || gpu.optInt("width") <= 0 ? null : gpu.optInt("width") + " × " + gpu.optInt("height") + " · " + gpu.optInt("refreshHz") + " Hz";
        });
        rows.add(more, "Seconda scheda", s -> {
            JSONArray gpus = s.optJSONArray("gpus");
            JSONObject main = mainGpu(s);
            for (int index = 0; gpus != null && index < gpus.length(); index++) if (gpus.optJSONObject(index) != main) return gpus.optJSONObject(index).optString("name");
            return null;
        });
    }

    private void memory(LinearLayout card) {
        head(card, "RAM", s -> usage(big(s, "memory", "usedBytes"), big(s, "memory", "totalBytes")), s -> number(s, "memory", "percent"));
        level(card, s -> number(s, "memory", "percent"));
        rows.add(card, "Ieri a quest'ora", s -> ago(s, "ram"));
        rows.add(card, "RAM disponibile", s -> formatBytes(big(s, "memory", "freeBytes")));
        // Dati tenuti pronti per riaprirli in fretta: Windows li libera da solo appena serve spazio.
        rows.add(card, "Tenuta pronta", s -> sized(measure(s, "memory", "cachedBytes")));
        LinearLayout more = rows.details(card, "memoria");
        rows.add(more, "Compressa", s -> sized(measure(s, "memory", "compressedBytes")));
        rows.add(more, "Usata da Windows", s -> sized(measure(s, "memory", "kernelBytes")));
        rows.add(more, "Riprese dal disco", s -> count(measure(s, "memory", "pagesInPerSecond"), " pagine al secondo", " pagina al secondo"));
        rows.add(more, "Moduli", s -> modules(hardware(s)));
        rows.add(more, "Modello", s -> {
            JSONArray modules = hardware(s).optJSONArray("memoryModules");
            JSONObject first = modules == null ? null : modules.optJSONObject(0);
            return first == null ? null : (first.optString("maker") + " " + first.optString("part")).trim();
        });
        // Memoria impegnata: RAM più file di paging promessi ai programmi; vicino al limite Windows rallenta.
        rows.add(more, "Memoria impegnata", s -> { JSONObject commit = commit(s); return commit == null ? null : usage(commit.optLong("usedBytes"), commit.optLong("totalBytes")); });
        rows.add(more, "File di paging", s -> { JSONObject commit = commit(s); return commit == null || commit.optLong("pageFileBytes") <= 0 ? null : usage(commit.optLong("pageFileUsedBytes"), commit.optLong("pageFileBytes")); });
    }

    private void storage(LinearLayout card, JSONObject snapshot) {
        JSONArray volumes = snapshot.optJSONArray("storage");
        for (int index = 0; volumes != null && index < volumes.length(); index++) {
            JSONObject volume = volumes.optJSONObject(index);
            if (volume == null) continue;
            String name = volume.optString("name"), title = volume.optString("label");
            String label = title.isEmpty() ? "Unità " + name : name + " " + title;
            LinearLayout row = rows.add(card, label, s -> {
                JSONObject current = named(s.optJSONArray("storage"), name);
                if (current == null) return null;
                long free = current.optLong("freeBytes"), total = current.optLong("totalBytes");
                return formatBytes(free) + " liberi di " + formatBytes(total) + (SystemSection.diskLow(free, total) ? " · quasi piena" : "");
            });
            TextView value = row.findViewWithTag("value:" + label);
            LoadBarsView bar = level(card, s -> {
                JSONObject current = named(s.optJSONArray("storage"), name);
                return current == null ? 0 : share(current.optLong("totalBytes") - current.optLong("freeBytes"), current.optLong("totalBytes"));
            });
            rows.onRefresh(s -> {
                JSONObject current = named(s.optJSONArray("storage"), name);
                bar.setVisibility(current == null ? android.view.View.GONE : android.view.View.VISIBLE);
                // Stessa soglia dell'avviso del server: testo e colore, mai solo colore.
                value.setTextColor(current != null && SystemSection.diskLow(current.optLong("freeBytes"), current.optLong("totalBytes")) ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
            });
        }
        rows.add(card, "Attività dischi", s -> number(s, "activity", "diskPercent") + "%");
        rows.add(card, "Lettura", s -> speed(s, "diskReadBytesPerSecond"));
        rows.add(card, "Scrittura", s -> speed(s, "diskWriteBytesPerSecond"));
        LinearLayout more = rows.details(card, "archiviazione");
        LinearLayout physical = new LinearLayout(ui.context());
        physical.setOrientation(LinearLayout.VERTICAL);
        more.addView(physical, new LinearLayout.LayoutParams(-1, -2));
        // I dischi veri arrivano con la prima lettura, un paio di secondi dopo l'apertura: le righe nascono allora.
        LiveRows traffic = new LiveRows(ui);
        rows.onRefresh(s -> {
            JSONArray disks = block(s, "activity").optJSONArray("disks");
            if (physical.getChildCount() == 0) for (int index = 0; disks != null && index < disks.length(); index++) traffic(traffic, physical, disks.optJSONObject(index).optString("name"));
            traffic.refresh(s);
        });
        JSONArray disks = snapshot.optJSONArray("physicalDisks");
        for (int index = 0; disks != null && index < disks.length(); index++) {
            JSONObject disk = disks.optJSONObject(index);
            if (disk != null) disk(more, disk.optString("name"));
        }
        // Pulizia settimanale dei log del server: spazio occupato e data dell'ultimo giro.
        rows.add(more, "Log del server", s -> { JSONObject logs = s.optJSONObject("logs"); return logs == null || logs.optLong("lastRunAt") <= 0 ? null : SystemSection.logsSummary(logs); });
    }

    private void network(LinearLayout card) {
        rows.add(card, "Ricezione", s -> speed(s, "networkReceiveBytesPerSecond"));
        rows.add(card, "Invio", s -> speed(s, "networkSendBytesPerSecond"));
        rows.add(card, "Linea", s -> { JSONObject link = link(s); return link == null ? Formats.networkSummary(s.optJSONObject("network")) : link.optString("name") + " · " + linkSpeed(link.optLong("bitsPerSecond")); });
        rows.add(card, "Accensione da rete", s -> SystemSection.wakeSummary(s.optJSONObject("wake")));
        rows.add(card, "Risposta del router", s -> {
            double millis = block(block(s, "activity"), "connection").optDouble("routerMs", -1);
            return millis < 0 ? null : millis < 1 ? "meno di 1 ms" : String.format(Locale.ITALIAN, "%.1f ms", millis);
        });
        LinearLayout more = rows.details(card, "rete");
        rows.add(more, "Connessioni aperte", s -> count(measure(s, "connection", "open"), "", ""));
        rows.add(more, "Ricevuti dall'accensione", s -> sized(measure(s, "connection", "receivedBytes")));
        rows.add(more, "Inviati dall'accensione", s -> sized(measure(s, "connection", "sentBytes")));
        rows.add(more, "Errori della scheda", s -> { long errors = measure(s, "connection", "errors"); return errors < 0 ? null : errors == 0 ? "Nessuno" : count(errors, "", ""); });
        rows.add(more, "Scheda di rete", s -> { JSONObject link = link(s); return link == null ? null : link.optString("card"); });
        rows.add(more, "Indirizzi locali", s -> Formats.join(array(s, "network", "addresses")));
    }

    private void computer(LinearLayout card) {
        card.setTag("technical-details");
        rows.add(card, "Sistema", s -> { String name = text(s, "windows", "caption"); return name.isEmpty() ? Formats.platformName(s.optString("platform")) : name; });
        rows.add(card, "Acceso da", s -> Formats.formatUptime(s.optLong("uptimeSeconds")));
        rows.add(card, "Processi attivi", s -> { long live = measure(s, "system", "processes"); return live > 0 ? count(live, "", "") : unit(number(s, "windows", "processes"), ""); });
        rows.add(card, "Piano energetico", s -> powerPlan(hardware(s).optString("powerPlan")));
        LinearLayout more = rows.details(card, "computer");
        rows.add(more, "Thread", s -> count(measure(s, "system", "threads"), "", ""));
        rows.add(more, "Risorse aperte", s -> count(measure(s, "system", "handles"), "", ""));
        rows.add(more, "Scheda madre", s -> (text(hardware(s), "board", "maker").replaceFirst("(?i)\\s+(computer|technology).*$", "") + " " + text(hardware(s), "board", "model")).trim());
        rows.add(more, "BIOS", s -> { JSONObject bios = hardware(s).optJSONObject("bios"); return bios == null ? null : dated(bios.optString("version"), bios.optLong("at")); });
        rows.add(more, "Schermi", s -> { JSONArray screens = hardware(s).optJSONArray("screens"); return screens == null || screens.length() == 0 ? null : Formats.join(screens); });
        rows.add(more, "Versione di Windows", s -> { String version = text(s, "windows", "version"); return version.isEmpty() ? s.optString("release") : version; });
        rows.add(more, "Windows installato", s -> { long at = big(s, "windows", "installedAt"); return at > 0 ? Formats.date(at) : null; });
        rows.add(more, "Architettura", s -> s.optString("architecture").toUpperCase(Locale.ROOT));
        rows.add(more, "Temperatura alimentatore", s -> unit(number(s, "activity", "psuTemperatureC"), " °C"));
    }

    // #endregion

    // #region Elementi

    private interface Level { int of(JSONObject snapshot); }

    /** Nome del componente a sinistra, percentuale viva a destra: la stessa testa per tutte le schede. */
    private void head(LinearLayout card, String key, LiveRows.Value name, Level percent) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(3), 0, ui.dp(9));
        if (android.os.Build.VERSION.SDK_INT >= 28) row.setScreenReaderFocusable(true);
        TextView title = ui.bold(ui.text("", 15, NexusUi.TEXT));
        TextView value = ui.bold(ui.text("", 22, NexusUi.TEXT));
        value.setTag("value:Utilizzo " + key);
        // Larghezza fissa: il numero che scorre ridisegna sé stesso, senza ricalcolare la pagina a ogni fotogramma.
        value.setGravity(Gravity.END);
        int width = (int) Math.ceil(value.getPaint().measureText("100%")) + ui.dp(2);
        row.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(value, ui.spaced(width, -2, 0, 12));
        card.addView(row, new LinearLayout.LayoutParams(-1, -2));
        Surge surge = new Surge(1);
        rows.onRefresh(s -> {
            String next = name.of(s);
            if (next != null && !next.contentEquals(title.getText())) title.setText(next);
            int load = percent.of(s);
            ui.motion().countTo(value, load, "%");
            if (surge.rises(0, load, android.os.SystemClock.uptimeMillis())) Surge.beat(ui.motion(), value);
            value.setTextColor(load >= 90 ? NexusUi.DANGER : NexusUi.TEXT);
        });
    }

    private LoadBarsView level(LinearLayout card, Level level) {
        LoadBarsView bar = new LoadBarsView(ui.context(), ui.motion(), false);
        card.addView(bar, bar(4));
        rows.onRefresh(s -> bar.setValues(level.of(s)));
        return bar;
    }

    private LinearLayout.LayoutParams bar(int height) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, ui.dp(height));
        params.bottomMargin = ui.dp(8);
        return params;
    }

    /** «↓ 12 MB/s · ↑ 3 MB/s · 0,4 ms»: un disco fisico, con le lettere delle sue unità. */
    private void traffic(LiveRows rows, LinearLayout card, String name) {
        String letters = name.replace(": ", ": e ");
        rows.add(card, "Disco " + letters, s -> {
            JSONObject disk = named(block(s, "activity").optJSONArray("disks"), name);
            if (disk == null) return null;
            String text = Formats.formatRates("L", disk.optLong("readBytesPerSecond"), "S", disk.optLong("writeBytesPerSecond"));
            double latency = disk.optDouble("latencyMs", 0);
            return latency > 0 ? text + String.format(Locale.ITALIAN, " · %.1f ms", latency) : text;
        });
        rows.add(card, "Dall'accensione, " + letters, s -> {
            JSONObject disk = named(block(s, "activity").optJSONArray("disks"), name);
            return disk == null ? null : "letti " + formatBytes(disk.optLong("readBytes")) + ", scritti " + formatBytes(disk.optLong("writtenBytes"));
        });
    }

    private void disk(LinearLayout card, String name) {
        rows.add(card, name, s -> {
            JSONObject disk = named(s.optJSONArray("physicalDisks"), name);
            if (disk == null) return null;
            StringBuilder text = new StringBuilder(Formats.translateHealth(disk.optString("health")));
            if (disk.optInt("temperatureCelsius") > 0) text.append(" · ").append(disk.optInt("temperatureCelsius")).append(" °C");
            if (!disk.isNull("wearPercent") && disk.has("wearPercent")) text.append(" · usura\u00a0").append(disk.optInt("wearPercent")).append('%');
            if (disk.optInt("powerOnHours") > 0) text.append(" · ").append(disk.optInt("powerOnHours")).append(" ore");
            return text.toString();
        });
    }

    // #endregion

    // #region Lettura e testi

    private static final JSONObject NONE = new JSONObject();

    static JSONObject hardware(JSONObject snapshot) {
        JSONObject value = snapshot.optJSONObject("hardware");
        return value == null ? NONE : value;
    }

    private static JSONObject block(JSONObject source, String name) {
        JSONObject value = source.optJSONObject(name);
        return value == null ? NONE : value;
    }
    /** Una misura estesa della telemetria; -1 se il sensore o il server non la danno. */
    static long measure(JSONObject snapshot, String group, String field) {
        JSONObject values = block(block(snapshot, "activity"), group);
        return values.isNull(field) ? -1 : values.optLong(field, -1);
    }

    /** Percentuale di una famiglia di motori della scheda grafica. */
    private static String share(JSONObject snapshot, String engine) {
        long value = measure(snapshot, "engines", engine);
        return value < 0 ? null : Math.min(100, value) + "%";
    }

    private static String sized(long bytes) { return bytes < 0 ? null : formatBytes(bytes); }
    private static String count(long value, String many, String one) { return value < 0 ? null : String.format(Locale.ITALIAN, "%,d", value) + (value == 1 ? one : many); }

    private static String text(JSONObject source, String block, String field) {
        JSONObject value = block(source, block);
        return value.isNull(field) ? "" : value.optString(field, "");
    }

    private static JSONArray array(JSONObject source, String block, String field) {
        JSONArray value = block(source, block).optJSONArray(field);
        return value == null ? new JSONArray() : value;
    }

    private static JSONObject commit(JSONObject snapshot) { return block(snapshot, "memory").optJSONObject("commit"); }

    private static JSONObject link(JSONObject snapshot) {
        JSONArray links = hardware(snapshot).optJSONArray("links");
        return links == null ? null : links.optJSONObject(0);
    }

    private static JSONObject named(JSONArray values, String name) {
        for (int index = 0; values != null && index < values.length(); index++) {
            JSONObject value = values.optJSONObject(index);
            if (value != null && name.equals(value.optString("name"))) return value;
        }
        return null;
    }

    /** La scheda con più memoria: quella dell'AI e dei giochi, non la grafica integrata nel processore. */
    private static int share(long used, long total) { return total <= 0 ? 0 : (int) Math.max(0, Math.min(100, Math.round(used * 100d / total))); }

    /** «2 × 16 GB · DDR5 · 6000 MT/s». */
    static String modules(JSONObject hardware) {
        JSONArray modules = hardware.optJSONArray("memoryModules");
        if (modules == null || modules.length() == 0) return null;
        List<String> parts = new ArrayList<>();
        JSONObject first = modules.optJSONObject(0);
        boolean equal = true;
        long total = 0;
        for (int index = 0; index < modules.length(); index++) {
            long bytes = modules.optJSONObject(index).optLong("bytes");
            equal &= bytes == first.optLong("bytes");
            total += bytes;
        }
        parts.add(equal ? modules.length() + " × " + (first.optLong("bytes") >> 30) + " GB" : modules.length() + " moduli, " + (total >> 30) + " GB");
        if (!first.optString("type").isEmpty()) parts.add(first.optString("type"));
        if (first.optInt("speed") > 0) parts.add(first.optInt("speed") + " MT/s");
        return String.join(" · ", parts);
    }

    /** «AMD Ryzen 7 9800X3D 8-Core Processor» → «AMD Ryzen 7 9800X3D». */
    static String cpuName(String model) { return model.replaceFirst("\\s+\\d+-Core Processor.*$", "").replaceFirst("\\s+CPU @.*$", "").trim(); }

    /** Windows restituisce il nome nella lingua d'installazione: i piani di serie si leggono in italiano. */
    static String powerPlan(String name) {
        switch (name.toLowerCase(Locale.ROOT)) {
            case "balanced": return "Bilanciato";
            case "high performance": return "Prestazioni elevate";
            case "ultimate performance": return "Prestazioni massime";
            case "power saver": return "Risparmio energetico";
            default: return name;
        }
    }

    /** «1,8 di 15,9 GB»: numero e unità non si separano mai andando a capo. */
    private static String usage(long used, long total) {
        if (total <= 0) return null;
        String part = formatBytes(used), whole = formatBytes(total);
        String unit = whole.substring(whole.lastIndexOf(' '));
        if (part.endsWith(unit)) part = part.substring(0, part.length() - unit.length());
        return part.replace(' ', '\u00a0') + " di " + whole.replace(' ', '\u00a0');
    }
    private static String unit(int value, String unit) { return value <= 0 ? null : value + unit; }
    private static String dated(String value, long at) { return value.isEmpty() ? null : at > 0 ? value + " · " + Formats.date(at) : value; }
    private static String speed(JSONObject snapshot, String field) { return block(snapshot, "activity").has(field) ? formatRate(big(snapshot, "activity", field)) : null; }

    static String linkSpeed(long bits) {
        if (bits >= 1_000_000_000L) return String.format(Locale.ITALIAN, "%.1f Gbit/s", bits / 1e9).replace(",0 ", " ");
        return bits / 1_000_000L + " Mbit/s";
    }

    // #endregion
}