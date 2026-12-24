package local.nexus.console;

import static local.nexus.console.Formats.formatBytes;
import static local.nexus.console.Formats.percent;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Diagnosi del PC in una lettura: ogni controllo con un dato vero conta, ogni problema dice cosa, perché e dove si
 * risolve. Panoramica, campanella e centro notifiche leggono da qui: lo stesso problema ha ovunque le stesse parole.
 */
final class Diagnosis {
    static final int ATTENTION = 1, CRITICAL = 2;
    /**
     * Soglie di «molto calda»: le GPU moderne rallentano verso i 90–100 °C; i Ryzen recenti hanno il limite a 95 °C
     * (la CPU arriva da HWiNFO, se è aperto con la memoria condivisa attiva).
     */
    private static final int HOT_GPU_C = 88, HOT_CPU_C = 90, HOT_DISK_C = 70;

    static final class Finding {
        final int level;
        final String glyph, title, why, section, group;

        Finding(int level, String glyph, String title, String why, String section, String group) {
            this.level = level;
            this.glyph = glyph;
            this.title = title;
            this.why = why;
            this.section = section;
            this.group = group;
        }
    }

    final List<Finding> findings = new ArrayList<>();
    int checks;
    private String busy;

    private Diagnosis() { }

    /** `seenAt`: ultimo evento di sicurezza già guardato, che non è più un allarme. */
    static Diagnosis of(JSONObject snapshot, JSONObject security, long seenAt) {
        Diagnosis result = new Diagnosis();
        if (snapshot != null) {
            result.busy = Formats.hostBusyProcess(snapshot);
            result.load(snapshot);
            result.disks(snapshot);
            result.windows(HardwarePanel.hardware(snapshot).optJSONObject("security"));
            result.engine(snapshot);
        }
        result.security(security, seenAt);
        result.findings.sort((left, right) -> Integer.compare(right.level, left.level));
        return result;
    }

    boolean critical() { return !findings.isEmpty() && findings.get(0).level == CRITICAL; }

    /** Una frase per tutto il PC. Un PC occupato da un tuo programma non è un allarme: lo si dice in chiaro. */
    String headline() {
        if (critical()) return findings.size() == 1 ? findings.get(0).title : findings.size() + " cose da vedere subito";
        if (busy != null) return busy.isEmpty() ? "PC occupato" : "PC occupato · " + busy;
        if (findings.isEmpty()) return "Tutto regolare";
        return findings.size() == 1 ? findings.get(0).title : findings.size() + " cose da vedere";
    }

    /** Sotto la frase: i problemi per nome oppure quanti controlli sono passati. */
    String detail() {
        if (findings.isEmpty()) return checks + " controlli superati";
        if (findings.size() == 1) return findings.get(0).why;
        StringBuilder names = new StringBuilder();
        for (Finding finding : findings) names.append(names.length() > 0 ? " · " : "").append(finding.title);
        return names.toString();
    }

    private void check(boolean bad, int level, String glyph, String title, String why, String section, String group) {
        checks++;
        if (bad) findings.add(new Finding(level, glyph, title, why, section, group));
    }

    // #region Controlli

    private void load(JSONObject s) {
        int cpuHeat = Formats.number(s, "activity", "cpuTemperatureC"), gpuHeat = Formats.number(s, "activity", "gpuTemperatureC");
        if (cpuHeat > 0) check(cpuHeat >= HOT_CPU_C, CRITICAL, "heat", "CPU molto calda", cpuHeat + " °C: oltre " + HOT_CPU_C + " rallenta da sola", "Sistema", "Processore");
        if (gpuHeat > 0) check(gpuHeat >= HOT_GPU_C, CRITICAL, "heat", "GPU molto calda", gpuHeat + " °C: oltre " + HOT_GPU_C + " rallenta da sola", "Sistema", "Scheda grafica");
        int ram = percent(s, "memory", "percent");
        check(ram >= 90, CRITICAL, "ram", "RAM quasi piena", "Usata al " + ram + "%: chiudi un programma da App", "Sistema", "Memoria");
        JSONObject alert = s.optJSONObject("loadAlert");
        String process = alert == null ? "" : alert.optString("process");
        check(alert != null, ATTENTION, "load", "Carico alto", alert == null ? "" : SystemSection.loadSummary(alert) + (process.isEmpty() ? "" : " · " + process), "Sistema", "Carico alto");
    }

    private void disks(JSONObject s) {
        JSONArray volumes = s.optJSONArray("storage");
        for (int index = 0; volumes != null && index < volumes.length(); index++) {
            JSONObject volume = volumes.optJSONObject(index);
            if (volume == null) continue;
            long free = volume.optLong("freeBytes"), total = volume.optLong("totalBytes");
            check(SystemSection.diskLow(free, total), ATTENTION, "disk", "Unità " + volume.optString("name") + " quasi piena",
                formatBytes(free) + " liberi di " + formatBytes(total), "Sistema", "Archiviazione");
        }
        JSONArray disks = s.optJSONArray("physicalDisks");
        for (int index = 0; disks != null && index < disks.length(); index++) {
            JSONObject disk = disks.optJSONObject(index);
            if (disk == null) continue;
            String health = disk.optString("health"), name = disk.optString("name", "Disco");
            boolean sick = "Warning".equalsIgnoreCase(health) || "Unhealthy".equalsIgnoreCase(health);
            boolean hot = disk.optInt("temperatureCelsius") >= HOT_DISK_C;
            check(sick || hot, sick ? CRITICAL : ATTENTION, "disk", sick ? "Disco da controllare" : "Disco molto caldo",
                name + (sick ? ": Windows segnala «" + Formats.translateHealth(health) + "»" : ": " + disk.optInt("temperatureCelsius") + " °C"), "Sistema", "Archiviazione");
        }
    }

    private void windows(JSONObject state) {
        if (state == null) return;
        if (!state.isNull("antivirus")) check(!state.optBoolean("antivirus") || !state.optBoolean("realTime"), CRITICAL, "shield",
            "Antivirus spento", "La protezione in tempo reale di Windows non è attiva", "Sistema", "Sicurezza");
        if (!state.isNull("firewall")) check(!state.optBoolean("firewall"), CRITICAL, "shield",
            "Firewall non attivo", "Almeno un profilo di rete è scoperto", "Sistema", "Sicurezza");
        check(state.optBoolean("restartPending"), ATTENTION, "restart", "Windows aspetta un riavvio", "Serve per finire gli aggiornamenti", "Sistema", "Sicurezza");
    }

    private void engine(JSONObject s) {
        int state = AiPower.state(s);
        if (state != AiPower.UNKNOWN) check(state == AiPower.DOWN, CRITICAL, "power", "Motore AI fermo", "Non risponde: riavvialo o spegnilo da Servizi", "Servizi", "");
        JSONObject runtime = s.optJSONObject("runtime");
        if (runtime == null) return;
        boolean expiring = SystemSection.securityExceptionWarning(runtime);
        check(SystemSection.runtimeWarning(runtime), ATTENTION, expiring ? "shield" : "pulse", expiring ? "Motore AI da aggiornare" : "Motore AI con errori",
            expiring ? SystemSection.securityExceptions(runtime) : SystemSection.runtimeHealth(runtime), "Sistema", "Motore AI");
    }

    private void security(JSONObject summary, long seenAt) {
        if (summary == null) return;
        check(!summary.optBoolean("integrity", false), CRITICAL, "shield", "Registro di sicurezza alterato", "La catena degli eventi non torna", "Sistema", "Sicurezza");
        JSONObject event = SystemSection.alarm(summary, seenAt);
        check(event != null, CRITICAL, "shield", event == null ? "" : SystemSection.securityEventLabel(event.optString("type")), event == null ? "" : InboxSection.times(event), DashboardScreen.INBOX, "Sicurezza, ultime 24 ore");
    }

    // #endregion
}