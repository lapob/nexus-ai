package local.nexus.console;

import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.LightLinksView;
import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusUi;

import android.graphics.Color;
import android.os.Build;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Accensione: l'unico posto da cui si accende e si spegne l'AI. Al centro il nucleo di comando, che accende o spegne tutto
 * e porta nell'anello una luce per parte; sotto, collegati da fili di luce, i tre moduli: motore AI, ricerca web e
 * immagini. Riavvio e pausa a tempo del motore compaiono solo a motore acceso. Il PC resta fuori: ha il suo comando.
 */
final class PowerPanel {
    private static final int WARM = CommandKeyView.WARM, OFF = CommandKeyView.OFF, MOVING = CommandKeyView.MOVING, ON = CommandKeyView.ON;
    /** Il nucleo di grani è più largo del tasto: gli gira attorno al segno e alla parola, senza toccarli. */
    private static final int CORE_DP = 184, LOW_CORE_DP = 146;
    private static final float HEART = 1.58f;

    private final NexusUi ui;
    private final ServiceControls controls;
    private final ResourcePanel resources;
    private final Runnable ticker = this::render;
    private final Module ai = new Module(PowerPace.AI, "Motore AI", "Accesa", "Spenta"), research = new Module(PowerPace.RESEARCH, "Ricerca web", "Acceso", "Spento"), images = new Module(PowerPace.IMAGES, "Immagini", "Accese", "Spente");
    private JSONObject snapshot;
    private LinearLayout card;
    private TextView title, pc;
    private CommandKeyView core;
    private ControlCoreView heart;
    private LightLinksView links;
    private Button stop, pcAbort;
    private FoldView engineFold, pcFold;
    private int overall;

    /** Un modulo: segno con la sua luce, nome e stato in una parola. */
    private static final class Module {
        final int part;
        final String label, on, off;
        final PartPower power;
        LinearLayout box;
        CommandKeyView light;
        TextView status;
        int lamp = -1;

        Module(int part, String label, String on, String off) { this.part = part; this.label = label; this.on = on; this.off = off; power = new PartPower(part); }
    }

    PowerPanel(NexusUi ui, ServiceControls controls, ResourcePanel resources) {
        this.ui = ui;
        this.controls = controls;
        this.resources = resources;
    }

    // #region Costruzione

    LinearLayout build(JSONObject value) {
        card = ui.card();
        card.setTag("services:power");
        title = ui.bold(ui.text("", 20, NexusUi.TEXT));
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, ui.dp(4), 0, ui.dp(12));
        title.setTag("all:title");
        title.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        card.addView(title, new LinearLayout.LayoutParams(-1, -2));
        card.addView(deck(), new LinearLayout.LayoutParams(-1, -2));

        // Solo quando è acceso a metà: il nucleo completa l'accensione, questo spegne ciò che resta.
        stop = ui.action("Spegni tutto", "power", NexusUi.DANGER_TEXT, false, true);
        stop.setTag("all:stop");
        stop.setContentDescription("Spegne motore AI, ricerca web e immagini, dopo la conferma. Il PC resta acceso");
        stop.setOnClickListener(v -> controls.planAll("all-stop"));
        LinearLayout.LayoutParams stopParams = new LinearLayout.LayoutParams(-1, -2);
        stopParams.topMargin = ui.dp(10);
        card.addView(stop, stopParams);

        engineFold = new FoldView(ui, false);
        engineFold.body().addView(engineTools(), new LinearLayout.LayoutParams(-1, -2));
        card.addView(engineFold, new LinearLayout.LayoutParams(-1, -2));

        // Spegnimento del PC in attesa dell'AI: si ferma da qui, senza passare dal dock.
        pc = ui.text("", 12, WARM);
        pc.setTag("all:pc");
        pc.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        pc.setPadding(0, ui.dp(10), 0, 0);
        pcFold = new FoldView(ui, false);
        pcFold.body().addView(pc);
        pcAbort = ui.button("Non spegnere il PC", false, false);
        pcAbort.setTag("all:pc-abort");
        pcAbort.setOnClickListener(v -> controls.abortPcPower());
        LinearLayout.LayoutParams abortParams = new LinearLayout.LayoutParams(-1, -2);
        abortParams.topMargin = ui.dp(8);
        pcFold.body().addView(pcAbort, abortParams);
        card.addView(pcFold, new LinearLayout.LayoutParams(-1, -2));
        update(value);
        return card;
    }

    /** Nucleo e moduli sulla stessa griglia: i fili partono dalle luci dell'anello e arrivano al centro di ogni modulo. */
    private FrameLayout deck() {
        // Con caratteri molto grandi i moduli si mettono in colonna; i fili non avrebbero più dove passare.
        boolean stacked = ui.context().getResources().getConfiguration().fontScale >= 1.5f;
        // Sugli schermi bassi il nucleo si raccoglie, così i moduli restano in vista sopra il dock.
        int diameter = ui.dp(ui.context().getResources().getConfiguration().screenHeightDp < 720 ? LOW_CORE_DP : CORE_DP), grains = Math.round(diameter * HEART);
        FrameLayout deck = new FrameLayout(ui.context());
        links = new LightLinksView(ui, ui.motion().lowBudget() ? 33L : 0L);
        deck.addView(links, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout column = new LinearLayout(ui.context());
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);

        FrameLayout nucleus = new FrameLayout(ui.context());
        heart = new ControlCoreView(ui.context(), ui.motion());
        heart.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        heart.setRestful(true);
        heart.setOrbit(false);
        heart.setHollow(true, false);
        nucleus.addView(heart, new FrameLayout.LayoutParams(grains, grains, Gravity.CENTER));
        core = new CommandKeyView(ui, diameter).set("power", "Accendi tutto", false, true).clear();
        core.setTag("all:start");
        core.setOnClickListener(v -> toggleAll());
        nucleus.addView(core);
        column.addView(nucleus, new LinearLayout.LayoutParams(diameter, diameter));

        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        module(row, ai, "AI", "nexus", "power:ai", stacked, this::toggleAi);
        module(row, research, "Web", "browser", "power:research", stacked, () -> toggleResearch(research.power.ask(research.lamp != ON)));
        module(row, images, "Immagini", "image", "power:images", stacked, () -> toggleImages(images.power.ask(images.lamp != ON)));
        // Il nucleo e il modulo indicato dal dito escono un poco dal loro posto: nessuno li taglia.
        for (android.view.ViewGroup layer : new android.view.ViewGroup[] { nucleus, row, column, deck, card }) layer.setClipChildren(false);
        LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(-1, -2);
        rowParams.topMargin = ui.dp(stacked ? 16 : 26);
        column.addView(row, rowParams);
        deck.addView(column, new FrameLayout.LayoutParams(-1, -2));
        if (stacked) links.setVisibility(View.GONE);
        for (Module part : new Module[] { ai, images, research }) links.link(core, part.box, true);
        aim();
        // Il suono sta nell'angolo libero accanto al nucleo: un tocco lo toglie o lo rimette.
        MediaKeyView sound = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.MUTE);
        sound.setTag("power:sound");
        sound.setAlpha(.6f);
        hear(sound, PowerChime.on());
        sound.setOnClickListener(v -> { v.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); hear(sound, PowerChime.toggle()); });
        deck.addView(sound, new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END));
        return deck;
    }

    private static void hear(MediaKeyView sound, boolean on) {
        sound.setOn(!on);
        sound.setContentDescription(on ? "Togli il suono di accensione" : "Rimetti il suono di accensione");
    }

    /** Tenendo premuto il nucleo e scorrendo verso un modulo spento si accende solo quello. */
    private void aim() {
        Module[] order = { ai, images, research };
        core.aim(new CommandKeyView.Aim() {
            @Override public boolean can(int index) {
                Module part = order[index];
                return part.lamp == OFF && part.box.isEnabled() && part.box.getVisibility() == View.VISIBLE && (part != ai || AiPower.canStart(AiPower.state(snapshot)));
            }

            @Override public void point(int index) {
                if (index >= 0) PowerTouch.point(order[index].part);
                links.aim(index);
                core.setCaption(index < 0 ? "Scorri" : order[index] == ai ? "AI" : order[index] == research ? "Web" : "Immagini");
            }

            @Override public void end(int index) {
                links.aim(-1);
                if (index >= 0) {
                    if (order[index] == ai) toggleAi();
                    else if (order[index] == research) toggleResearch(research.power.ask(true));
                    else toggleImages(images.power.ask(true));
                }
                render();
            }
        }, ai.box, images.box, research.box);
    }

    private void module(LinearLayout row, Module part, String name, String glyph, String tag, boolean stacked, Runnable action) {
        LinearLayout box = part.box = new LinearLayout(ui.context());
        box.setOrientation(stacked ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        box.setGravity(stacked ? Gravity.CENTER_VERTICAL : Gravity.CENTER_HORIZONTAL);
        box.setPadding(ui.dp(stacked ? 14 : 4), ui.dp(12), ui.dp(stacked ? 14 : 4), ui.dp(12));
        box.setTag(tag);
        box.setFocusable(true);
        box.setDefaultFocusHighlightEnabled(false);
        box.setOnClickListener(v -> { v.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); action.run(); render(); });
        box.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setClassName("android.widget.Switch");
                info.setCheckable(true);
                info.setChecked(part.lamp == ON);
            }
        });
        part.light = new CommandKeyView(ui, ui.dp(58)).set(glyph, "", false, true).asLight();
        box.addView(part.light, new LinearLayout.LayoutParams(-2, -2));
        TextView words = ui.bold(ui.text(name, !stacked && ui.context().getResources().getConfiguration().fontScale > 1.15f ? 13 : 14, NexusUi.TEXT));
        words.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        words.setMaxLines(1);
        part.status = ui.text("", 12, NexusUi.MUTED);
        part.status.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        // Una riga sola, sempre presente: nulla si sposta mentre lo stato cambia.
        part.status.setSingleLine(true);
        part.status.setEllipsize(TextUtils.TruncateAt.END);
        if (stacked) {
            LinearLayout lines = new LinearLayout(ui.context());
            lines.setOrientation(LinearLayout.VERTICAL);
            lines.setPadding(ui.dp(14), 0, 0, 0);
            lines.addView(words);
            lines.addView(part.status);
            box.addView(lines, new LinearLayout.LayoutParams(0, -2, 1));
        } else {
            words.setPadding(0, ui.dp(8), 0, ui.dp(1));
            box.addView(words, new LinearLayout.LayoutParams(-2, -2));
            box.addView(part.status, new LinearLayout.LayoutParams(-2, -2));
        }
        part.lamp = -1;
        LinearLayout.LayoutParams params = stacked ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1);
        if (row.getChildCount() > 0) params.setMargins(stacked ? 0 : ui.dp(8), stacked ? ui.dp(8) : 0, 0, 0);
        row.addView(box, params);
    }

    /** Solo a motore acceso: riavvio, oppure una pausa a tempo che finisce da sola. */
    private LinearLayout engineTools() {
        LinearLayout tools = new LinearLayout(ui.context());
        tools.setOrientation(LinearLayout.VERTICAL);
        TextView label = ui.text("Pausa", 12, NexusUi.MUTED);
        label.setPadding(0, ui.dp(14), 0, ui.dp(6));
        tools.addView(label);
        LinearLayout row = ui.buttons();
        for (int minutes : new int[] { 60, 120, 240 }) {
            Button choice = ui.button((minutes / 60) + " h", false, false);
            choice.setTag("ai:pause-" + minutes);
            choice.setContentDescription("Spegni il motore AI per " + (minutes == 60 ? "1 ora" : (minutes / 60) + " ore") + ", poi si riaccende da solo");
            choice.setOnClickListener(v -> controls.planAiPause(minutes));
            row.addView(choice);
        }
        tools.addView(row, new LinearLayout.LayoutParams(-1, -2));
        Button restart = ui.action("Riavvia motore AI", "restart", Color.rgb(142, 211, 211), false, false);
        restart.setTag("ai:restart");
        restart.setContentDescription("Riavvia solo il motore AI, dopo la conferma");
        restart.setOnClickListener(v -> controls.planAi("ai-restart"));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(8);
        tools.addView(restart, params);
        return tools;
    }

    // #endregion

    // #region Comandi

    /** Spento o a metà: accende ciò che manca, subito. Tutto acceso: spegne, dopo la conferma. */
    private void toggleAll() {
        if (overall == AllPower.ALL_ON) { controls.planAll("all-stop"); return; }
        AllPower.begin(AllPower.ALL_ON);
        controls.planAll("all-start");
        render();
    }

    /** Accendere non toglie nulla e parte subito; spegnere passa dalla conferma con lo sblocco del telefono. */
    private void toggleAi() {
        int state = AiPower.state(snapshot);
        if (AiPower.canStart(state)) controls.startAi();
        else if (AiPower.canStop(state)) controls.planAi("ai-stop");
    }

    private void toggleResearch(boolean on) { resources.care().switchSearch(on, () -> { research.power.forget(); render(); }); }

    private void toggleImages(boolean on) { resources.switchImages(on, () -> { images.power.forget(); render(); }); }

    // #endregion

    // #region Stato dal vivo

    void update(JSONObject value) {
        snapshot = value;
        render();
    }

    /** Disegna lo stato misurato; finché qualcosa cambia si ridisegna ogni secondo. */
    private void render() {
        if (card == null) return;
        int aiState = AiPower.state(snapshot);
        String searchState = AllPower.research(snapshot), imageState = AllPower.images(snapshot);
        overall = AllPower.overall(aiState, searchState, imageState);
        AllPower.observe(overall);
        boolean moving = AllPower.inProgress(), allOn = moving && AllPower.target() == AllPower.ALL_ON;

        renderAi(aiState, moving, allOn);
        int lamp = research.power.read(searchState);
        show(research, lamp, lamp == MOVING ? changing(research.power.rising()) : "unknown".equals(searchState) ? "Verifico…"
            : "fallback".equals(searchState) ? "Wikipedia" : null, NexusUi.MUTED, !moving && !"unknown".equals(searchState), moving);
        lamp = images.power.read(imageState);
        long until = AllPower.imagesStopAt(snapshot);
        images.box.setVisibility("none".equals(imageState) ? View.GONE : View.VISIBLE);
        show(images, lamp, lamp == MOVING ? changing(images.power.rising()) : "unknown".equals(imageState) ? "Verifico…"
            : "busy".equals(imageState) ? "Disegna…" : lamp == ON && until > 0 ? "Fino " + Formats.clock(until) : null, NexusUi.MUTED,
            !moving && ("on".equals(imageState) || "off".equals(imageState)), moving);
        renderCore(aiState, moving, allOn, !"none".equals(imageState));
        engineFold.setOpen(!moving && AiPower.canRestart(aiState));
        renderPc();

        card.removeCallbacks(ticker);
        if (moving || AllPower.recentResult() != AllPower.UNKNOWN || research.power.moving() || images.power.moving()) card.postDelayed(ticker, 1_000L);
    }

    private static String changing(boolean rising) { return rising ? "Accendo…" : "Spengo…"; }

    private void renderAi(int state, boolean moving, boolean allOn) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        long until = service == null ? 0L : service.optLong("aiPausedUntil");
        // Durante «Accendi tutto» il motore resta qualche secondo non pronto mentre carica il modello: è attesa, non un guasto.
        boolean changing = state == AiPower.STARTING || state == AiPower.BUSY || moving && (allOn ? state != AiPower.READY : state != AiPower.PAUSED);
        boolean stuck = !changing && state == AiPower.DOWN;
        PowerPace.follow(PowerPace.AI, state == AiPower.READY, changing ? MOVING : state == AiPower.READY ? ON : OFF);
        show(ai, changing ? MOVING : state == AiPower.READY ? ON : OFF,
            changing ? moving ? changing(allOn) : state == AiPower.STARTING ? "Accendo…" : "Attendi…" : stuck ? "Non risponde" : state == AiPower.UNKNOWN ? "Verifico…"
            : state == AiPower.PAUSED && until > System.currentTimeMillis() ? "Fino " + Formats.clock(until) : null,
            stuck ? NexusUi.DANGER_TEXT : NexusUi.MUTED, !moving && (AiPower.canStart(state) || AiPower.canStop(state)), moving || changing);
    }

    /** `text` nullo: basta dire acceso o spento. `busy`: aspetta il PC, quindi non risponde al tocco ma non sbiadisce. */
    private void show(Module part, int lamp, String text, int color, boolean usable, boolean busy) {
        String words = text != null ? text : lamp == ON ? part.on : part.off;
        if (part.lamp != lamp) {
            part.lamp = lamp;
            part.light.lamps(lamp);
            int fill = lamp == ON ? Color.rgb(7, 35, 36) : lamp == MOVING ? Color.rgb(24, 24, 20) : Color.rgb(5, 17, 18);
            int stroke = lamp == ON ? Color.argb(96, 101, 221, 218) : lamp == MOVING ? Color.argb(84, 246, 205, 160) : Color.argb(26, 132, 190, 192);
            part.box.setBackground(ui.pressable(ui.rounded(fill, 20, stroke), NexusUi.lighten(fill, 6), 20, false));
        }
        part.light.pace(new long[] { PowerPace.started(part.part) }, new long[] { PowerPace.expected(part.part) });
        if (!words.contentEquals(part.status.getText())) part.status.setText(words);
        part.status.setTextColor(lamp == MOVING ? WARM : lamp == ON && text == null ? NexusUi.ACCENT : color);
        part.box.setContentDescription(part.label + ", " + words);
        boolean enabled = usable && lamp != MOVING;
        part.box.setEnabled(enabled);
        part.box.setAlpha(enabled || busy || lamp == MOVING ? 1f : .5f);
        part.light.hold(true);
    }

    private void renderCore(int aiState, boolean moving, boolean allOn, boolean withImages) {
        boolean on = overall == AllPower.ALL_ON, unknown = overall == AllPower.UNKNOWN;
        int result = AllPower.recentResult();
        boolean part = !moving && (ai.lamp == MOVING && aiState == AiPower.STARTING || research.lamp == MOVING || images.lamp == MOVING);
        boolean rising = moving ? allOn : ai.lamp == MOVING || research.lamp == MOVING && research.power.rising() || images.lamp == MOVING && images.power.rising();
        String heading = moving || part ? rising ? "Accensione in corso" : "Spegnimento in corso"
            : on ? result == overall ? "Acceso in " + PcPower.span(AllPower.resultMs()) : "Tutto acceso"
            : overall == AllPower.ALL_OFF ? result == overall ? "Spento in " + PcPower.span(AllPower.resultMs()) : "Tutto spento"
            : overall == AllPower.MIXED ? "In parte acceso" : "Verifico lo stato…";
        if (!heading.contentEquals(title.getText())) title.setText(heading);
        title.setTextColor(moving || part ? WARM : NexusUi.TEXT);

        if (withImages) core.lamps(ai.lamp, images.lamp, research.lamp); else core.lamps(ai.lamp, research.lamp);
        core.pace(withImages ? new long[] { PowerPace.started(PowerPace.AI), PowerPace.started(PowerPace.IMAGES), PowerPace.started(PowerPace.RESEARCH) } : new long[] { PowerPace.started(PowerPace.AI), PowerPace.started(PowerPace.RESEARCH) },
            withImages ? new long[] { PowerPace.expected(PowerPace.AI), PowerPace.expected(PowerPace.IMAGES), PowerPace.expected(PowerPace.RESEARCH) } : new long[] { PowerPace.expected(PowerPace.AI), PowerPace.expected(PowerPace.RESEARCH) });
        links.states(ai.lamp, images.lamp, research.lamp);
        if (!core.aiming()) core.setCaption(moving ? PcPower.span(AllPower.elapsedMs()) : unknown ? "" : on ? "Spegni" : "Accendi");
        core.setContentDescription(on ? "Spegni tutto: motore AI, ricerca web e immagini, dopo la conferma. Il PC resta acceso" : "Accendi tutto: motore AI, ricerca web e immagini sul PC");
        core.setEnabled(!moving && !unknown && aiState != AiPower.BUSY);
        core.hold(moving || aiState == AiPower.BUSY);
        boolean waits = moving || ai.lamp == MOVING;
        heart.setMood(waits ? WARM : overall == AllPower.ALL_OFF || unknown ? NexusUi.MUTED : NexusUi.ACCENT,
            waits ? ControlCoreView.ENERGY_RESPONDING : on ? ControlCoreView.ENERGY_LISTENING : ControlCoreView.ENERGY_IDLE,
            waits || on ? 1f : overall == AllPower.MIXED ? .6f : .1f, heart.isShown());
        ui.reveal(stop, !moving && overall == AllPower.MIXED);
    }

    private void renderPc() {
        JSONObject pending = PcPower.pending(snapshot);
        boolean waiting = pending != null && "idle".equals(pending.optString("mode"));
        boolean restart = pending != null && "restart".equals(pending.optString("action"));
        pcFold.setOpen(pending != null);
        if (pending == null) return;
        long left = PcPower.serverLeft(snapshot, pending);
        boolean timer = pending != null && "timer".equals(pending.optString("mode"));
        // Gli ultimi secondi non bastano per l'impronta: il tasto resta solo finché serve davvero.
        pcAbort.setVisibility(waiting || left > 12_000L ? View.VISIBLE : View.GONE);
        pc.setText((restart ? "Il PC si riavvia " : "Il PC si spegne ") + (waiting ? "appena l'AI ha finito di rispondere." : timer ? "alle " + Formats.clock(System.currentTimeMillis() + left) + "." : "tra pochi secondi."));
        pcAbort.setText(restart ? "Non riavviare il PC" : "Non spegnere il PC");
    }

    // #endregion
}
