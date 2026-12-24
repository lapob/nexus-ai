package local.nexus.console;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/** Testi mostrati all'utente a partire dalla telemetria: unità, durate, stati. */
final class Formats {
    private Formats() {}

    static String workstationDisplayName(JSONObject snapshot) {
        String value = snapshot == null ? "" : snapshot.optString("displayName", "").trim();
        return value.isEmpty() ? "NXS-CORE-01" : value.toUpperCase(Locale.ROOT);
    }

    static String aiAvailability(JSONObject nexusService) {
        if (nexusService == null || !(nexusService.opt("aiReady") instanceof Boolean)) return "Da verificare";
        if (aiPaused(nexusService)) return "In pausa";
        return nexusService.optBoolean("aiReady") ? "Operativa" : "Non pronta";
    }

    /** Motore AI spento da Control: il server e il collegamento restano attivi. */
    static boolean aiPaused(JSONObject nexusService) {
        return nexusService != null && nexusService.optBoolean("aiPaused");
    }

    /** Profilo "PC occupato": un altro programma satura la CPU; null se il PC è libero. */
    static String hostBusyProcess(JSONObject snapshot) {
        JSONObject busy = snapshot == null ? null : snapshot.optJSONObject("hostBusy");
        if (busy == null) return null;
        return busy.optString("process", "").trim();
    }

    static String hostProfile(JSONObject snapshot) {
        String process = hostBusyProcess(snapshot);
        if (process == null) return "Normale";
        return (process.isEmpty() ? "Occupato" : "Occupato da " + process) + " · lavori in background in pausa";
    }

    static int requestCount(JSONObject requests) {
        return requests == null ? 0 : Math.max(0, requests.optInt("active")) + Math.max(0, requests.optInt("queued"));
    }

    /** Percentuale di un blocco della telemetria, 0 se il blocco manca. */
    static int percent(JSONObject snapshot, String block, String field) {
        JSONObject value = snapshot == null ? null : snapshot.optJSONObject(block);
        return value == null ? 0 : value.optInt(field);
    }

    static String join(JSONArray values) {
        if (values == null || values.length() == 0) return "—";
        StringBuilder result = new StringBuilder();
        for (int index = 0; index < values.length(); index++) {
            if (index > 0) result.append(" · ");
            result.append(values.optString(index));
        }
        return result.toString();
    }

    static String platformName(String value) {
        if ("win32".equalsIgnoreCase(value)) return "Windows";
        if ("darwin".equalsIgnoreCase(value)) return "macOS";
        if ("linux".equalsIgnoreCase(value)) return "Linux";
        return value == null || value.isEmpty() ? "Non rilevato" : value;
    }

    static String formatBytes(long bytes) {
        if (bytes <= 0) return "—";
        double gib = bytes / 1073741824d;
        if (gib >= 1000) return String.format(Locale.ITALIAN, "%.2f TB", gib / 1024d);
        if (gib >= 1) return String.format(Locale.ITALIAN, "%.1f GB", gib);
        double mib = bytes / 1048576d;
        // Sotto i 10 MB serve il decimale: un pacchetto da 400 KB non è «0 MB».
        if (mib >= 10) return String.format(Locale.ITALIAN, "%d MB", Math.round(mib));
        return mib >= 1 ? String.format(Locale.ITALIAN, "%.1f MB", mib) : String.format(Locale.ITALIAN, "%d KB", Math.max(1, Math.round(bytes / 1024d)));
    }

    static String formatRate(long bytesPerSecond) {
        if (bytesPerSecond <= 0) return "0 KB/s";
        if (bytesPerSecond >= 1048576) return String.format(Locale.ITALIAN, "%.1f MB/s", bytesPerSecond / 1048576d);
        return String.format(Locale.getDefault(), "%.0f KB/s", bytesPerSecond / 1024d);
    }

    /** Due velocità con l'unità scritta una volta sola: «L 44 · S 781 KB/s». */
    static String formatRates(String first, long a, String second, long b) {
        boolean mega = Math.max(a, b) >= 1048576;
        String pattern = mega ? "%.1f" : "%.0f";
        double unit = mega ? 1048576d : 1024d;
        return first + " " + String.format(Locale.ITALIAN, pattern, Math.max(0, a) / unit) + " · " + second + " "
            + String.format(Locale.ITALIAN, pattern, Math.max(0, b) / unit) + (mega ? " MB/s" : " KB/s");
    }

    static String translateHealth(String value) {
        if ("Healthy".equalsIgnoreCase(value)) return "Integro";
        if ("Warning".equalsIgnoreCase(value)) return "Attenzione";
        if ("Unhealthy".equalsIgnoreCase(value)) return "Critico";
        return "Stato non disponibile";
    }

    static String formatUptime(long seconds) {
        if (seconds <= 0) return "—";
        long days = seconds / 86400;
        long hours = (seconds % 86400) / 3600;
        long minutes = (seconds % 3600) / 60;
        if (days > 0) return days + " g " + hours + " h";
        if (hours > 0) return hours + " h " + minutes + " min";
        return minutes + " min";
    }

    /** Ora in italiano, sempre a 24 ore («18:42»), qualunque sia la lingua del telefono. */
    static String clock(long timestamp) {
        return new java.text.SimpleDateFormat("HH:mm", java.util.Locale.ITALIAN).format(new java.util.Date(timestamp));
    }

    /** Età in parole: «meno di un minuto fa», «5 min fa», «3 h fa». */
    static String ago(long millis) {
        long minutes = Math.max(0L, millis / 60_000L);
        if (minutes < 1) return "meno di un minuto fa";
        return minutes < 60 ? minutes + " min fa" : (minutes / 60) + " h fa";
    }

    /** Giorno breve in italiano («20 dic»). */
    static String day(long timestamp) {
        return new java.text.SimpleDateFormat("d MMM", java.util.Locale.ITALIAN).format(new java.util.Date(timestamp));
    }

    /** Data completa in italiano («13 dic 2026»). */
    static String date(long timestamp) {
        return new java.text.SimpleDateFormat("d MMM yyyy", java.util.Locale.ITALIAN).format(new java.util.Date(timestamp));
    }

    static String formatUpdated(long timestamp) {
        if (timestamp <= 0) return "Adesso";
        return android.text.format.DateFormat.format("HH:mm:ss", timestamp).toString();
    }

    static String networkSummary(JSONObject connection) {
        return connection != null && connection.optBoolean("online") ? "Online · " + connection.optInt("interfaces") + " interfacce" : "Offline";
    }

    // #region Letture della telemetria

    private static JSONObject block(JSONObject source, String name) {
        JSONObject value = source == null ? null : source.optJSONObject(name);
        return value == null ? new JSONObject() : value;
    }

    static int number(JSONObject source, String block, String field) { return block(source, block).optInt(field, 0); }
    static long big(JSONObject source, String block, String field) { return block(source, block).optLong(field, 0); }

    /** I sensori si stanno svegliando: i loro numeri non ci sono ancora, zero sarebbe falso. */
    static boolean waiting(JSONObject snapshot) { return block(snapshot, "activity").optBoolean("waiting"); }

    static String gigahertz(int mhz) { return mhz <= 0 ? null : String.format(Locale.ITALIAN, "%.2f GHz", mhz / 1000d); }

    /** «Altoparlanti (Logitech G733)» → «Logitech G733»; «Voicemeeter Input (VB-Audio …)» → «Voicemeeter Input». */
    static String audioOutput(String name) {
        int open = name.indexOf('(');
        if (open <= 0 || !name.endsWith(")")) return name;
        String kind = name.substring(0, open).trim(), device = name.substring(open + 1, name.length() - 1).replaceFirst("^\\d+- ", "").trim();
        return kind.matches("(?i)altoparlanti|speakers|cuffie|headphones|auricolare.*") ? device : kind.replaceFirst("^\\d+ ?- ", "");
    }

    /** Mixer e altoparlanti fittizi: a portata di mano, ma non davanti alle cuffie. */
    static boolean virtualOutput(String name) { return name.matches("(?i).*(vb-audio|voicemeeter|virtual|steam streaming|cable (in|out)).*"); }

    /** La scheda grafica con più memoria: è quella che lavora per l'AI. */
    static JSONObject mainGpu(JSONObject snapshot) {
        JSONArray gpus = snapshot.optJSONArray("gpus");
        JSONObject best = null;
        for (int index = 0; gpus != null && index < gpus.length(); index++) {
            JSONObject gpu = gpus.optJSONObject(index);
            if (gpu != null && (best == null || gpu.optLong("memoryBytes") > best.optLong("memoryBytes"))) best = gpu;
        }
        return best;
    }

    static int vramPercent(JSONObject snapshot) {
        JSONObject gpu = mainGpu(snapshot);
        long total = gpu == null ? 0L : gpu.optLong("memoryBytes");
        return total <= 0L ? 0 : (int) Math.max(0, Math.min(100, Math.round(big(snapshot, "activity", "gpuMemoryUsedBytes") * 100d / total)));
    }

    // #endregion
}
