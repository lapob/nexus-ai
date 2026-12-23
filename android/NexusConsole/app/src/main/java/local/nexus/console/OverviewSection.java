package local.nexus.console;

import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Panoramica: la diagnosi del PC in una frase, ciò che aspetta te, il quadro strumenti dal vivo e i comandi
 * rapidi (un tocco, sblocco del telefono, comando firmato verso il PC). Gli avvisi stanno nella campanella.
 */
final class OverviewSection {
    private final DashboardScreen dashboard;
    private final NexusUi ui;
    private final DesktopApps apps;
    private final ServiceControls controls;
    private int aiState = -1;
    private final ControlUpdater updater;
    private final AgentStatus agentStatus;
    private AiShield shield;
    private final InstrumentBoard board;

    OverviewSection(DashboardScreen dashboard, NexusUi ui, DesktopApps apps, ServiceControls controls, ControlUpdater updater, AgentStatus agentStatus) {
        this.updater = updater;
        this.agentStatus = agentStatus;
        this.dashboard = dashboard;
        this.ui = ui;
        this.apps = apps;
        this.controls = controls;
        board = new InstrumentBoard(dashboard, ui);
    }

    void build(LinearLayout overview, JSONObject snapshot, String corePulseSummary) {
        shield = new AiShield(ui);
        aiState = AiPower.state(snapshot);
        // In cima la diagnosi: è la prima cosa da sapere, e un tocco apre il centro notifiche. Poi ciò che aspetta te
        // (consenso dell'agente, aggiornamento), gli strumenti, i comandi e le novità una volta sola.
        LinearLayout presence = ui.card();
        presence.setBackground(ui.pressable(presence.getBackground(), NexusUi.lighten(NexusUi.SURFACE, 6), 22, false));
        presence.setClickable(true);
        presence.setFocusable(true);
        presence.setOnClickListener(view -> dashboard.openSection(DashboardScreen.INBOX));
        LinearLayout presenceRow = new LinearLayout(ui.context());
        presenceRow.setGravity(Gravity.CENTER_VERTICAL);
        View dot = ui.dot(10, NexusUi.ACCENT);
        dot.setTag("health-dot");
        ((LinearLayout.LayoutParams) dot.getLayoutParams()).rightMargin = ui.dp(10);
        TextView online = ui.bold(ui.text("", 17, NexusUi.TEXT));
        online.setTag("health-summary");
        presenceRow.addView(dot);
        presenceRow.addView(online, new LinearLayout.LayoutParams(0, -2, 1));
        TextView detail = ui.text("", 13, NexusUi.TEXT);
        detail.setTag("health-detail");
        detail.setPadding(0, ui.dp(6), 0, 0);
        TextView updated = ui.text("PC connesso · dati in tempo reale", 12, NexusUi.MUTED);
        updated.setTag("live-updated");
        updated.setPadding(0, ui.dp(6), 0, 0);
        TextView corePulse = ui.text(corePulseSummary, 12, Color.rgb(113, 143, 144));
        corePulse.setTag("core-pulse-detail");
        corePulse.setPadding(0, ui.dp(5), 0, 0);
        presence.addView(presenceRow);
        presence.addView(detail);
        presence.addView(updated);
        presence.addView(corePulse);
        overview.addView(presence, ui.wrapBlock());
        ui.motion().breathe(dot);
        // Consenso chiesto dall'agente sul PC: subito sotto lo stato, perché è l'unica cosa che aspetta te.
        LinearLayout agentSlot = new LinearLayout(ui.context());
        agentSlot.setOrientation(LinearLayout.VERTICAL);
        overview.addView(agentSlot, new LinearLayout.LayoutParams(-1, -2));
        if (agentStatus != null) agentStatus.attach(agentSlot);
        // Aggiornamento di Control dal server: la scheda compare solo quando c'è davvero una versione nuova.
        LinearLayout updateSlot = new LinearLayout(ui.context());
        updateSlot.setOrientation(LinearLayout.VERTICAL);
        overview.addView(updateSlot, new LinearLayout.LayoutParams(-1, -2));
        overview.addView(board.build(snapshot), new LinearLayout.LayoutParams(-1, -2));
        if (WhatsNewCard.pending(dashboard.preferences())) overview.addView(WhatsNewCard.build(ui, dashboard.preferences()), ui.wrapBlock());
        overview.addView(quickActions(), ui.wrapBlock());
        dashboard.attachEveryday(slot(overview), slot(overview));
        // Scudo AI: protezione del motore AI, eventuale eccezione e giorni rimasti.
        overview.addView(shield.view(), new LinearLayout.LayoutParams(-1, -2));
        shield.render(snapshot);
        // Versioni in una riga, in fondo: un dettaglio, non una notizia.
        LinearLayout versionSlot = new LinearLayout(ui.context());
        versionSlot.setOrientation(LinearLayout.VERTICAL);
        versionSlot.setPadding(0, ui.dp(12), 0, 0);
        overview.addView(versionSlot, new LinearLayout.LayoutParams(-1, -2));
        updater.attach(updateSlot, versionSlot);
        renderDiagnosis();
    }

    private LinearLayout slot(LinearLayout parent) {
        LinearLayout slot = new LinearLayout(ui.context());
        slot.setOrientation(LinearLayout.VERTICAL);
        parent.addView(slot, new LinearLayout.LayoutParams(-1, -2));
        return slot;
    }

    /** Griglia 2×2 dei comandi più usati. Spegni AI passa dalla stessa conferma della sezione Servizi; il collegamento resta. */
    private LinearLayout quickActions() {
        LinearLayout grid = new LinearLayout(ui.context());
        grid.setOrientation(LinearLayout.VERTICAL);
        grid.setTag("quick-actions");
        TextView heading = ui.eyebrow("Comandi rapidi");
        heading.setPadding(0, ui.dp(10), 0, ui.dp(8));
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        grid.addView(heading);
        grid.addView(quickRow(
            quickAction("Apri chat", "chat", "Apri la chat NexusNXS sul PC", apps::quickOpenChat),
            quickAction("Terminale", "terminal", "Apri il Terminale sul PC", apps::quickOpenTerminal)));
        LinearLayout.LayoutParams second = new LinearLayout.LayoutParams(-1, -2);
        second.topMargin = ui.dp(8);
        grid.addView(quickRow(
            quickAction("Chiudi app", "close-app", "Chiudi sul PC l'app autorizzata in primo piano", apps::quickCloseForeground),
            aiToggle()), second);
        // Chiedi dalla tendina: la notifica resta lì, scrivi e la risposta torna nella notifica stessa.
        android.widget.Button ask = quickAction("Chiedi a NexusNXS dalla notifica", "chat", "Metti nella tendina un campo per scrivere all'AI senza aprire l'app", this::openAskNotification);
        LinearLayout.LayoutParams third = new LinearLayout.LayoutParams(-1, -2);
        third.topMargin = ui.dp(8);
        grid.addView(ask, third);
        return grid;
    }

    /** Il quarto comando segue lo stato del motore: Accendi se è spento, Spegni se è acceso, spento mentre cambia. */
    private android.widget.Button aiToggle() {
        android.widget.Button button = quickAction(aiToggleLabel(), "power", aiToggleDescription(), this::toggleAi);
        button.setEnabled(aiToggleEnabled());
        return button;
    }

    /** Il motore AI si spegne e si riaccende da qui senza toccare il collegamento al PC. */
    private void toggleAi() {
        if (AiPower.canStart(aiState)) { controls.startAi(); updateAiToggle(AiPower.BUSY); }
        else if (AiPower.canStop(aiState)) controls.planAi("ai-stop");
    }

    private boolean aiToggleEnabled() {
        return AiPower.canStart(aiState) || AiPower.canStop(aiState);
    }

    private String aiToggleLabel() {
        return aiState == AiPower.PAUSED ? "Accendi AI" : "Spegni AI";
    }

    private String aiToggleDescription() {
        if (aiState == AiPower.PAUSED) return "Riaccendi il motore AI sul PC";
        if (aiToggleEnabled()) return "Spegni solo il motore AI dopo la conferma: Control resta collegato";
        return "Comando non disponibile finché il motore AI non cambia stato";
    }

    private void openAskNotification() {
        android.content.Context context = ui.context();
        boolean shown = ControlAsk.showPrompt(context);
        Notice.show(context, shown ? "Apri la tendina e scrivi la domanda nella notifica." : "Attiva le notifiche di Control per chiedere dalla tendina.");
    }

    private LinearLayout quickRow(android.widget.Button left, android.widget.Button right) {
        return ui.buttons(left, right);
    }

    private android.widget.Button quickAction(String label, String glyph, String description, Runnable action) {
        android.widget.Button button = ui.action(label, glyph, Color.rgb(151, 190, 191), false, false);
        button.setTag("quick:" + glyph);
        button.setContentDescription(description);
        button.setOnClickListener(view -> action.run());
        return button;
    }

    void update(JSONObject snapshot) {
        board.update(snapshot);
        renderDiagnosis();
        updateAiToggle(AiPower.state(snapshot));
        if (shield != null) shield.render(snapshot);
        dashboard.setTaggedText("live-updated", "PC connesso · dati delle " + Formats.formatUpdated(snapshot.optLong("updatedAt")));
    }

    private void updateAiToggle(int state) {
        if (state == aiState) return;
        aiState = state;
        View target = dashboard.findTagged("quick:power");
        if (!(target instanceof android.widget.Button)) return;
        android.widget.Button button = (android.widget.Button) target;
        button.setText(aiToggleLabel());
        button.setContentDescription(aiToggleDescription());
        button.setEnabled(aiToggleEnabled());
    }

    /** Frase e colore dalla diagnosi condivisa: mai solo colore, il testo dice sempre cosa succede. */
    private void renderDiagnosis() {
        Diagnosis diagnosis = dashboard.diagnosis();
        dashboard.setTaggedText("health-summary", diagnosis.headline());
        dashboard.setTaggedText("health-detail", diagnosis.detail());
        int color = diagnosis.critical() ? NexusUi.DANGER_TEXT : diagnosis.findings.isEmpty() ? NexusUi.ACCENT : InboxSection.WARM;
        View dot = dashboard.findTagged("health-dot");
        if (dot != null) dot.setBackgroundTintList(android.content.res.ColorStateList.valueOf(color));
        View headline = dashboard.findTagged("health-summary");
        if (headline instanceof TextView) ((TextView) headline).setTextColor(diagnosis.critical() ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
    }
}
