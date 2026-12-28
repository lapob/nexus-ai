package local.nexus.console;

import static local.nexus.console.Formats.formatBytes;
import static local.nexus.console.Formats.formatUpdated;

import local.nexus.console.ui.TopicBoard;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Sistema: una tavola di riquadri, uno per argomento, che si aprono sul posto. Prima il PC pezzo per pezzo
 * ({@link HardwarePanel}), poi corrente, accensioni, motore AI e sicurezza.
 * Ogni riga viva è dichiarata una volta sola in {@link LiveRows}: stesso testo alla costruzione e a ogni secondo.
 */
final class SystemSection {
    private final DashboardScreen dashboard;
    private final NexusUi ui;
    private final LiveRows rows;
    private final HardwarePanel hardware;
    private final ResourcePanel resources;

    SystemSection(DashboardScreen dashboard, NexusUi ui, ResourcePanel resources) {
        this.resources = resources;
        this.dashboard = dashboard;
        this.ui = ui;
        rows = new LiveRows(ui);
        hardware = new HardwarePanel(ui, rows);
    }

    void build(LinearLayout system, JSONObject snapshot, JSONObject lastSecuritySummary) {
        rows.clear();
        JSONObject loadAlert = snapshot.optJSONObject("loadAlert");
        if (loadAlert != null) {
            LinearLayout load = ui.group(system, "Carico alto");
            load.setTag("load-alert");
            load.addView(ui.infoRow("Risorsa", loadSummary(loadAlert)));
            load.addView(ui.infoRow("Processo più pesante", loadAlert.optString("process").isEmpty() ? "Non rilevato" : loadAlert.optString("process")));
            load.addView(ui.infoRow("Rilevato", formatUpdated(loadAlert.optLong("at"))));
            load.addView(ui.infoRow("Cosa fare", "Chiudi l'app da App o attendi la fine del lavoro"));
        }

        TopicBoard board = new TopicBoard(ui, "system");
        system.addView(board, new LinearLayout.LayoutParams(-1, -2));
        hardware.build((title, label, glyph, feed) -> topic(board, title, label, glyph, feed).card(), snapshot);
        resources.attachEnergy(topic(board, "Corrente", "Corrente", "power", (topic, s) -> {
            JSONObject energy = s.optJSONObject("energy");
            // Un server senza registro della corrente non lascia un riquadro vuoto.
            topic.present(energy != null);
            if (energy != null) topic.say(energy.optInt("watts") > 0 ? energy.optInt("watts") + " W" : "", "");
        }));
        // Ultimi spegnimenti del PC, dal registro del server: quando, quanto è rimasto spento e se l'ha chiesto Control.
        JSONObject power = snapshot.optJSONObject("power");
        JSONArray powerHistory = power == null ? null : power.optJSONArray("history");
        JSONObject availability = power == null ? null : power.optJSONObject("availability");
        if ((powerHistory != null && powerHistory.length() > 0) || availability != null) {
            LinearLayout boots = topic(board, "Accensioni del PC", "Accensioni", "timer", (topic, s) -> {
                if (availability == null) return;
                topic.level((int) Math.round(availability.optDouble("percent")), 101);
                topic.say(String.format(Locale.ITALIAN, "%.0f%%", availability.optDouble("percent")), "");
            }).card();
            boots.setTag("power-history");
            // Disponibilità del mese: quota di tempo acceso, solo sul periodo davvero coperto dal registro.
            if (availability != null) boots.addView(ui.infoRow(availabilityLabel(availability), availabilitySummary(availability)));
            LinearLayout list = availability != null && powerHistory != null && powerHistory.length() > 0 ? rows.details(boots, "accensioni") : boots;
            if (powerHistory != null) for (int index = 0; index < powerHistory.length(); index++) {
                JSONObject entry = powerHistory.optJSONObject(index);
                if (entry != null) list.addView(ui.infoRow(powerWhen(entry), powerSummary(entry)));
            }
        }

        JSONObject runtime = snapshot.optJSONObject("runtime");
        if (runtime != null) {
            LinearLayout health = topic(board, "Motore AI", "Motore AI", "nexus", (topic, s) -> {
                JSONObject engine = runtime(s);
                boolean warning = runtimeWarning(engine);
                // Motore spento da chi usa Control: niente da dire, finché non c'è un avviso.
                topic.present(!"paused".equals(engine.optString("phase")) || warning);
                topic.light(warning ? NexusUi.DANGER : NexusUi.ACCENT, warning ? "da controllare" : "a posto");
                topic.say(engine.optLong("vramBytes") > 0 ? formatBytes(engine.optLong("vramBytes")) : "", "");
            }).card();
            health.setTag("runtime-health");
            rows.add(health, "Salute", s -> runtimeHealth(runtime(s)));
            rows.add(health, "VRAM", s -> runtimeVram(runtime(s)));
            rows.add(health, "Modelli in memoria", s -> runtimeModels(runtime(s)));
            LinearLayout more = rows.details(health, "motore AI");
            rows.add(more, "Archivio modelli", s -> runtime(s).optJSONObject("storage") == null ? null : modelStorage(runtime(s)));
            rows.add(more, "Eccezioni sicurezza", s -> runtime(s).optJSONObject("securityExceptions") == null ? null : securityExceptions(runtime(s)));
            // Tempi entro cui arriva il 95% delle risposte.
            rows.add(more, "Richieste misurate", s -> measured(s, "samples", false));
            rows.add(more, "Preparazione", s -> measured(s, "prepareP95Ms", true));
            rows.add(more, "Prima parola", s -> measured(s, "firstTokenP95Ms", true));
            rows.add(more, "Risposta completa", s -> measured(s, "inferenceP95Ms", true));
            rows.add(more, "Verifica", s -> measured(s, "verifyP95Ms", true));
            rows.onRefresh(s -> styleRuntimeWarning(health, runtime(s)));
        }

        guard = topic(board, "Sicurezza", "Sicurezza", "shield", (topic, s) -> { });
        appendSecurityOverview(guard.card(), lastSecuritySummary);
        lightGuard(lastSecuritySummary);
        LinearLayout openSource = topic(board, "Open source", "Open source", "code", (topic, s) -> topic.say("AGPL-3.0", "")).card();
        openSource.setTag("open-source");
        openSource.addView(ui.infoRow("Licenza", PROJECT_LICENSE));
        openSource.addView(ui.infoRow("Componenti inclusi", THIRD_PARTY_SUMMARY));
        LinearLayout links = ui.buttons(openLink("Codice", "browser", SOURCE_URL), openLink("Licenze", "note", NOTICES_URL));
        links.setPadding(0, ui.dp(8), 0, ui.dp(3));
        openSource.addView(links, new LinearLayout.LayoutParams(-1, -2));
        if (loadAlert != null) ((LinearLayout.LayoutParams) board.getLayoutParams()).topMargin = ui.dp(12);
        ui.settleTop(system);
        rows.within(null);
        rows.refresh(snapshot);
    }

    private TopicBoard.Topic guard;

    /** Un riquadro con la sua scheda: il valore resta vivo sempre, le righe solo a scheda aperta. */
    private TopicBoard.Topic topic(TopicBoard board, String title, String label, String glyph, HardwarePanel.Feed feed) {
        TopicBoard.Topic topic = board.add(title, label, glyph);
        rows.within(null);
        rows.onRefresh(s -> feed.with(topic, s));
        rows.within(topic::isOpen);
        topic.whenOpened(rows::again);
        return topic;
    }

    /** Scudo acceso quando è tutto a posto, caldo quando c'è da guardare; accanto, quanti dispositivi possono entrare. */
    private void lightGuard(JSONObject summary) {
        if (guard == null || summary == null) return;
        boolean calm = summary.optBoolean("integrity", false) && alarm(summary, ServerDay.securitySeenAt(ui.context())) == null;
        guard.light(calm ? NexusUi.ACCENT : InboxSection.WARM, calm ? "protetta" : "richiede attenzione");
        JSONArray devices = summary.optJSONArray("devices");
        int count = devices == null ? 0 : devices.length();
        guard.say(count == 0 ? "" : String.valueOf(count), count == 0 ? "" : count == 1 ? "dispositivo" : "dispositivi");
    }
    /** Protezioni di Windows, lette ogni mezz'ora: antivirus, firewall, avvio protetto e ultimo aggiornamento. */
    private void windowsProtection(LinearLayout card, LinearLayout more) {
        rows.add(card, "Antivirus", s -> {
            JSONObject state = protection(s);
            if (state == null || state.isNull("antivirus")) return null;
            if (!state.optBoolean("antivirus") || !state.optBoolean("realTime")) return "Attenzione: protezione spenta";
            return state.optLong("signaturesAt") > 0 ? "Attivo · firme del " + Formats.day(state.optLong("signaturesAt")) : "Attivo";
        });
        rows.add(card, "Windows", s -> protection(s) != null && protection(s).optBoolean("restartPending") ? "Riavvio necessario per finire" : null);
        rows.add(card, "Firewall", s -> toggled(protection(s), "firewall", "Attivo", "Attenzione: non attivo ovunque"));
        rows.add(more, "Avvio protetto", s -> toggled(protection(s), "secureBoot", "Attivo", "Non attivo"));
        rows.add(more, "Aggiornamenti Windows", s -> {
            JSONObject state = protection(s);
            if (state == null) return null;
            return state.optLong("updatedAt") > 0 ? "Ultimo il " + Formats.day(state.optLong("updatedAt")) : null;
        });
    }

    private static JSONObject protection(JSONObject snapshot) { return HardwarePanel.hardware(snapshot).optJSONObject("security"); }

    private static String toggled(JSONObject state, String field, String on, String off) {
        return state == null || state.isNull(field) ? null : state.optBoolean(field) ? on : off;
    }

    static JSONObject runtime(JSONObject snapshot) {
        JSONObject value = snapshot.optJSONObject("runtime");
        return value == null ? new JSONObject() : value;
    }

    /** Un tempo del motore in secondi («entro 1,2 s») o un conteggio; null senza misure. */
    static String measured(JSONObject snapshot, String field, boolean time) {
        JSONObject performance = snapshot.optJSONObject("performance");
        if (performance == null || performance.optInt("samples") <= 0) return null;
        int value = performance.optInt(field);
        if (!time) return String.valueOf(value);
        return value < 100 ? "entro " + value + " ms" : String.format(Locale.ITALIAN, "entro %.1f s", value / 1000d);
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
        return what + span + " · " + who;
    }

    /** «Acceso negli ultimi 30 giorni» oppure, con un registro più giovane, il periodo davvero coperto. */
    static String availabilityLabel(JSONObject availability) {
        long window = availability.optLong("windowMs");
        int days = availability.optInt("days", 30);
        long coveredDays = window / 86_400_000L;
        if (coveredDays >= days) return "Acceso negli ultimi " + days + " giorni";
        // Sotto i tre giorni contano le ore: «nell'ultimo giorno» con 28 ore di spento non tornava.
        if (coveredDays >= 3) return "Acceso negli ultimi " + coveredDays + " giorni";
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
    static final String THIRD_PARTY_SUMMARY = "Geist (OFL-1.1) · Material Symbols e AndroidX (Apache-2.0)";

    /** Pulsante che apre un indirizzo HTTPS nel browser; senza browser resta un avviso, mai un crash. */
    private android.widget.Button openLink(String label, String glyph, String url) {
        android.widget.Button button = ui.action(label, glyph, android.graphics.Color.rgb(150, 220, 218), false, false);
        button.setOnClickListener(view -> {
            try {
                view.getContext().startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url))
                        .addCategory(android.content.Intent.CATEGORY_BROWSABLE));
            } catch (android.content.ActivityNotFoundException missing) {
                Notice.show(view.getContext(), "Nessun browser disponibile: " + url);
            }
        });
        return button;
    }

    void update(JSONObject snapshot) { rows.refresh(snapshot); }

    // #region Salute del runtime AI

    /** Fase del runtime e conteggi delle ultime 24 ore; mai prompt, percorsi o indirizzi. */
    static String runtimeHealth(JSONObject runtime) {
        String phase = runtime.optString("phase");
        String label = "ready".equals(phase) ? "Pronto" : "warming".equals(phase) ? "In accensione"
            : "paused".equals(phase) ? "Spento" : "Non pronto";
        JSONObject day = runtime.optJSONObject("last24h");
        if (day == null) return label;
        int slow = Math.max(0, day.optInt("slow"));
        int recovered = Math.max(0, day.optInt("recovered"));
        StringBuilder text = new StringBuilder(label);
        if (slow > 0 || recovered > 0) text.append(" · 24 h: ")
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
        return securityExceptionWarning(runtime) || (day != null && (day.optInt("blocked") > 0 || day.optInt("recoveryFailed") > 0));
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
            case "expiring": return "Attenzione: scade " + when + " · aggiorna Ollama";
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
        return text + " · riserva indietro" + (missing > 0 ? " di " + missing + (missing == 1 ? " modello" : " modelli") : "");
    }

    private static String storageLabel(String value) {
        return "fast".equals(value) ? "disco veloce" : "portable".equals(value) ? "copia portatile" : "non nota";
    }

    static String runtimeVram(JSONObject runtime) {
        if (!runtime.has("vramBytes")) return "Non disponibile";
        if (runtime.has("reachable") && !runtime.optBoolean("reachable")) return "paused".equals(runtime.optString("phase")) ? "Libera · motore spento" : "Motore non raggiungibile";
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
        LinearLayout more = new LinearLayout(ui.context());
        more.setOrientation(LinearLayout.VERTICAL);
        windowsProtection(target, more);
        more.addView(ui.infoRow("Avvisi 24 ore", securityWarningCount(summary)));
        more.addView(ui.infoRow("Ultimo evento", latestSecurityEvent(summary)));
        more.addView(ui.infoRow("Registro locale", securityRegister(summary)));
        rows.details(target, "sicurezza").addView(more, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout devices = ui.slot(target);
        devices.setTag("security-devices");
        renderDevices(devices, summary);
    }

    void updateSecurityOverview(JSONObject summary) {
        lightGuard(summary);
        dashboard.setTaggedText("value:Protezione", securityProtection(summary));
        dashboard.setTaggedText("value:Avvisi 24 ore", securityWarningCount(summary));
        dashboard.setTaggedText("value:Ultimo evento", latestSecurityEvent(summary));
        dashboard.setTaggedText("value:Registro locale", securityRegister(summary));
        android.view.View devices = dashboard.findTagged("security-devices");
        if (devices instanceof LinearLayout) renderDevices((LinearLayout) devices, summary);
    }

    // Revoca in due tocchi: il primo arma il pulsante per 4 s, il secondo chiede sblocco e firma.
    private String armedDeviceId = "";
    private String revokingDeviceId = "";
    private static final long CODE_MS = 5 * 60_000L;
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
        // Il codice è servito: chi doveva entrare è nell'elenco.
        if (!accessCode.isEmpty() && devices != null && devices.length() > accessDevices) accessCode = "";
        // Il dispositivo in revoca non è più nell'elenco (revocato, o questo telefono riassociato): pulsanti di nuovo attivi.
        if (!revokingDeviceId.isEmpty() && devices != null && !devices.toString().contains("\"" + revokingDeviceId + "\"")) revokingDeviceId = "";
        StringBuilder signature = new StringBuilder(armedDeviceId).append('|').append(revokingDeviceId).append('|').append(current).append('|').append(accessCode).append(accessAsked);
        for (int index = 0; devices != null && index < devices.length(); index++) {
            JSONObject entry = devices.optJSONObject(index);
            if (entry != null) signature.append('|').append(entry.optString("id")).append(':').append(entry.optLong("lastSeenAt") / 60_000L);
        }
        if (signature.toString().equals(devicesSignature) && container.getChildCount() > 0) return;
        // Il dispositivo revocato esce dall'elenco, poi gli altri si richiudono.
        java.util.List<android.view.View> gone = new java.util.ArrayList<>();
        for (int index = 0; devices != null && index < container.getChildCount(); index++) {
            android.view.View row = container.getChildAt(index);
            if (row.getAlpha() == 1f && row.getTag() instanceof String && !devices.toString().contains("\"" + ((String) row.getTag()).substring(7) + "\"")) gone.add(row);
        }
        if (!gone.isEmpty()) {
            // Le righe si tolgono prima di ridisegnare: senza animazioni, o da un'altra pagina, il seguito parte subito
            // e ritrovandole ancora lì richiamerebbe se stesso all'infinito.
            local.nexus.console.ui.Sweep.out(ui, gone, () -> {
                for (android.view.View row : gone) container.removeView(row);
                rerenderDevices();
            });
            return;
        }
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
        if (summary.optBoolean("ownerOnly")) container.addView(accessRow(devices.length()));
    }

    /** Restano se il telefono ruota: il codice è uno e vale pochi minuti. */
    private static String accessCode = "";
    private static long accessUntil;
    private static int accessDevices;
    private boolean accessAsked;

    /** Un pulsante che diventa il codice, con il tempo che gli resta; toccandolo si copia. */
    private android.view.View accessRow(int devices) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setTag("access-code");
        row.setOrientation(LinearLayout.VERTICAL);
        row.setPadding(0, ui.dp(14), 0, 0);
        if (accessCode.isEmpty()) {
            android.widget.Button create = ui.button(accessAsked ? "…" : "Nuovo accesso", false, accessAsked);
            create.setEnabled(!accessAsked);
            create.setContentDescription("Crea un codice per usare la tua AI da un altro browser o computer");
            create.setOnClickListener(view -> {
                accessAsked = true;
                rerenderDevices();
                dashboard.createAccessCode(answer -> {
                    accessAsked = false;
                    accessCode = answer.optString("code");
                    // L'orologio del telefono può non essere quello del PC: conta la durata.
                    accessUntil = android.os.SystemClock.elapsedRealtime() + CODE_MS;
                    accessDevices = devices;
                    rerenderDevices();
                }, () -> { accessAsked = false; rerenderDevices(); });
            });
            row.addView(create, new LinearLayout.LayoutParams(-1, -2));
            return row;
        }
        android.widget.TextView code = ui.bold(ui.text(accessCode, 28, NexusUi.TEXT)), left = ui.text("", 12, NexusUi.MUTED);
        code.setGravity(android.view.Gravity.CENTER);
        code.setLetterSpacing(.12f);
        code.setContentDescription("Codice " + accessCode.replace("-", " ") + ". Tocca per copiarlo");
        code.setOnClickListener(view -> ui.context().getSystemService(android.content.ClipboardManager.class).setPrimaryClip(android.content.ClipData.newPlainText("Codice", accessCode)));
        left.setGravity(android.view.Gravity.CENTER);
        row.addView(code, new LinearLayout.LayoutParams(-1, -2));
        row.addView(left, new LinearLayout.LayoutParams(-1, -2));
        Runnable tick = new Runnable() {
            @Override public void run() {
                long seconds = (accessUntil - android.os.SystemClock.elapsedRealtime()) / 1_000L;
                if (seconds <= 0) { accessCode = ""; if (row.isAttachedToWindow()) rerenderDevices(); return; }
                left.setText(String.format(java.util.Locale.ITALIAN, "%d:%02d", seconds / 60, seconds % 60));
                if (row.isAttachedToWindow() || row.getParent() == null) row.postDelayed(this, 1_000L);
            }
        };
        tick.run();
        return row;
    }

    private LinearLayout deviceRow(JSONObject entry, boolean self) {
        String id = entry.optString("id");
        String name = deviceName(entry.optString("name"));
        LinearLayout row = new LinearLayout(ui.context());
        row.setTag("device:" + id);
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
        action.setPadding(ui.dp(16), ui.dp(8), ui.dp(16), ui.dp(8));
        action.setEnabled(revokingDeviceId.isEmpty());
        action.setContentDescription(armed ? "Tocca di nuovo per " + (self ? "scollegare questo dispositivo" : "revocare " + name)
            : (self ? "Scollega questo dispositivo dal server" : "Revoca l'accesso di " + name));
        action.setOnClickListener(v -> {
            if (!armed) {
                armedDeviceId = id;
                // Prima la scadenza, poi il ridisegno: un pulsante già tolto dalla pagina non fa più scattare i suoi timer.
                v.postDelayed(() -> { if (id.equals(armedDeviceId)) { armedDeviceId = ""; rerenderDevices(); } }, 4_000);
                rerenderDevices();
                return;
            }
            armedDeviceId = "";
            revokingDeviceId = id;
            rerenderDevices();
            dashboard.revokeDevice(id, self, name, () -> { revokingDeviceId = ""; rerenderDevices(); });
        });
        LinearLayout.LayoutParams beside = new LinearLayout.LayoutParams(-2, -2);
        beside.leftMargin = ui.dp(14);
        row.addView(action, beside);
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
        String when = self ? "in uso ora" : seen > 0 ? ("visto " + Formats.day(seen) + " " + Formats.clock(seen)).replace(' ', '\u00A0') : "mai collegato";
        return created > 0 ? when + (" · dal " + Formats.day(created)).replace("l ", "l\u00A0").replaceAll("(\\d) ", "$1\u00A0") : when;
    }

    /**
     * «Richiede attenzione» solo per eventi critici veri (accessi negati, firme rifiutate, …). Spegni/Riavvia PC
     * firmati da un dispositivo autorizzato restano critici nel registro (avvisano gli altri dispositivi), ma qui
     * non fanno scattare l'allarme: prima ogni spegnimento da Control lasciava «Richiede attenzione» per 24 ore.
     */
    private String securityProtection(JSONObject summary) {
        if (summary == null) return "Verifica in corso";
        if (!summary.optBoolean("integrity", false)) return "Richiede attenzione";
        if (alarm(summary, ServerDay.securitySeenAt(ui.context())) != null) return "Richiede attenzione";
        // Gli avvisi (non critici) si contano nei dettagli.
        return "Protetta";
    }

    /** L'evento critico più recente non ancora guardato; i comandi di alimentazione firmati non lo sono mai. Null se tutto è a posto. */
    static JSONObject alarm(JSONObject summary, long seenAt) {
        JSONArray review = summary == null ? null : summary.optJSONArray("review");
        for (int index = 0; review != null && index < review.length(); index++) {
            JSONObject entry = review.optJSONObject(index);
            if (entry != null && "critical".equals(entry.optString("severity")) && !entry.optBoolean("expected") && entry.optLong("lastAt") > seenAt) return entry;
        }
        return null;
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

    static String securityEventLabel(String type) {
        switch (type) {
            case "device.paired": return "Dispositivo associato";
            case "device.revoked": return "Accesso revocato";
            case "pairing.failed": return "Associazione rifiutata";
            case "pairing.revoked": return "Codice di associazione annullato";
            case "authentication.denied": return "Accesso rifiutato";
            case "request.rate_limited": return "Traffico limitato";
            case "console.bootstrap.denied": return "Console bloccata";
            case "clipboard": return "Testo copiato";
            case "console.bootstrap.revoked": return "Dispositivo revocato respinto";
            case "power.executed": return "Comando di alimentazione";
            case "power.aborted": return "Spegnimento annullato";
            case "power.scheduled": return "Spegnimento a tempo";
            case "power.timer-expired": return "Timer decaduto";
            case "power.idle-expired": return "Attesa dell'AI scaduta";
            case "guest.bootstrap.blocked": return "Sessione pubblica limitata";
            case "guest.voice.blocked":
            case "guest.voice-input.blocked":
            case "guest.image.blocked": return "Limite di utilizzo raggiunto";
            case "availability.degraded": return "Accesso pubblico interrotto";
            case "availability.recovered": return "Accesso pubblico tornato";
            case "csp.violation": return "Contenuto bloccato nel browser";
            case "knowledge.extraction.blocked": return "Lettura della conoscenza bloccata";
            case "device.identity.denied": return "Firma del dispositivo rifiutata";
            case "scope.ingress_denied": return "Ingresso non consentito";
            case "home.denied": return "Rete di casa: accesso rifiutato";
            case "pairing.scope_denied": return "Permesso di abbinamento rifiutato";
            case "agent.denied": return "Azione dell'agente rifiutata";
            case "session.rotated": return "Chiave di sessione rinnovata";
            case "journal.repaired": return "Registro riparato";
            default: return "Attività NexusNXS";
        }
    }

    // #endregion
}
