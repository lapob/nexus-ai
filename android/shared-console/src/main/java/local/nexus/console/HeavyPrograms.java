package local.nexus.console;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Chi sta pesando sul PC in questo momento, sulla risorsa che è più sotto sforzo. */
final class HeavyPrograms {
    static final class Program {
        final String name, value, key;
        final int percent;
        Program(String name, String value, int percent, String key) { this.name = name; this.value = value; this.percent = percent; this.key = key; }
    }

    /** Un'altra risorsa prende il posto solo se la supera davvero: due carichi vicini non si alternano di continuo. */
    private static final int CLEAR = 12;
    private static final String[] KINDS = { "cpu", "gpu", "memory" }, NAMES = { "CPU", "GPU", "RAM" };
    private static int kind;

    private HeavyPrograms() { }

    /** {@code held}: l'elenco è aperto, e finché lo si guarda parla sempre della stessa risorsa. */
    static List<Program> of(JSONObject snapshot, int most, boolean held) {
        int ram = Formats.number(snapshot, "memory", "percent");
        int[] now = { Formats.number(snapshot, "cpu", "percent"), Formats.number(snapshot, "activity", "gpuPercent"), ram >= 85 ? 100 : 0 };
        for (int index = 0; !held && index < now.length; index++) if (now[index] > now[kind] + CLEAR) kind = index;
        JSONObject activity = snapshot.optJSONObject("activity"), programs = activity == null ? null : activity.optJSONObject("programs");
        JSONArray list = programs == null ? null : programs.optJSONArray(KINDS[kind]);
        long total = Formats.big(snapshot, "memory", "totalBytes");
        List<Program> result = new ArrayList<>();
        for (int index = 0; list != null && index < list.length() && result.size() < most; index++) {
            JSONObject entry = list.optJSONObject(index);
            if (entry == null || entry.optString("name").isEmpty()) continue;
            double value = entry.optDouble("value");
            boolean memory = kind == 2;
            int percent = (int) Math.round(memory ? total > 0 ? 100 * value / total : 0 : value);
            result.add(new Program(entry.optString("name"), NAMES[kind] + " " + (memory ? String.format(Locale.ITALIAN, "%.1f GB", value / 1073741824d) : percent + "%"), Math.max(0, Math.min(100, percent)), entry.optString("key")));
        }
        return result;
    }

    /** I segni con cui il PC riconosce i programmi di un'app aperta. */
    static List<String> keys(JSONObject application) {
        JSONArray list = application.optJSONArray("programs");
        List<String> keys = new ArrayList<>();
        for (int index = 0; list != null && index < list.length(); index++) keys.add(list.optString(index));
        return keys;
    }

    /** L'app di quel programma tra quelle che si possono chiudere (nome, segni). Se sono due, nel dubbio nessuna. */
    static String owner(Program program, Map<String, String> names, Map<String, List<String>> keys) {
        String found = "";
        for (Map.Entry<String, String> app : names.entrySet()) {
            List<String> own = keys.get(app.getKey());
            boolean known = own != null && !own.isEmpty() && !program.key.isEmpty();
            if (known ? !own.contains(program.key) : !same(app.getValue(), program.name)) continue;
            if (!found.isEmpty()) return "";
            found = app.getKey();
        }
        return found;
    }

    private static boolean same(String one, String other) { return !plain(one).isEmpty() && plain(one).equals(plain(other)); }

    private static String plain(String name) { return name.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]", ""); }
}
