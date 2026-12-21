package local.nexus.console;

import static local.nexus.console.Formats.formatBytes;
import static local.nexus.console.Formats.formatRate;
import static local.nexus.console.Formats.formatUpdated;
import static local.nexus.console.Formats.formatUptime;
import static local.nexus.console.Formats.percent;

import local.nexus.console.ui.NexusUi;

import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Sistema: scheda tecnica della workstation (OS, CPU, GPU, RAM, rete, dischi,
 * prestazioni AI) con i segnali di sicurezza integrati, senza una pagina
 * dedicata duplicata.
 */
final class SystemSection {
    private final DashboardScreen dashboard;
    private final NexusUi ui;

    SystemSection(DashboardScreen dashboard, NexusUi ui) {
        this.dashboard = dashboard;
        this.ui = ui;
    }

    void build(LinearLayout system, JSONObject snapshot, JSONObject lastSecuritySummary) {
        JSONObject memory = snapshot.optJSONObject("memory");
        JSONObject cpu = snapshot.optJSONObject("cpu");
        JSONObject gpu = snapshot.optJSONObject("gpu");
        JSONObject activity = snapshot.optJSONObject("activity");
        JSONObject connection = snapshot.optJSONObject("network");
        JSONObject performance = snapshot.optJSONObject("performance");

        // Una scheda per argomento invece di un unico blocco lungo tre schermate:
        // gerarchia leggibile a colpo d'occhio e nodi di disegno più piccoli
        // (la scheda unica costava 13-14 ms di GPU a ogni frame di scorrimento).
        JSONObject loadAlert = snapshot.optJSONObject("loadAlert");
        if (loadAlert != null) {
            LinearLayout load = group(system, "CARICO ALTO");
            load.setTag("load-alert");
            load.addView(ui.infoRow("Risorsa", loadSummary(loadAlert)));
            load.addView(ui.infoRow("Processo più pesante", loadAlert.optString("process").isEmpty() ? "Non rilevato" : loadAlert.optString("process")));
            load.addView(ui.infoRow("Rilevato", formatUpdated(loadAlert.optLong("at"))));
            load.addView(ui.infoRow("Cosa fare", "Chiudi l'app da App o attendi la fine del lavoro"));
        }

        LinearLayout workstation = group(system, "WORKSTATION");
        workstation.setTag("technical-details");
        JSONObject windows = snapshot.optJSONObject("windows");
        String systemName = windows != null && !windows.optString("caption").isEmpty() ? windows.optString("caption") : Formats.platformName(snapshot.optString("platform"));
        workstation.addView(ui.infoRow("Sistema", systemName));
        if (windows != null) workstation.addView(ui.infoRow("Versione", windows.optString("version", snapshot.optString("release")) + " · build " + windows.optString("build", "—")));
        workstation.addView(ui.infoRow("Architettura", snapshot.optString("architecture", "—").toUpperCase(Locale.ROOT)));
        workstation.addView(ui.infoRow("Tempo di attività", formatUptime(snapshot.optLong("uptimeSeconds"))));

        // Ultimi spegnimenti del PC, dal registro del server: quando, quanto è rimasto spento e se l'ha chiesto Control.
        JSONObject power = snapshot.optJSONObject("power");
        JSONArray powerHistory = power == null ? null : power.optJSONArray("history");
        JSONObject availability = power == null ? null : power.optJSONObject("availability");
        if ((powerHistory != null && powerHistory.length() > 0) || availability != null) {
            LinearLayout boots = group(system, "ACCENSIONI DEL PC");
            boots.setTag("power-history");
            // Disponibilità del mese: quota di tempo acceso, solo sul periodo davvero coperto dal registro.
            if (availability != null) boots.addView(ui.infoRow(availabilityLabel(availability), availabilitySummary(availability)));
            if (powerHistory != null) for (int index = 0; index < powerHistory.length(); index++) {
                JSONObject entry = powerHistory.optJSONObject(index);
                if (entry != null) boots.addView(ui.infoRow(powerWhen(entry), powerSummary(entry)));
            }
        }

        LinearLayout processing = group(system, "PROCESSORE E GRAFICA");
        processing.addView(ui.infoRow("CPU", cpu == null ? "Non rilevata" : cpu.optString("model", "CPU")));
        processing.addView(ui.infoRow("Core logici", cpu == null ? "—" : String.valueOf(cpu.optInt("logicalCores"))));
        if (cpu != null && cpu.optInt("speedMhz") > 0) processing.addView(ui.infoRow("Frequenza", cpu.optInt("speedMhz") + " MHz"));
        if (cpu != null) processing.addView(ui.infoRow("Utilizzo CPU", cpu.optInt("percent") + "%"));
        // Profilo "PC occupato": quando un altro programma satura la CPU, NexusNXS gli lascia spazio.
        processing.addView(ui.infoRow("Profilo PC", Formats.hostProfile(snapshot)));
        // Dalla memoria condivisa di HWiNFO, se è aperto: Windows da solo non la espone per i Ryzen.
        if (activity != null && activity.optInt("cpuTemperatureC", 0) > 0) processing.addView(ui.infoRow("Temperatura CPU", activity.optInt("cpuTemperatureC") + " °C"));
        // Regolatori di tensione e alimentatore: solo se HWiNFO li espone su questa scheda.
        if (activity != null && activity.optInt("vrmTemperatureC", 0) > 0) processing.addView(ui.infoRow("Temperatura VRM", activity.optInt("vrmTemperatureC") + " °C"));
        if (activity != null && activity.optInt("psuTemperatureC", 0) > 0) processing.addView(ui.infoRow("Temperatura alimentatore", activity.optInt("psuTemperatureC") + " °C"));
        processing.addView(ui.divider());
        JSONArray gpus = snapshot.optJSONArray("gpus");
        if (gpus != null && gpus.length() > 0) {
            for (int index = 0; index < gpus.length(); index++) {
                JSONObject item = gpus.optJSONObject(index);
                if (item == null) continue;
                String suffix = item.optLong("memoryBytes") > 0 ? " · " + formatBytes(item.optLong("memoryBytes")) : "";
                processing.addView(ui.infoRow("GPU " + (index + 1), item.optString("name", "GPU") + suffix));
                if (!item.optString("driverVersion").isEmpty()) processing.addView(ui.infoRow("Driver GPU " + (index + 1), item.optString("driverVersion")));
            }
        } else {
            processing.addView(ui.infoRow("GPU", gpu != null && gpu.optBoolean("available") ? gpu.optString("name", "Disponibile") : "Non rilevata"));
        }
        if (activity != null) processing.addView(ui.infoRow("Utilizzo GPU", activity.optInt("gpuPercent") + "%"));
        // Solo se il driver la espone: la riga non compare con un valore inventato.
        if (activity != null && activity.optInt("gpuTemperatureC", 0) > 0) processing.addView(ui.infoRow("Temperatura GPU", activity.optInt("gpuTemperatureC") + " °C"));

        LinearLayout memoryGroup = group(system, "MEMORIA");
        memoryGroup.addView(ui.infoRow("RAM", memory == null ? "Non rilevata" : formatBytes(memory.optLong("usedBytes")) + " / " + formatBytes(memory.optLong("totalBytes"))));
        if (memory != null) memoryGroup.addView(ui.infoRow("RAM disponibile", formatBytes(memory.optLong("freeBytes"))));
        if (memory != null) memoryGroup.addView(ui.infoRow("Utilizzo RAM", memory.optInt("percent") + "%"));
        if (memory != null) memoryGroup.addView(ui.progress(memory.optInt("percent")));

        LinearLayout network = group(system, "RETE");
        network.addView(ui.infoRow("Rete", Formats.networkSummary(connection)));
        if (connection != null && connection.optJSONArray("addresses") != null) network.addView(ui.infoRow("Indirizzi locali", Formats.join(connection.optJSONArray("addresses"))));
        if (activity != null) network.addView(ui.infoRow("Traffico rete", formatRate(activity.optLong("networkBytesPerSecond"))));
        network.addView(ui.infoRow("Accensione da rete", wakeSummary(snapshot.optJSONObject("wake"))));

        JSONArray disks = snapshot.optJSONArray("storage");
        JSONArray physicalDisks = snapshot.optJSONArray("physicalDisks");
        boolean hasDisks = disks != null && disks.length() > 0;
        boolean hasPhysical = physicalDisks != null && physicalDisks.length() > 0;
        if (hasDisks || hasPhysical || activity != null) {
            LinearLayout storage = group(system, "ARCHIVIAZIONE");
            if (hasDisks) for (int index = 0; index < disks.length(); index++) {
                JSONObject disk = disks.optJSONObject(index);
                if (disk == null) continue;
                boolean low = diskLow(disk.optLong("freeBytes"), disk.optLong("totalBytes"));
                LinearLayout row = ui.infoRow("Unità " + disk.optString("name"), formatBytes(disk.optLong("freeBytes")) + " liberi / " + formatBytes(disk.optLong("totalBytes")) + (low ? " · quasi piena" : ""));
                // Stessa soglia dell'avviso del server: testo e colore, mai solo colore.
                if (low) {
                    android.view.View value = row.findViewWithTag("value:Unità " + disk.optString("name"));
                    if (value instanceof TextView) ((TextView) value).setTextColor(NexusUi.DANGER_TEXT);
                }
                storage.addView(row);
            }
            if (activity != null) storage.addView(ui.infoRow("Attività dischi", activity.optInt("diskPercent") + "%"));
            // Pulizia settimanale dei log del server: spazio occupato e data dell'ultimo giro.
            JSONObject logs = snapshot.optJSONObject("logs");
            if (logs != null && logs.optLong("lastRunAt") > 0) storage.addView(ui.infoRow("Log del server", logsSummary(logs)));
            if (hasPhysical) {
                storage.addView(ui.divider());
                for (int index = 0; index < physicalDisks.length(); index++) {
                    JSONObject disk = physicalDisks.optJSONObject(index);
                    if (disk == null) continue;
                    String temperature = disk.isNull("temperatureCelsius") ? "" : " · " + disk.optInt("temperatureCelsius") + " °C";
                    storage.addView(ui.infoRow("Disco fisico " + (index + 1), disk.optString("name") + " · " + Formats.translateHealth(disk.optString("health")) + temperature));
                }
            }
        }

        JSONObject runtime = snapshot.optJSONObject("runtime");
        if (runtime != null) {
            LinearLayout health = group(system, "RUNTIME AI");
            health.setTag("runtime-health");
            health.addView(ui.infoRow("Salute", runtimeHealth(runtime)));
            health.addView(ui.infoRow("VRAM", runtimeVram(runtime)));
            health.addView(ui.infoRow("Modelli in memoria", runtimeModels(runtime)));
            if (runtime.optJSONObject("storage") != null) health.addView(ui.infoRow("Archivio modelli", modelStorage(runtime)));
            if (runtime.optJSONObject("securityExceptions") != null) health.addView(ui.infoRow("Eccezioni sicurezza", securityExceptions(runtime)));
            styleRuntimeWarning(health, runtime);
        }

        if (performance != null && performance.optInt("samples") > 0) {
            LinearLayout ai = group(system, "PRESTAZIONI AI");
            ai.addView(ui.infoRow("Richieste AI misurate", String.valueOf(performance.optInt("samples"))));
            ai.addView(ui.infoRow("Preparazione P95", performance.optInt("prepareP95Ms") + " ms"));
            ai.addView(ui.infoRow("Primo output P95", performance.optInt("firstTokenP95Ms") + " ms"));
            ai.addView(ui.infoRow("Inferenza P95", performance.optInt("inferenceP95Ms") + " ms"));
            ai.addView(ui.infoRow("Verifica P95", performance.optInt("verifyP95Ms") + " ms"));
        }

        LinearLayout security = group(system, "SICUREZZA");
        appendSecurityOverview(security, lastSecuritySummary);

        LinearLayout openSource = group(system, "OPEN SOURCE");
        openSource.setTag("open-source");
        openSource.addView(ui.infoRow("Licenza", PROJECT_LICENSE));
        openSource.addView(ui.infoRow("Componenti inclusi", THIRD_PARTY_SUMMARY));
        openSource.addView(openLink("Codice sorgente", "browser", SOURCE_URL));
        openSource.addView(openLink("Licenze di terze parti", "note", NOTICES_URL));
    }

    /** «20 dic, 21:03»: quando si è spento (o, se ignoto, quando si è riacceso). */
    static String powerWhen(JSONObject entry) {
        long at = entry.optLong("offAt") > 0 ? entry.optLong("offAt") : entry.optLong("onAt");
        return Formats.day(at) + ", " + Formats.clock(at);
    }

    /** «Spento 7 min 05 s · da Control» oppure «Riavviato · fuori da Control». */
    static String powerSummary(JSONObject entry) {
        String cause = entry.optString("cause");
        boolean restart = "control-restart".equals(cause);
        long offline = entry.optLong("offlineMs");
        String what = restart ? "Riavviato" : "Spento";
        String span = offline > 0 ? " " + PcPower.span(offline) : "";
        String who = cause.startsWith("control-") ? "da Control" : "fuori da Control";
        return what + span + " · " + who + ", riacceso alle " + Formats.clock(entry.optLong("onAt"));
    }

    /** «Acceso negli ultimi 30 giorni» oppure, con un registro più giovane, il periodo davvero coperto. */
    static String availabilityLabel(JSONObject availability) {
        long window = availability.optLong("windowMs");
        int days = availability.optInt("days", 30);
        long coveredDays = window / 86_400_000L;
        if (coveredDays >= days) return "Acceso negli ultimi " + days + " giorni";
        if (coveredDays > 1) return "Acceso negli ultimi " + coveredDays + " giorni";
        if (coveredDays == 1) return "Acceso nell'ultimo giorno";
        long hours = Math.max(1, window / 3_600_000L);
        return hours == 1 ? "Acceso nell'ultima ora" : "Acceso nelle ultime " + hours + " ore";
    }

    /** «99,2% · spento 5 h 10 min». */
    static String availabilitySummary(JSONObject availability) {
        String percent = String.format(Locale.ITALY, "%.1f%%", availability.optDouble("percent")).replace(",0%", "%");
        long offline = availability.optLong("offlineMs");
        return offline > 0 ? percent + " · spento " + PcPower.span(offline) : percent + " · mai spento";
    }

    /**
     * Wake-on-LAN visto da Windows: scheda cablata, pacchetto magico, risveglio da spento e permesso di
     * riattivare il PC. Il BIOS non si legge da Windows: resta l'unica cosa da verificare a mano.
     */
    static String wakeSummary(JSONObject wake) {
        if (wake == null) return "Solo via cavo di rete";
        if (wake.has("magicPacket") && !wake.isNull("magicPacket") && !wake.optBoolean("magicPacket")) return "Pacchetto magico spento nella scheda";
        if (wake.has("armed") && !wake.isNull("armed") && !wake.optBoolean("armed")) return "Windows non lascia svegliare il PC";
        if (wake.has("afterShutdown") && !wake.isNull("afterShutdown") && !wake.optBoolean("afterShutdown")) return "Solo dalla sospensione, non da spento";
        return "Pronta in Windows · " + wake.optString("label", "Ethernet");
    }

    /** Come `disk-space-watch.js`: meno di 10 GB, oppure meno del 10% e meno di 100 GB; unità sotto i 16 GB escluse. */
    static boolean diskLow(long freeBytes, long totalBytes) {
        long gb = 1024L * 1024L * 1024L;
        if (totalBytes < 16 * gb) return false;
        return freeBytes < 10 * gb || (freeBytes * 100.0 / totalBytes < 10 && freeBytes < 100 * gb);
    }

    /** «4,2 MB · pulizia 21 dic» (più lo spazio liberato, se l'ultimo giro ha tolto qualcosa). */
    static String logsSummary(JSONObject logs) {
        String text = formatBytes(logs.optLong("totalBytes")) + " · pulizia " + Formats.day(logs.optLong("lastRunAt"));
        long freed = logs.optLong("freedBytes");
        return freed > 0 ? text + " · liberati " + formatBytes(freed) : text;
    }

    /** «GPU al 96% per 5 min»: risorsa, picco e durata dell'ultimo carico alto. */
    static String loadSummary(JSONObject alert) {
        return alert.optString("label", "Risorsa") + " al " + alert.optInt("percent") + "% per " + Math.max(1, alert.optInt("minutes", 5)) + " min";
    }

    static final String SOURCE_URL = "https://github.com/lapob/nexus-ai";
    static final String NOTICES_URL = SOURCE_URL + "/blob/main/THIRD_PARTY_NOTICES.md";
    static final String PROJECT_LICENSE = "AGPL-3.0 · software libero";
    static final String THIRD_PARTY_SUMMARY = "Inter (OFL-1.1) · Material Symbols e AndroidX (Apache-2.0)";

    /** Pulsante che apre un indirizzo HTTPS nel browser; senza browser resta un avviso, mai un crash. */
    private android.widget.Button openLink(String label, String glyph, String url) {
        android.widget.Button button = ui.action(label, glyph, android.graphics.Color.rgb(150, 220, 218), false, false);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(8);
        button.setLayoutParams(params);
        button.setOnClickListener(view -> {
            try {
                view.getContext().startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url))
                        .addCategory(android.content.Intent.CATEGORY_BROWSABLE));
            } catch (android.content.ActivityNotFoundException missing) {
                android.widget.Toast.makeText(view.getContext(), "Nessun browser disponibile: " + url, android.widget.Toast.LENGTH_LONG).show();
            }
        });
        return button;
    }

    /** Titoletto e scheda di un gruppo tecnico; restituisce la scheda da riempire. */
    private LinearLayout group(LinearLayout system, String title) {
        TextView heading = ui.eyebrow(title);
        heading.setPadding(0, ui.dp(system.getChildCount() == 0 ? 16 : 20), 0, ui.dp(9));
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        system.addView(heading);
        LinearLayout card = ui.card();
        system.addView(card, new LinearLayout.LayoutParams(-1, -2));
        return card;
    }

    void update(JSONObject snapshot) {
        JSONObject memory = snapshot.optJSONObject("memory");
        dashboard.setTaggedText("value:RAM", formatBytes(memory == null ? 0 : memory.optLong("usedBytes")) + " / " + formatBytes(memory == null ? 0 : memory.optLong("totalBytes")));
        dashboard.setTaggedText("value:RAM disponibile", formatBytes(memory == null ? 0 : memory.optLong("freeBytes")));
        dashboard.setTaggedText("value:Utilizzo RAM", percent(snapshot, "memory", "percent") + "%");
        dashboard.setTaggedText("value:Utilizzo CPU", percent(snapshot, "cpu", "percent") + "%");
        dashboard.setTaggedText("value:Profilo PC", Formats.hostProfile(snapshot));
        JSONObject activity = snapshot.optJSONObject("activity");
        if (activity != null) {
            dashboard.setTaggedText("value:Utilizzo GPU", activity.optInt("gpuPercent") + "%");
            if (activity.optInt("gpuTemperatureC", 0) > 0) dashboard.setTaggedText("value:Temperatura GPU", activity.optInt("gpuTemperatureC") + " °C");
            if (activity.optInt("cpuTemperatureC", 0) > 0) dashboard.setTaggedText("value:Temperatura CPU", activity.optInt("cpuTemperatureC") + " °C");
            if (activity.optInt("vrmTemperatureC", 0) > 0) dashboard.setTaggedText("value:Temperatura VRM", activity.optInt("vrmTemperatureC") + " °C");
            if (activity.optInt("psuTemperatureC", 0) > 0) dashboard.setTaggedText("value:Temperatura alimentatore", activity.optInt("psuTemperatureC") + " °C");
            dashboard.setTaggedText("value:Attività dischi", activity.optInt("diskPercent") + "%");
            dashboard.setTaggedText("value:Traffico rete", formatRate(activity.optLong("networkBytesPerSecond")));
        }
        dashboard.setTaggedText("value:Tempo di attività", formatUptime(snapshot.optLong("uptimeSeconds")));
        JSONObject performance = snapshot.optJSONObject("performance");
        if (performance != null && performance.optInt("samples") > 0) {
            dashboard.setTaggedText("value:Richieste AI misurate", String.valueOf(performance.optInt("samples")));
            dashboard.setTaggedText("value:Preparazione P95", performance.optInt("prepareP95Ms") + " ms");
            dashboard.setTaggedText("value:Primo output P95", performance.optInt("firstTokenP95Ms") + " ms");
            dashboard.setTaggedText("value:Inferenza P95", performance.optInt("inferenceP95Ms") + " ms");
            dashboard.setTaggedText("value:Verifica P95", performance.optInt("verifyP95Ms") + " ms");
        }
        dashboard.setTaggedText("value:Rete", Formats.networkSummary(snapshot.optJSONObject("network")));
        JSONObject runtime = snapshot.optJSONObject("runtime");
        if (runtime != null) {
            dashboard.setTaggedText("value:Salute", runtimeHealth(runtime));
            dashboard.setTaggedText("value:VRAM", runtimeVram(runtime));
            dashboard.setTaggedText("value:Modelli in memoria", runtimeModels(runtime));
            if (runtime.optJSONObject("storage") != null) dashboard.setTaggedText("value:Archivio modelli", modelStorage(runtime));
            if (runtime.optJSONObject("securityExceptions") != null) dashboard.setTaggedText("value:Eccezioni sicurezza", securityExceptions(runtime));
            android.view.View card = dashboard.findTagged("runtime-health");
            if (card instanceof LinearLayout) styleRuntimeWarning((LinearLayout) card, runtime);
        }
    }

    // #region Salute del runtime AI

    /** Fase del runtime e conteggi delle ultime 24 ore; mai prompt, percorsi o indirizzi. */
    static String runtimeHealth(JSONObject runtime) {
        String phase = runtime.optString("phase");
        String label = "ready".equals(phase) ? "Pronto" : "warming".equals(phase) ? "In preparazione"
            : "paused".equals(phase) ? "In pausa" : "Non pronto";
        JSONObject day = runtime.optJSONObject("last24h");
        if (day == null) return label;
        int slow = Math.max(0, day.optInt("slow"));
        int recovered = Math.max(0, day.optInt("recovered"));
        StringBuilder text = new StringBuilder(label).append(" · 24 h: ")
                .append(slow).append(slow == 1 ? " rallentamento, " : " rallentamenti, ")
                .append(recovered).append(recovered == 1 ? " recupero" : " recuperi");
        int blocked = Math.max(0, day.optInt("blocked"));
        int failed = Math.max(0, day.optInt("recoveryFailed"));
        if (blocked > 0 || failed > 0) {
            text.append(" · attenzione:");
            if (blocked > 0) text.append(' ').append(blocked).append(blocked == 1 ? " blocco" : " blocchi");
            if (blocked > 0 && failed > 0) text.append(',');
            if (failed > 0) text.append(' ').append(failed).append(failed == 1 ? " recupero fallito" : " recuperi falliti");
        }
        return text.toString();
    }

    static boolean runtimeWarning(JSONObject runtime) {
        JSONObject day = runtime.optJSONObject("last24h");
        JSONObject storage = runtime.optJSONObject("storage");
        // Copia portatile indietro: staccando il disco veloce mancherebbero dei modelli.
        boolean mirrorBehind = storage != null && "fast".equals(storage.optString("chat")) && !storage.optBoolean("portableInSync", true);
        return mirrorBehind || securityExceptionWarning(runtime) || (day != null && (day.optInt("blocked") > 0 || day.optInt("recoveryFailed") > 0));
    }

    /** Eccezione di sicurezza del runtime in scadenza, scaduta o policy illeggibile: il gate sta per fermare la chat. */
    static boolean securityExceptionWarning(JSONObject runtime) {
        JSONObject exceptions = runtime.optJSONObject("securityExceptions");
        if (exceptions == null) return false;
        String state = exceptions.optString("state");
        return "expiring".equals(state) || "expired".equals(state) || "invalid".equals(state);
    }

    /** Stato delle eccezioni revisionate del runtime: conteggi e giorni, mai advisory o binari. */
    static String securityExceptions(JSONObject runtime) {
        JSONObject exceptions = runtime.optJSONObject("securityExceptions");
        if (exceptions == null) return "Non disponibile";
        String state = exceptions.optString("state");
        int days = exceptions.isNull("daysLeft") ? -1 : Math.max(0, exceptions.optInt("daysLeft"));
        String when = days == 0 ? "oggi" : days == 1 ? "domani" : "tra " + days + " giorni";
        switch (state) {
            case "none": return "Nessuna · runtime senza deroghe";
            case "ok": return "Scade " + when;
            case "expiring": return "Attenzione: scade " + when + " · aggiorna Ollama (npm run prepare:ollama)";
            case "expired": return "Attenzione: scaduta · il gate blocca il runtime finché non aggiorni Ollama";
            default: return "Attenzione: policy illeggibile · il gate rifiuta il runtime";
        }
    }

    /** Da quale disco girano chat e immagini e se la riserva portatile è completa; mai percorsi. */
    static String modelStorage(JSONObject runtime) {
        JSONObject storage = runtime.optJSONObject("storage");
        if (storage == null) return "Non disponibile";
        String chat = storage.optString("chat");
        String images = storage.optString("images");
        String text;
        if ("fast".equals(chat) && "fast".equals(images)) text = "Disco veloce per chat e immagini";
        else text = "Chat: " + storageLabel(chat) + " · Immagini: " + ("unknown".equals(images) ? "non attive" : storageLabel(images));
        if (!"fast".equals(chat)) return text;
        int missing = Math.max(0, storage.optInt("missingModels"));
        if (storage.optBoolean("portableInSync")) return text + " · riserva allineata";
        return text + " · riserva indietro" + (missing > 0 ? " di " + missing + (missing == 1 ? " modello" : " modelli") : "") + ": npm run models:mirror";
    }

    private static String storageLabel(String value) {
        return "fast".equals(value) ? "disco veloce" : "portable".equals(value) ? "copia portatile" : "non nota";
    }

    static String runtimeVram(JSONObject runtime) {
        if (!runtime.has("vramBytes")) return "Non disponibile";
        if (runtime.has("reachable") && !runtime.optBoolean("reachable")) return "Runtime non raggiungibile";
        JSONArray models = runtime.optJSONArray("models");
        int count = models == null ? 0 : models.length();
        if (count == 0) return "Libera · nessun modello caricato";
        return formatBytes(runtime.optLong("vramBytes")) + " · " + count + (count == 1 ? " modello" : " modelli");
    }

    static String runtimeModels(JSONObject runtime) {
        JSONArray models = runtime.optJSONArray("models");
        if (models == null || models.length() == 0) return "Nessuno";
        StringBuilder names = new StringBuilder();
        for (int index = 0; index < models.length(); index++) {
            JSONObject model = models.optJSONObject(index);
            String name = model == null ? "" : model.optString("name");
            if (name.isEmpty()) continue;
            if (names.length() > 0) names.append(", ");
            names.append(name);
        }
        return names.length() == 0 ? "Nessuno" : names.toString();
    }

    /** L'avviso resta testuale ("attenzione: …") e in più cambia colore, mai solo colore. */
    private void styleRuntimeWarning(LinearLayout card, JSONObject runtime) {
        android.view.View value = card.findViewWithTag("value:Salute");
        if (value instanceof TextView) ((TextView) value).setTextColor(runtimeWarning(runtime) ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
        android.view.View exceptions = card.findViewWithTag("value:Eccezioni sicurezza");
        if (exceptions instanceof TextView) ((TextView) exceptions).setTextColor(securityExceptionWarning(runtime) ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
    }

    // #endregion

    // #region Sicurezza nel pannello tecnico

    /** Mantiene i segnali di sicurezza nel pannello tecnico, senza una pagina duplicata. */
    private void appendSecurityOverview(LinearLayout target, JSONObject summary) {
        target.addView(ui.infoRow("Protezione", securityProtection(summary)));
        target.addView(ui.infoRow("Dispositivi autorizzati", securityDeviceCount(summary)));
        target.addView(ui.infoRow("Avvisi 24 ore", securityWarningCount(summary)));
        target.addView(ui.infoRow("Ultimo evento", latestSecurityEvent(summary)));
        target.addView(ui.infoRow("Registro locale", securityRegister(summary)));
        LinearLayout devices = new LinearLayout(ui.context());
        devices.setOrientation(LinearLayout.VERTICAL);
        devices.setTag("security-devices");
        target.addView(devices, new LinearLayout.LayoutParams(-1, -2));
        renderDevices(devices, summary);
    }

    void updateSecurityOverview(JSONObject summary) {
        dashboard.setTaggedText("value:Protezione", securityProtection(summary));
        dashboard.setTaggedText("value:Dispositivi autorizzati", securityDeviceCount(summary));
        dashboard.setTaggedText("value:Avvisi 24 ore", securityWarningCount(summary));
        dashboard.setTaggedText("value:Ultimo evento", latestSecurityEvent(summary));
        dashboard.setTaggedText("value:Registro locale", securityRegister(summary));
        android.view.View devices = dashboard.findTagged("security-devices");
        if (devices instanceof LinearLayout) renderDevices((LinearLayout) devices, summary);
    }

    // Revoca in due tocchi: il primo arma il pulsante per 4 s, il secondo chiede sblocco e firma.
    private String armedDeviceId = "";
    private String revokingDeviceId = "";
    private String devicesSignature = "";

    /**
     * Dispositivi autorizzati: nome leggibile, ultimo accesso e «Revoca» (o «Scollega» per questo
     * telefono). Si ridisegna solo se l'elenco o lo stato dei pulsanti cambia, così lo scorrimento non salta.
     */
    private JSONObject securitySummary;

    private void renderDevices(LinearLayout container, JSONObject summary) {
        if (summary != null) securitySummary = summary;
        JSONArray devices = summary == null ? null : summary.optJSONArray("devices");
        String current = summary == null ? "" : summary.optString("currentDeviceId");
        // Il dispositivo in revoca non è più nell'elenco (revocato, o questo telefono riassociato): pulsanti di nuovo attivi.
        if (!revokingDeviceId.isEmpty() && devices != null && !devices.toString().contains("\"" + revokingDeviceId + "\"")) revokingDeviceId = "";
        StringBuilder signature = new StringBuilder(armedDeviceId).append('|').append(revokingDeviceId).append('|').append(current);
        for (int index = 0; devices != null && index < devices.length(); index++) {
            JSONObject entry = devices.optJSONObject(index);
            if (entry != null) signature.append('|').append(entry.optString("id")).append(':').append(entry.optLong("lastSeenAt") / 60_000L);
        }
        if (signature.toString().equals(devicesSignature) && container.getChildCount() > 0) return;
        devicesSignature = signature.toString();
        container.removeAllViews();
        if (devices == null || devices.length() == 0) return;
        container.addView(ui.divider());
        java.util.List<JSONObject> ordered = new java.util.ArrayList<>();
        for (int index = 0; index < devices.length(); index++) if (devices.optJSONObject(index) != null) ordered.add(devices.optJSONObject(index));
        // Questo dispositivo in cima, poi dal più recente.
        java.util.Collections.sort(ordered, (a, b) -> {
            boolean aSelf = a.optString("id").equals(current), bSelf = b.optString("id").equals(current);
            if (aSelf != bSelf) return aSelf ? -1 : 1;
            return Long.compare(b.optLong("lastSeenAt"), a.optLong("lastSeenAt"));
        });
        for (JSONObject entry : ordered) container.addView(deviceRow(entry, entry.optString("id").equals(current)));
    }

    private LinearLayout deviceRow(JSONObject entry, boolean self) {
        String id = entry.optString("id");
        String name = deviceName(entry.optString("name"));
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(android.view.Gravity.CENTER_VERTICAL);
        row.setPadding(0, ui.dp(10), 0, 0);
        LinearLayout text = new LinearLayout(ui.context());
        text.setOrientation(LinearLayout.VERTICAL);
        text.addView(ui.bold(ui.text(self ? name + " · questo" : name, 14, NexusUi.TEXT)));
        text.addView(ui.text(deviceSeen(entry, self), 12, NexusUi.MUTED));
        row.addView(text, new LinearLayout.LayoutParams(0, -2, 1));
        boolean armed = id.equals(armedDeviceId);
        boolean busy = id.equals(revokingDeviceId);
        String label = busy ? "…" : armed ? (self ? "Conferma" : "Conferma revoca") : (self ? "Scollega" : "Revoca");
        android.widget.Button action = ui.button(label, false, armed || busy);
        action.setTag("device-revoke:" + id);
        action.setEnabled(revokingDeviceId.isEmpty());
        action.setContentDescription(armed ? "Tocca di nuovo per " + (self ? "scollegare questo dispositivo" : "revocare " + name)
            : (self ? "Scollega questo dispositivo dal server" : "Revoca l'accesso di " + name));
        action.setOnClickListener(v -> {
            if (!armed) {
                armedDeviceId = id;
                rerenderDevices();
                v.postDelayed(() -> { if (id.equals(armedDeviceId)) { armedDeviceId = ""; rerenderDevices(); } }, 4_000);
                return;
            }
            armedDeviceId = "";
            revokingDeviceId = id;
            rerenderDevices();
            dashboard.revokeDevice(id, self, name, () -> { revokingDeviceId = ""; rerenderDevices(); });
        });
        row.addView(action, new LinearLayout.LayoutParams(-2, -2));
        return row;
    }

    private void rerenderDevices() {
        devicesSignature = "";
        android.view.View devices = dashboard.findTagged("security-devices");
        if (devices instanceof LinearLayout) renderDevices((LinearLayout) devices, securitySummary);
    }

    /** Dopo una revoca: l'elenco aggiornato arriva dalla risposta del server, senza attendere il prossimo giro. */
    void deviceRevoked(JSONObject summary) {
        revokingDeviceId = "";
        if (summary != null && summary.optJSONArray("devices") != null) {
            try { if (securitySummary != null) summary.put("currentDeviceId", securitySummary.optString("currentDeviceId")); } catch (Exception ignored) { }
            updateSecurityOverview(summary);
        } else rerenderDevices();
    }

    /** Il modello Android grezzo diventa un nome comprensibile (gli emulatori di prova si riconoscono subito). */
    static String deviceName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (name.isEmpty()) return "Dispositivo";
        if (name.startsWith("sdk_gphone") || name.startsWith("sdk_") || name.contains("emulator")) return "Emulatore Android";
        if (name.matches("SM-S93\\d.*")) return "Galaxy S25 (" + name + ")";
        if (name.matches("SM-[A-Z]\\d+.*")) return "Samsung " + name;
        return name;
    }

    static String deviceSeen(JSONObject entry, boolean self) {
        long seen = entry.optLong("lastSeenAt");
        long created = entry.optLong("createdAt");
        String when = self ? "in uso ora" : seen > 0 ? "ultimo accesso " + Formats.day(seen) + " " + Formats.clock(seen) : "mai collegato";
        return created > 0 ? when + " · associato " + Formats.day(created) : when;
    }

    /**
     * «Richiede attenzione» solo per eventi critici veri (accessi negati, firme rifiutate, …). Spegni/Riavvia PC
     * firmati da un dispositivo autorizzato restano critici nel registro (avvisano gli altri dispositivi), ma qui
     * non fanno scattare l'allarme: prima ogni spegnimento da Control lasciava «Richiede attenzione» per 24 ore.
     */
    static String securityProtection(JSONObject summary) {
        if (summary == null) return "Verifica in corso";
        if (!summary.optBoolean("integrity", false)) return "Richiede attenzione";
        if ("critical".equals(summary.optString("status")) && unexpectedCritical(summary)) return "Richiede attenzione";
        // Gli avvisi (non critici) hanno la loro riga «Avvisi 24 ore» subito sotto.
        return "Protetta";
    }

    /** true se nelle ultime 24 ore c'è un evento critico diverso da un comando di alimentazione firmato. */
    static boolean unexpectedCritical(JSONObject summary) {
        JSONArray events = summary.optJSONArray("events");
        JSONObject counts = summary.optJSONObject("counts");
        if (events == null) return true;
        long since = System.currentTimeMillis() - 86_400_000L;
        int confirmedPower = 0, seenCritical = 0;
        for (int index = 0; index < events.length(); index++) {
            JSONObject event = events.optJSONObject(index);
            if (event == null || event.optLong("at") < since || !"critical".equals(event.optString("severity"))) continue;
            seenCritical++;
            if ("power.executed".equals(event.optString("type")) && !event.optString("deviceId").isEmpty()) confirmedPower++;
            else return true;
        }
        // L'elenco porta solo gli ultimi 80 eventi: se i critici del giorno sono di più, prudenza.
        return counts != null && counts.optInt("critical") > seenCritical || confirmedPower == 0;
    }

    private String securityDeviceCount(JSONObject summary) {
        JSONArray devices = summary == null ? null : summary.optJSONArray("devices");
        return devices == null ? "—" : String.valueOf(devices.length());
    }

    private String securityWarningCount(JSONObject summary) {
        JSONObject counts = summary == null ? null : summary.optJSONObject("counts");
        return counts == null ? "—" : String.valueOf(counts.optInt("warnings"));
    }

    private String securityRegister(JSONObject summary) {
        if (summary == null) return "Verifica in corso";
        return (summary.optBoolean("integrity", false) ? "Integro" : "Da verificare") + " · " + summary.optInt("retentionDays", 30) + " giorni";
    }

    private String latestSecurityEvent(JSONObject summary) {
        JSONArray events = summary == null ? null : summary.optJSONArray("events");
        JSONObject event = events == null ? null : events.optJSONObject(0);
        if (event == null) return "Nessuna anomalia";
        return securityEventLabel(event.optString("type")) + " · " + formatUpdated(event.optLong("at"));
    }

    private String securityEventLabel(String type) {
        switch (type) {
            case "device.paired": return "Dispositivo associato";
            case "device.revoked": return "Accesso revocato";
            case "pairing.failed": return "Associazione rifiutata";
            case "pairing.revoked": return "Codice di associazione annullato";
            case "authentication.denied": return "Accesso rifiutato";
            case "request.rate_limited": return "Traffico limitato";
            case "console.bootstrap.denied": return "Console bloccata";
            case "power.executed": return "Comando di alimentazione";
            case "power.aborted": return "Spegnimento annullato";
            case "power.idle-expired": return "Attesa dell'AI scaduta";
            case "guest.bootstrap.blocked": return "Sessione pubblica limitata";
            default: return "Attività NexusNXS";
        }
    }

    // #endregion
}
