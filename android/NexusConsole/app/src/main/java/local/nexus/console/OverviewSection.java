package local.nexus.console;

import local.nexus.console.ui.GlideSlot;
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
    private ArrivalsCard arrivals;
    private GlideSlot top;
    private String said = "";

    OverviewSection(DashboardScreen dashboard, NexusUi ui, DesktopApps apps, ServiceControls controls, ControlUpdater updater, AgentStatus agentStatus) {
        this.updater = updater;
        this.agentStatus = agentStatus;
        this.dashboard = dashboard;
        this.ui = ui;
        this.apps = apps;
        this.controls = controls;
        board = new InstrumentBoard(dashboard, ui);
    }

    void build(LinearLayout overview, JSONObject snapshot) {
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
        // Si vede solo quando i dati sono in ritardo: finché arrivano, lo dicono già i numeri che si muovono.
        TextView updated = ui.text("", 12, NexusUi.MUTED);
        updated.setVisibility(View.GONE);
        updated.setTag("live-updated");
        updated.setPadding(0, ui.dp(6), 0, 0);
        presence.addView(presenceRow);
        presence.addView(detail);
        presence.addView(updated);
        // La frase può andare a capo o tornare su una riga: ciò che sta sotto la segue scorrendo.
        top = (GlideSlot) ui.slot(overview);
        top.addView(presence, ui.wrapBlock());
        ui.motion().breathe(dot);
        // Consenso chiesto dall'agente sul PC: subito sotto lo stato, perché è l'unica cosa che aspetta te.
        LinearLayout agentSlot = ui.slot(overview);
        if (agentStatus != null) agentStatus.attach(agentSlot);
        // Aggiornamento di Control dal server: la scheda compare solo quando c'è davvero una versione nuova.
        LinearLayout updateSlot = ui.slot(overview);
        // Download e giochi che scendono sul PC: c'è solo quando arriva qualcosa.
        arrivals = new ArrivalsCard(ui, ui.slot(overview));
        arrivals.show(snapshot);
        // Stesso respiro delle altre schede: senza, i quadranti stavano più vicini a ciò che li precede.
        LinearLayout.LayoutParams instruments = new LinearLayout.LayoutParams(-1, -2);
        instruments.topMargin = ui.dp(6);
        GlideSlot stage = new GlideSlot(ui);
        stage.addView(board.build(snapshot, stage::follow), new LinearLayout.LayoutParams(-1, -2));
        overview.addView(stage, instruments);
        if (WhatsNewCard.pending(dashboard.preferences())) overview.addView(WhatsNewCard.build(ui, dashboard.preferences()), new LinearLayout.LayoutParams(-1, -2));
        ui.slot(overview).addView(apps.shelf());
        overview.addView(quickActions(), ui.wrapBlock());
        dashboard.attachEveryday(ui.slot(overview), ui.slot(overview));
        // Scudo AI: protezione del motore AI, eventuale eccezione e giorni rimasti.
        ui.slot(overview).addView(shield.view(), new LinearLayout.LayoutParams(-1, -2));
        shield.render(snapshot);
        // Versioni in fondo: un dettaglio, non una notizia.
        LinearLayout versionSlot = ui.slot(overview);
        versionSlot.setPadding(0, ui.dp(12), 0, 0);
        updater.attach(updateSlot, versionSlot);
        renderDiagnosis();
    }

    /** I comandi più usati in una riga di soli simboli: tenendo premuto compare il nome. Quello dell'AI è acceso quando lei lo è. */
    private LinearLayout quickActions() {
        LinearLayout row = ui.buttons(
            quickAction("Apri chat", "chat", "Apri la chat NexusNXS sul PC", apps::quickOpenChat),
            quickAction("Terminale", "terminal", "Apri il Terminale sul PC", apps::quickOpenTerminal),
            quickAction("Chiudi app", "close-app", "Chiudi sul PC l'app autorizzata in primo piano", apps::quickCloseForeground),
            aiToggle());
        // Tenendo premuta la chat si scrive dalla tendina: la notifica resta lì e la risposta torna nella notifica stessa.
        View chat = row.getChildAt(0);
        chat.setContentDescription("Apri la chat NexusNXS sul PC. Tieni premuto per scrivere all'AI dalla tendina, senza aprire l'app");
        chat.setOnLongClickListener(view -> { openAskNotification(); return true; });
        row.setTag("quick-actions");
        row.setPadding(0, ui.dp(10), 0, 0);
        return row;
    }

    /** L'ultimo comando segue lo stato del motore: Accendi se è spento, Spegni se è acceso, spento mentre cambia. */
    private android.widget.Button aiToggle() {
        android.widget.Button button = quickAction(aiToggleLabel(), "power", aiToggleDescription(), this::toggleAi);
        dressAiToggle(button);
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

    private android.widget.Button quickAction(String label, String glyph, String description, Runnable action) {
        android.widget.Button button = ui.symbol(glyph, Color.rgb(151, 190, 191), false);
        button.setTooltipText(label);
        button.setTag("quick:" + glyph);
        button.setContentDescription(description);
        button.setOnClickListener(view -> action.run());
        return button;
    }

    void update(JSONObject snapshot) {
        // Control aperta da una scorciatoia su un'altra sezione: questa si costruisce dopo, già con i dati di adesso.
        if (shield == null) return;
        board.update(snapshot);
        if (arrivals != null) arrivals.show(snapshot);
        renderDiagnosis();
        updateAiToggle(AiPower.state(snapshot));
        shield.render(snapshot);
        View late = dashboard.findTagged("live-updated");
        if (late != null && late.getVisibility() != View.GONE) { late.setVisibility(View.GONE); top.follow(); }
    }

    private void updateAiToggle(int state) {
        if (state == aiState) return;
        aiState = state;
        View target = dashboard.findTagged("quick:power");
        if (!(target instanceof android.widget.Button)) return;
        android.widget.Button button = (android.widget.Button) target;
        button.setTooltipText(aiToggleLabel());
        button.setContentDescription(aiToggleDescription());
        dressAiToggle(button);
    }

    private void dressAiToggle(android.widget.Button button) {
        button.setEnabled(aiToggleEnabled());
        ui.dressSymbol(button, "power", aiState == AiPower.READY ? NexusUi.ACCENT : Color.rgb(151, 190, 191), aiState == AiPower.READY);
    }

    /** Frase e colore dalla diagnosi condivisa: mai solo colore, il testo dice sempre cosa succede. */
    private void renderDiagnosis() {
        Diagnosis diagnosis = dashboard.diagnosis();
        dashboard.setTaggedText("health-summary", diagnosis.headline());
        dashboard.setTaggedText("health-detail", diagnosis.detail());
        if (!said.equals(diagnosis.headline() + diagnosis.detail())) { said = diagnosis.headline() + diagnosis.detail(); top.follow(); }
        int color = diagnosis.critical() ? NexusUi.DANGER_TEXT : diagnosis.findings.isEmpty() ? NexusUi.ACCENT : InboxSection.WARM;
        View dot = dashboard.findTagged("health-dot");
        if (dot != null) dot.setBackgroundTintList(android.content.res.ColorStateList.valueOf(color));
        View headline = dashboard.findTagged("health-summary");
        if (headline instanceof TextView) ((TextView) headline).setTextColor(diagnosis.critical() ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
    }
}
