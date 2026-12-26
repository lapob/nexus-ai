package local.nexus.console;

import local.nexus.console.ui.GlideSlot;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.QuickKeyView;

import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Panoramica: la diagnosi del PC solo se c'è qualcosa da vedere, ciò che aspetta te, il quadro strumenti dal vivo e i comandi
 * rapidi (un tocco, sblocco del telefono, comando firmato verso il PC). Gli avvisi stanno nella campanella.
 */
final class OverviewSection {
    private final DashboardScreen dashboard;
    private final NexusUi ui;
    private final DesktopApps apps;
    private final ControlUpdater updater;
    private final AgentStatus agentStatus;
    private AiShield shield;
    private final InstrumentBoard board;
    private ArrivalsCard arrivals;
    private GlideSlot top;
    private View presence;
    private String said = "";

    OverviewSection(DashboardScreen dashboard, NexusUi ui, DesktopApps apps, ControlUpdater updater, AgentStatus agentStatus) {
        this.updater = updater;
        this.agentStatus = agentStatus;
        this.dashboard = dashboard;
        this.ui = ui;
        this.apps = apps;
        board = new InstrumentBoard(dashboard, ui);
    }

    void build(LinearLayout overview, JSONObject snapshot) {
        shield = new AiShield(ui);
        // In cima la diagnosi: è la prima cosa da sapere, e un tocco apre il centro notifiche. Poi ciò che aspetta te
        // (consenso dell'agente, aggiornamento), i comandi rapidi, gli strumenti, l'audio e le novità una volta sola.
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
        presence.addView(presenceRow);
        presence.addView(detail);
        this.presence = presence;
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
        // I comandi vengono prima dei numeri: sono ciò che si cerca in fretta.
        LinearLayout keys = quickKeys(), incoming;
        overview.addView(keys, ui.wrapBlock());
        incoming = ui.slot(overview);
        // Stesso respiro delle altre schede: senza, i quadranti stavano più vicini a ciò che li precede.
        LinearLayout.LayoutParams instruments = new LinearLayout.LayoutParams(-1, -2);
        instruments.topMargin = ui.dp(6);
        GlideSlot stage = new GlideSlot(ui);
        stage.addView(board.build(snapshot, stage::follow), new LinearLayout.LayoutParams(-1, -2));
        overview.addView(stage, instruments);
        if (WhatsNewCard.pending(dashboard.preferences())) overview.addView(WhatsNewCard.build(ui, dashboard.preferences()), new LinearLayout.LayoutParams(-1, -2));
        dashboard.attachEveryday(ui.slot(overview), incoming, key -> keys.addView(key, new LinearLayout.LayoutParams(0, -2, 1)));
        // Scudo AI: protezione del motore AI, eventuale eccezione e giorni rimasti.
        ui.slot(overview).addView(shield.view(), new LinearLayout.LayoutParams(-1, -2));
        shield.render(snapshot);
        // Versioni in fondo: un dettaglio, non una notizia.
        LinearLayout versionSlot = ui.slot(overview);
        versionSlot.setPadding(0, ui.dp(12), 0, 0);
        updater.attach(updateSlot, versionSlot);
        renderDiagnosis();
    }

    /** Una riga di soli segni: a sinistra ciò che il PC fa, a destra ciò che si scambia con lui. Tenendo premuto compare il nome. */
    private LinearLayout quickKeys() {
        LinearLayout row = ui.card();
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(ui.dp(6), ui.dp(4), ui.dp(6), ui.dp(4));
        row.setTag("quick-actions");
        // Tenendo premuta la chat si scrive dalla tendina: la notifica resta lì e la risposta torna nella notifica stessa.
        QuickKeyView chat = quickKey("Apri chat", "chat", "Apri la chat NexusNXS sul PC. Tieni premuto per scrivere all'AI dalla tendina, senza aprire l'app", apps::quickOpenChat);
        chat.setTooltipText(null);
        chat.setOnLongClickListener(view -> { openAskNotification(); return true; });
        for (QuickKeyView key : new QuickKeyView[] { chat,
            quickKey("Terminale", "terminal", "Apri il Terminale sul PC", apps::quickOpenTerminal),
            quickKey("Chiudi app", "close-app", "Chiudi sul PC l'app autorizzata in primo piano", apps::quickCloseForeground) })
            row.addView(key, new LinearLayout.LayoutParams(0, -2, 1));
        View line = new View(ui.context());
        line.setBackgroundColor(Color.argb(40, 120, 226, 223));
        LinearLayout.LayoutParams thin = new LinearLayout.LayoutParams(Math.max(1, ui.dp(1)), ui.dp(22));
        thin.setMargins(ui.dp(3), 0, ui.dp(3), 0);
        row.addView(line, thin);
        return row;
    }

    private void openAskNotification() {
        android.content.Context context = ui.context();
        boolean shown = ControlAsk.showPrompt(context);
        Notice.show(context, shown ? "Apri la tendina e scrivi la domanda nella notifica." : "Attiva le notifiche di Control per chiedere dalla tendina.");
    }

    private QuickKeyView quickKey(String label, String glyph, String description, Runnable action) {
        QuickKeyView key = new QuickKeyView(ui, glyph, description);
        key.setTag("quick:" + glyph);
        key.setTooltipText(label);
        key.setOnClickListener(view -> action.run());
        return key;
    }

    void update(JSONObject snapshot) {
        // Control aperta da una scorciatoia su un'altra sezione: questa si costruisce dopo, già con i dati di adesso.
        if (shield == null) return;
        board.update(snapshot);
        if (arrivals != null) arrivals.show(snapshot);
        renderDiagnosis();
        shield.render(snapshot);
    }

    /** Se va tutto bene non c'è nulla da dire e il riquadro non c'è; un problema ha sempre le sue parole, mai solo un colore. */
    private void renderDiagnosis() {
        Diagnosis diagnosis = dashboard.diagnosis();
        boolean calm = diagnosis.findings.isEmpty();
        if (calm != (presence.getVisibility() == View.GONE)) { presence.setVisibility(calm ? View.GONE : View.VISIBLE); top.follow(); }
        if (calm) return;
        dashboard.setTaggedText("health-summary", diagnosis.headline());
        dashboard.setTaggedText("health-detail", diagnosis.detail());
        if (!said.equals(diagnosis.headline() + diagnosis.detail())) { said = diagnosis.headline() + diagnosis.detail(); top.follow(); }
        int color = diagnosis.critical() ? NexusUi.DANGER_TEXT : InboxSection.WARM;
        View dot = dashboard.findTagged("health-dot");
        if (dot != null) dot.setBackgroundTintList(android.content.res.ColorStateList.valueOf(color));
        View headline = dashboard.findTagged("health-summary");
        if (headline instanceof TextView) ((TextView) headline).setTextColor(diagnosis.critical() ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
    }
}
