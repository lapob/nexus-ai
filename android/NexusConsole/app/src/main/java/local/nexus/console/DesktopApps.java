package local.nexus.console;

import static local.nexus.console.ConsoleSession.json;

import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.graphics.Color;
import android.os.Handler;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Controllo delle app sul PC dalla sezione App: catalogo autorizzato,
 * app aperte con RAM, primo piano, apertura/chiusura firmate con la chiave hardware (presence-plan →
 * presence-execute), verifica dell'esito quando la risposta non arriva e
 * chiusura dell'app in primo piano. Un solo comando alla volta.
 */
final class DesktopApps {
    interface Host {
        /** Activity in primo piano con la dashboard come schermata corrente. */
        boolean onDashboard();
        void setState(String value);
        /** Conteggio delle app aperte cambiato: aggiornare il riepilogo del nucleo. */
        void onApplicationsChanged();
        /** Sblocco del telefono (biometria o PIN di sistema) prima di un comando rapido. */
        void confirmThen(Runnable action);
    }

    private static final long PRESENCE_REFRESH_MS = 2_500L;
    /** Le due app con comandi propri; le altre arrivano dal catalogo autorizzato del server, con nome e icona. */
    private static final String[][] CORE_APPS = { { "nexusnxs", "NexusNXS" }, { "claude", "Claude" } };
    /** Prima risposta non ancora arrivata: gli stessi nomi, in verifica. */
    private static final String[][] EXPECTED = {
        { "brave", "Brave" }, { "terminal", "Terminale" }, { "supremo", "Supremo" }, { "notepad", "Note" }, { "server-console", "Console server" }
    };
    private static final String SERVER_CONSOLE = "server-console";

    private final NexusUi ui;
    private final ConsoleSession session;
    private final SafeActionHistory history;
    private final Host host;
    private final Handler main;
    private LinearLayout openCard;
    private LinearLayout closedGrid;
    private TextView closedHeading;
    private String layoutSignature = "";
    private final Map<String, String> labels = new LinkedHashMap<>();
    private final Map<String, Integer> memory = new HashMap<>();
    private String foregroundId = "";
    private boolean desktopUnavailable;
    private Boolean nexusAppOpen;
    private Boolean claudeAppOpen;
    private final Map<String, Boolean> applicationStates = new HashMap<>();
    private final Map<String, Boolean> applicationAvailability = new HashMap<>();
    private final Map<String, Boolean> applicationAdminReady = new HashMap<>();
    private boolean launchCommandInFlight;
    private boolean foregroundCommandLookupInFlight;
    private String pendingApplicationId = "";
    private boolean pendingApplicationOpening;
    private boolean presenceStatusInFlight;
    private long lastPresenceStatusAt;

    DesktopApps(NexusUi ui, ConsoleSession session, SafeActionHistory history, Handler main, Host host) {
        this.main = main;
        this.ui = ui;
        this.session = session;
        this.history = history;
        this.host = host;
    }

    private void toast(String message) {
        Toast.makeText(ui.context(), message, Toast.LENGTH_SHORT).show();
    }

    // #region Sezione App

    /** Le app aperte in alto, con «Mostra» e «Chiudi»; sotto, quelle da aprire con un tocco. */
    void renderApplicationsPanel(LinearLayout panel, View root) {
        panel.removeAllViews();
        openCard = ui.group(panel, "Aperte sul PC");
        openCard.setTag("apps:open");
        closedHeading = ui.eyebrow("Da aprire");
        closedHeading.setPadding(0, ui.dp(20), 0, ui.dp(3));
        if (android.os.Build.VERSION.SDK_INT >= 28) closedHeading.setAccessibilityHeading(true);
        panel.addView(closedHeading);
        closedGrid = new LinearLayout(ui.context());
        closedGrid.setOrientation(LinearLayout.VERTICAL);
        panel.addView(closedGrid, new LinearLayout.LayoutParams(-1, -2));
        layoutSignature = "";
        layoutApplications();
    }

    private Map<String, String> applications() {
        Map<String, String> result = new LinkedHashMap<>();
        for (String[] application : CORE_APPS) result.put(application[0], application[1]);
        if (labels.isEmpty()) for (String[] application : EXPECTED) result.put(application[0], application[1]);
        else result.putAll(labels);
        return result;
    }

    /**
     * Ridisegna solo quando un'app cambia posto o stato; RAM e altri dettagli si aggiornano sulla riga esistente,
     * così scorrimento, focus e TalkBack non ripartono a ogni lettura.
     */
    private void layoutApplications() {
        if (openCard == null) return;
        List<String> open = new ArrayList<>(), closed = new ArrayList<>();
        Map<String, String> applications = applications();
        for (String id : applications.keySet()) {
            if (Boolean.TRUE.equals(knownState(id))) open.add(id);
            // Un'app non installata su questo PC non occupa posto.
            else if (!Boolean.FALSE.equals(knownAvailability(id))) closed.add(id);
        }
        if (open.remove(foregroundId)) open.add(0, foregroundId);
        String next = open + "|" + closed + "|" + foregroundId + "|" + pendingApplicationId + launchCommandInFlight + "|" + desktopUnavailable + "|" + (claudeAppOpen == null);
        if (next.equals(layoutSignature)) {
            for (String id : open) {
                View status = openCard.findViewWithTag("app-status:" + id);
                if (status instanceof TextView && !statusOf(id).contentEquals(((TextView) status).getText())) ((TextView) status).setText(statusOf(id));
            }
            return;
        }
        boolean animate = !layoutSignature.isEmpty() && openCard.isShown() && ui.motion().enabled() && !ui.motion().lowBudget();
        layoutSignature = next;
        if (animate) {
            // Un'app che si apre lascia la griglia ed entra nell'elenco: lo spazio si muove, non salta.
            android.transition.AutoTransition move = new android.transition.AutoTransition();
            move.setOrdering(android.transition.TransitionSet.ORDERING_TOGETHER);
            move.setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP));
            move.setInterpolator(ui.motion().emphasized());
            android.transition.TransitionManager.beginDelayedTransition((android.view.ViewGroup) openCard.getParent(), move);
        }
        openCard.removeAllViews();
        for (int index = 0; index < open.size(); index++) {
            if (index > 0) openCard.addView(ui.divider());
            openCard.addView(openRow(open.get(index), applications.get(open.get(index))));
        }
        if (open.isEmpty()) openCard.addView(InboxSection.row(ui, "apps", NexusUi.MUTED,
            desktopUnavailable ? "PC non accessibile" : claudeAppOpen == null ? "Verifica in corso" : "Nessuna app aperta",
            desktopUnavailable ? "Accedi a Windows sul PC per aprire e chiudere le app da qui." : claudeAppOpen == null ? "Leggo le finestre aperte sul PC." : "Tocca un'app qui sotto per aprirla sul PC.", null, ""));
        closedHeading.setVisibility(closed.isEmpty() ? View.GONE : View.VISIBLE);
        closedGrid.removeAllViews();
        applicationGrid(closed, applications);
    }

    private void applicationGrid(List<String> ids, Map<String, String> applications) {
        boolean singleColumn = ui.context().getResources().getConfiguration().screenWidthDp < 360
            || ui.context().getResources().getConfiguration().fontScale >= 1.25f;
        int width = ui.context().getResources().getConfiguration().screenWidthDp;
        int columns = singleColumn ? 1 : width >= 840 ? 4 : width >= 600 ? 3 : 2;
        for (int index = 0; index < ids.size(); index += columns) {
            LinearLayout row = new LinearLayout(ui.context());
            row.setBaselineAligned(false);
            for (int column = 0; column < columns; column++) {
                LinearLayout.LayoutParams params = column == 0 ? new LinearLayout.LayoutParams(0, -1, 1) : ui.spaced(0, -1, 1, 8);
                // Posto vuoto a fine riga: l'ultima tessera resta larga come le altre.
                row.addView(index + column < ids.size() ? applicationTile(ids.get(index + column), applications.get(ids.get(index + column))) : new View(ui.context()), params);
            }
            closedGrid.addView(row, ui.wrapBlock());
        }
    }

    /** App chiusa: tutta la tessera la apre. */
    private Button applicationTile(String id, String label) {
        boolean pending = launchCommandInFlight && id.equals(pendingApplicationId);
        String note = pending ? "Apertura…" : desktopUnavailable ? "" : knownState(id) == null ? "Stato in verifica…"
            : "supremo".equals(id) && !Boolean.TRUE.equals(applicationAdminReady.get(id)) ? "Configura UAC sul PC" : "";
        Button tile = ui.button("", false, false);
        tile.setTag("app-tile:" + id);
        tile.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        tile.setPadding(ui.dp(16), ui.dp(10), ui.dp(12), ui.dp(10));
        tile.setMinHeight(ui.dp(60));
        tile.setTextSize(14);
        tile.setMaxLines(4);
        tile.setCompoundDrawablePadding(ui.dp(12));
        SpannableString styled = new SpannableString(note.isEmpty() ? label : label + "\n" + note);
        if (!note.isEmpty()) {
            styled.setSpan(new RelativeSizeSpan(.82f), label.length() + 1, styled.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            styled.setSpan(new ForegroundColorSpan(pending ? NexusUi.ACCENT : NexusUi.MUTED), label.length() + 1, styled.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        tile.setText(styled);
        tile.setTextColor(Color.rgb(205, 224, 224));
        tile.setCompoundDrawables(new NexusGlyphDrawable(ui.motion(), applicationGlyph(id), pending ? NexusUi.ACCENT : Color.rgb(151, 190, 191), ui.dp(24)), null, null, null);
        tile.setEnabled(!launchCommandInFlight && !desktopUnavailable);
        // La tessera che si sta aprendo resta piena: si attenuano le altre.
        if (pending) { tile.setAlpha(1f); ui.glow(tile, true); }
        tile.setContentDescription(label + ", " + (note.isEmpty() ? desktopUnavailable ? "PC non accessibile" : "chiusa" : note.toLowerCase(Locale.ROOT)) + (tile.isEnabled() ? ", tocca per aprire" : ""));
        tile.setOnClickListener(view -> openOrShow(id, label, true));
        return tile;
    }

    /** App aperta: nome, RAM e due comandi distinti, così un tocco distratto non chiude nulla. */
    private View openRow(String id, String label) {
        LinearLayout row = new LinearLayout(ui.context());
        row.setTag("app-open:" + id);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(ui.dp(60));
        row.setPadding(ui.dp(4), ui.dp(4), 0, ui.dp(4));
        android.widget.ImageView icon = InboxSection.icon(ui, applicationGlyph(id), NexusUi.ACCENT);
        row.addView(icon);
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(ui.bold(ui.text(label, 15, NexusUi.TEXT)));
        TextView status = ui.text(statusOf(id), 12, id.equals(foregroundId) ? NexusUi.ACCENT : NexusUi.MUTED);
        status.setTag("app-status:" + id);
        status.setPadding(0, ui.dp(2), ui.dp(6), 0);
        words.addView(status);
        if (android.os.Build.VERSION.SDK_INT >= 28) words.setScreenReaderFocusable(true);
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        if (!id.equals(foregroundId)) row.addView(iconButton("front", "Porta " + label + " in primo piano sul PC", "app-show:" + id, () -> openOrShow(id, label, false)), iconParams());
        row.addView(iconButton("close-app", "Chiudi " + label + " sul PC", "app-close:" + id, () -> close(id, label)), iconParams());
        return row;
    }

    private LinearLayout.LayoutParams iconParams() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(ui.dp(48), ui.dp(48));
        params.leftMargin = ui.dp(6);
        return params;
    }

    private View iconButton(String glyph, String description, String tag, Runnable action) {
        android.widget.ImageView button = new android.widget.ImageView(ui.context());
        button.setImageDrawable(new NexusGlyphDrawable(ui.motion(), glyph, Color.rgb(176, 214, 214), ui.dp(20)));
        button.setScaleType(android.widget.ImageView.ScaleType.CENTER);
        button.setBackground(ui.pressable(ui.withEdgeLight(ui.rounded(Color.rgb(7, 24, 25), 16, Color.argb(26, 132, 190, 192)), 16, false), Color.rgb(13, 38, 40), 16, false));
        button.setTag(tag);
        button.setContentDescription(description);
        button.setTooltipText(description);
        button.setClickable(true);
        button.setFocusable(true);
        button.setEnabled(!launchCommandInFlight);
        button.setAlpha(button.isEnabled() ? 1f : .44f);
        button.setOnClickListener(view -> { view.performHapticFeedback(android.view.HapticFeedbackConstants.CONTEXT_CLICK); action.run(); });
        return button;
    }

    private String statusOf(String id) {
        if (launchCommandInFlight && id.equals(pendingApplicationId)) return pendingApplicationOpening ? "La porto davanti…" : "Chiusura…";
        String status = id.equals(foregroundId) ? "In primo piano" : "Aperta";
        int megabytes = memory.getOrDefault(id, 0);
        if (megabytes > 0) status += megabytes >= 1000 ? String.format(Locale.ITALY, ", %.1f GB di RAM", megabytes / 1024f) : ", " + megabytes + " MB di RAM";
        if ("supremo".equals(id) && !Boolean.TRUE.equals(applicationAdminReady.get(id))) status += ", UAC limitato";
        if (SERVER_CONSOLE.equals(id)) status += ", chiuderla non ferma il server";
        return status;
    }

    private void openOrShow(String id, String label, boolean closed) {
        if (launchCommandInFlight) return;
        if ("nexusnxs".equals(id)) openNexusNxs();
        else if ("claude".equals(id)) openClaude();
        else controlDesktopApp("open-application", id, (closed ? "Apro " : "Porto davanti ") + label + "…", label + " è già in primo piano", label + (closed ? " aperta sul PC" : " in primo piano sul PC"));
    }

    private void close(String id, String label) {
        if (launchCommandInFlight) return;
        if ("nexusnxs".equals(id)) closeNexusNxs();
        else if ("claude".equals(id)) closeClaude();
        else controlDesktopApp("close-application", id, "Chiudo " + label + "…", label + " è già chiusa", label + " chiusa sul PC");
    }

    private Boolean knownState(String id) {
        return "nexusnxs".equals(id) ? nexusAppOpen : "claude".equals(id) ? claudeAppOpen : applicationStates.get(id);
    }

    private Boolean knownAvailability(String id) {
        return "nexusnxs".equals(id) || "claude".equals(id) ? Boolean.TRUE : applicationAvailability.get(id);
    }

    private String applicationGlyph(String id) {
        switch (id) {
            case "nexusnxs": return "nexus";
            case "claude": return "chat";
            case "brave": case "chrome": return "browser";
            case "notepad": return "note";
            case "vscode": return "code";
            case "vlc": case "obs": return "video";
            case "amd-software": return "gpu";
            case "terminal": case "supremo": return id;
            case SERVER_CONSOLE: return "system";
            default: return "apps";
        }
    }

    // #endregion

    // #region Comandi rapidi della Panoramica

    /** Apre la chat NexusNXS sul PC; il comando resta firmato con la chiave hardware come dalla sezione App. */
    void quickOpenChat() { host.confirmThen(this::openNexusNxs); }

    /** Apre (o riporta in primo piano) il Terminale autorizzato sul PC. */
    void quickOpenTerminal() {
        host.confirmThen(() -> controlDesktopApp("open-application", "terminal", "Apro Terminale…", "Terminale è già aperto", "Terminale aperto sul PC"));
    }

    /** Chiude l'app autorizzata in primo piano sul PC, ad esempio quella che blocca GPU o RAM. */
    void quickCloseForeground() { host.confirmThen(this::closeForegroundApplication); }

    // #endregion

    // #region Comandi

    private void openNexusNxs() {
        controlDesktopApp("open-full-app", "Apro NexusNXS…", "NexusNXS è già aperto", "NexusNXS aperto sul PC");
    }

    private void closeNexusNxs() {
        controlDesktopApp("close-full-app", "Chiudo NexusNXS…", "NexusNXS è già chiuso", "NexusNXS chiuso sul PC");
    }

    private void openClaude() {
        controlDesktopApp("open-claude", "Apro Claude sul PC…", "Claude è già aperto", "Claude aperto sul PC");
    }

    private void closeClaude() {
        controlDesktopApp("close-claude", "Chiudo Claude sul PC…", "Claude è già chiuso", "Claude chiuso sul PC");
    }

    private void closeForegroundApplication() {
        if (launchCommandInFlight || foregroundCommandLookupInFlight) {
            toast("Comando già in corso");
            return;
        }
        foregroundCommandLookupInFlight = true;
        host.setState("Rilevo l’app in primo piano…");
        session.request("GET", "/api/presence/status", null, true, result -> {
            foregroundCommandLookupInFlight = false;
            String applicationId = result.optString("foregroundApplicationId");
            String label = foregroundApplicationLabel(result, applicationId);
            if (applicationId.isEmpty() || label.isEmpty()) {
                host.setState("Online");
                toast("L’app in primo piano non è controllabile da NexusNXS");
                return;
            }
            controlDesktopApp("close-application", applicationId,
                "Chiudo " + label + "…", label + " è già chiusa", label + " chiusa sul PC");
        }, true, () -> {
            foregroundCommandLookupInFlight = false;
            host.setState("Online");
            toast("Non riesco a rilevare l’app in primo piano");
        });
    }

    /** Solo un'app del catalogo, disponibile e aperta, può essere chiusa in primo piano. */
    private String foregroundApplicationLabel(JSONObject status, String applicationId) {
        if (applicationId == null || applicationId.isEmpty()) return "";
        JSONArray applications = status.optJSONArray("applications");
        if (applications == null) return "";
        for (int index = 0; index < applications.length(); index++) {
            JSONObject application = applications.optJSONObject(index);
            if (application != null && applicationId.equals(application.optString("id"))
                && application.optBoolean("available") && "open".equals(application.optString("state"))) {
                return application.optString("label", applicationId);
            }
        }
        return "";
    }

    private void controlDesktopApp(String action, String progress, String unchanged, String completed) {
        controlDesktopApp(action, "", progress, unchanged, completed);
    }

    private void controlDesktopApp(String action, String applicationId, String progress, String unchanged, String completed) {
        if (launchCommandInFlight) {
            toast("Comando già in corso");
            return;
        }
        launchCommandInFlight = true;
        pendingApplicationId = applicationId.isEmpty() ? applicationIdForAction(action) : applicationId;
        pendingApplicationOpening = action.startsWith("open-");
        applyDesktopControlState();
        host.setState(progress);
        Runnable recover = () -> verifyDesktopCommandOutcome(action, applicationId, completed);
        JSONObject command = applicationId.isEmpty() ? json("action", action) : json("action", action, "applicationId", applicationId);
        session.requestCommandWithProof("presence-plan", "/api/presence/plan", command, plan -> {
            if (!plan.optBoolean("changed", true)) {
                finishDesktopCommand();
                host.setState("Online");
                updateDesktopControlState(action);
                if (!applicationId.isEmpty()) applicationStates.put(applicationId, "open-application".equals(action));
                history.record(unchanged);
                toast(unchanged);
                return;
            }
            JSONObject proposal = plan.optJSONObject("proposal");
            if (proposal == null || proposal.optString("id").isEmpty()) {
                finishDesktopCommand();
                host.setState("Online");
                return;
            }
            session.requestCommandWithProof("presence-execute", "/api/presence/execute",
                json("ticketId", proposal.optString("id"), "approved", true), result -> {
                    finishDesktopCommand();
                    host.setState("Online");
                    updateDesktopControlState(action);
                    if (!applicationId.isEmpty()) applicationStates.put(applicationId, "open-application".equals(action));
                    history.record(completed);
                    toast(completed);
                    refreshDesktopControlStatus(true);
                }, recover);
        }, recover);
    }

    /** Risposta persa: si verifica lo stato reale prima di dichiarare l'esito. */
    private void verifyDesktopCommandOutcome(String action, String applicationId, String completed) {
        if (!host.onDashboard()) { finishDesktopCommand(); return; }
        host.setState("Verifico il comando…");
        main.postDelayed(() -> session.request("GET", "/api/presence/status", null, true, result -> {
            boolean confirmed = desktopCommandMatches(result, action, applicationId);
            applyPresenceStatus(result);
            finishDesktopCommand();
            host.setState("Online");
            if (confirmed) {
                history.record(completed);
                toast(completed);
                return;
            }
            String operation = action.startsWith("open-") ? "apertura" : "chiusura";
            toast("Impossibile confermare la " + operation + ". Riprova.");
        }, true, () -> {
            finishDesktopCommand();
            host.setState("Online");
            toast("Verifica non disponibile. La connessione resta attiva.");
        }), 650);
    }

    private boolean desktopCommandMatches(JSONObject result, String action, String applicationId) {
        if (!result.optBoolean("available", false)) return false;
        boolean expectedOpen = action.startsWith("open-");
        if (action.endsWith("full-app")) return expectedOpen == "open".equals(result.optString("fullApp"));
        if (action.endsWith("claude")) return expectedOpen == "open".equals(result.optString("claude"));
        JSONArray applications = result.optJSONArray("applications");
        if (applications == null) return false;
        for (int index = 0; index < applications.length(); index++) {
            JSONObject application = applications.optJSONObject(index);
            if (application != null && applicationId.equals(application.optString("id"))) {
                return expectedOpen == "open".equals(application.optString("state"));
            }
        }
        return false;
    }

    private String applicationIdForAction(String action) {
        if (action.endsWith("full-app")) return "nexusnxs";
        if (action.endsWith("claude")) return "claude";
        return "";
    }

    private void finishDesktopCommand() {
        launchCommandInFlight = false;
        pendingApplicationId = "";
        applyDesktopControlState();
    }

    // #endregion

    // #region Stato dal PC

    void refreshDesktopControlStatus(boolean force) {
        long now = System.currentTimeMillis();
        if (presenceStatusInFlight || !session.signedIn() || !host.onDashboard()) return;
        if (!force && now - lastPresenceStatusAt < PRESENCE_REFRESH_MS) return;
        presenceStatusInFlight = true;
        session.request("GET", "/api/presence/status", null, true, result -> {
            presenceStatusInFlight = false;
            lastPresenceStatusAt = System.currentTimeMillis();
            if (!host.onDashboard()) return;
            applyPresenceStatus(result);
        }, true, () -> presenceStatusInFlight = false);
    }

    private void applyPresenceStatus(JSONObject result) {
        applicationStates.clear();
        applicationAvailability.clear();
        applicationAdminReady.clear();
        memory.clear();
        labels.clear();
        desktopUnavailable = !result.optBoolean("available", false);
        foregroundId = desktopUnavailable ? "" : result.optString("foregroundApplicationId");
        if (!result.optBoolean("available", false)) {
            nexusAppOpen = null;
            claudeAppOpen = null;
        } else {
            nexusAppOpen = stateValue(result.optString("fullApp"));
            claudeAppOpen = stateValue(result.optString("claude"));
            JSONArray applications = result.optJSONArray("applications");
            if (applications != null) for (int index = 0; index < applications.length(); index++) {
                JSONObject application = applications.optJSONObject(index);
                if (application == null) continue;
                String id = application.optString("id");
                if (id.isEmpty()) continue;
                applicationStates.put(id, "open".equals(application.optString("state")));
                applicationAvailability.put(id, application.optBoolean("available"));
                labels.put(id, application.optString("label", id));
                if (application.optInt("memoryMb") > 0) memory.put(id, application.optInt("memoryMb"));
                if ("supremo".equals(id)) applicationAdminReady.put(id, application.optBoolean("adminReady"));
            }
        }
        applyDesktopControlState();
    }

    private Boolean stateValue(String value) {
        if ("open".equals(value)) return Boolean.TRUE;
        if ("closed".equals(value)) return Boolean.FALSE;
        return null;
    }

    private void updateDesktopControlState(String action) {
        if ("open-full-app".equals(action)) nexusAppOpen = Boolean.TRUE;
        else if ("close-full-app".equals(action)) nexusAppOpen = Boolean.FALSE;
        else if ("open-claude".equals(action)) claudeAppOpen = Boolean.TRUE;
        else if ("close-claude".equals(action)) claudeAppOpen = Boolean.FALSE;
        applyDesktopControlState();
    }

    void applyDesktopControlState() {
        layoutApplications();
        host.onApplicationsChanged();
    }

    /** Riepilogo del nucleo nella Panoramica: AI, app aperte, flussi live. */
    String corePulseSummary(JSONObject nexusService) {
        int open = 0;
        int known = 0;
        if (nexusAppOpen != null) { known++; if (Boolean.TRUE.equals(nexusAppOpen)) open++; }
        if (claudeAppOpen != null) { known++; if (Boolean.TRUE.equals(claudeAppOpen)) open++; }
        for (Boolean state : applicationStates.values()) {
            if (state == null) continue;
            known++;
            if (Boolean.TRUE.equals(state)) open++;
        }
        int streams = nexusService == null ? 0 : nexusService.optInt("connectedStreams");
        String apps = known == 0 ? "app in verifica" : open + (open == 1 ? " app aperta" : " app aperte");
        String aiState = "AI " + Formats.aiAvailability(nexusService).toLowerCase(Locale.ROOT);
        return aiState + "  ·  " + apps + "  ·  " + streams + (streams == 1 ? " flusso live" : " flussi live");
    }

    // #endregion
}
