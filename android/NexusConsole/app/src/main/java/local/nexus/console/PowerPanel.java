package local.nexus.console;

import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.Glide;
import local.nexus.console.ui.LightLinksView;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.graphics.Color;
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
 * immagini. Lo stesso nucleo ha due facce: «Privato» comanda ciò che è acceso per te, «Pubblico» ciò che
 * possono usare gli altri, con gli stessi tre moduli: si apre soltanto quello che si accende lì. Riavvio e pausa a tempo del motore stanno tra i comandi, solo a motore acceso. Il PC resta fuori: ha il suo comando.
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
    private TextView pc;
    private CommandKeyView core;
    private ControlCoreView heart;
    private LightLinksView links;
    private PublicDoor door;
    private FrameLayout nucleus;
    /** 0 la faccia tua, 1 quella degli altri; in mezzo un'onda passa sul nucleo e sui moduli. */
    private final Glide turning;
    private float turn;
    private boolean stacked;
    /** Come stanno davvero sul PC, qualunque faccia si guardi. */
    private int searchLamp = OFF, imagesLamp = OFF;
    private Button stop, pcAbort;
    private FoldView engineFold, pcFold;
    private int overall;

    /** Un modulo: segno con la sua luce e nome. Acceso, spento e in corso li dice la luce; le parole solo a chi ascolta. */
    private static final class Module {
        final int part;
        final String label, on, off;
        String name;
        final PartPower power;
        LinearLayout box;
        CommandKeyView light;
        TextView words;
        int lamp = -1;
        android.graphics.drawable.GradientDrawable surface;
        android.animation.ValueAnimator dye;
        int fill, stroke;
        float alpha = 1f;

        Module(int part, String label, String on, String off) { this.part = part; this.label = label; this.on = on; this.off = off; power = new PartPower(part); }
    }

    PowerPanel(NexusUi ui, ServiceControls controls, ResourcePanel resources) {
        this.ui = ui;
        this.controls = controls;
        this.resources = resources;
        turning = new Glide(ui.motion(), true, .002f, value -> { turn = value; wave(); });
    }

    // #region Costruzione

    /** Pausa e riavvio del motore, da mettere tra i comandi: si aprono solo a motore acceso. */
    FoldView engineCommands() { return engineFold; }
    LinearLayout build(JSONObject value) {
        card = ui.card();
        card.setTag("services:power");
        // Il nucleo sta sul cielo, senza una scatola attorno.
        card.setBackground(null);
        card.setPadding(0, 0, 0, 0);
        LinearLayout.LayoutParams deckParams = new LinearLayout.LayoutParams(-1, -2);
        deckParams.topMargin = ui.dp(14);
        card.addView(deck(), deckParams);

        // Sceglie quale faccia si guarda; «Accendi tutto» non apre mai agli altri.
        door = new PublicDoor(ui, controls, this::turned);
        LinearLayout.LayoutParams doorParams = new LinearLayout.LayoutParams(-1, -2);
        doorParams.topMargin = ui.dp(8);
        card.addView(door.view(), doorParams);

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
        stacked = ui.context().getResources().getConfiguration().fontScale >= 1.5f;
        // Sugli schermi bassi il nucleo si raccoglie, così i moduli restano in vista sopra il dock.
        int diameter = ui.dp(ui.context().getResources().getConfiguration().screenHeightDp < 720 ? LOW_CORE_DP : CORE_DP), grains = Math.round(diameter * HEART);
        FrameLayout deck = new FrameLayout(ui.context());
        links = new LightLinksView(ui, ui.motion().lowBudget() ? 33L : 0L);
        deck.addView(links, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout column = new LinearLayout(ui.context());
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);

        nucleus = new FrameLayout(ui.context());
        heart = new ControlCoreView(ui.context(), ui.motion());
        heart.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        heart.setRestful(true);
        heart.setOrbit(false);
        heart.setHollow(true, false);
        nucleus.addView(heart, new FrameLayout.LayoutParams(grains, grains, Gravity.CENTER));
        core = new CommandKeyView(ui, diameter).set("power", "Accendi tutto", false, true).clear();
        core.setTag("all:start");
        core.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        core.setOnClickListener(v -> { if (PublicAccess.viewing) toggleOpen(); else toggleAll(); });
        nucleus.addView(core);
        column.addView(nucleus, new LinearLayout.LayoutParams(diameter, diameter));

        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        module(row, ai, "AI", "nexus", "power:ai", stacked, this::tapAi);
        module(row, research, "Web", "browser", "power:research", stacked, this::tapResearch);
        module(row, images, "Immagini", "image", "power:images", stacked, this::tapImages);
        // Il nucleo e il modulo indicato dal dito escono un poco dal loro posto: nessuno li taglia.
        for (android.view.ViewGroup layer : new android.view.ViewGroup[] { nucleus, row, column, deck, card }) layer.setClipChildren(false);
        LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(-1, -2);
        rowParams.topMargin = ui.dp(stacked ? 16 : 22);
        column.addView(row, rowParams);
        deck.addView(column, new FrameLayout.LayoutParams(-1, -2));
        if (stacked) links.setVisibility(View.GONE);
        for (Module part : new Module[] { ai, images, research }) links.link(core, part.box, true);
        aim();
        turning.place(turn = PublicAccess.viewing ? 1f : 0f);
        return deck;
    }

    /** Si è passati all'altra faccia: tutto resta al suo posto, ogni luce dice la cosa nuova. */
    private void turned() {
        float goal = PublicAccess.viewing ? 1f : 0f;
        if (card.isShown()) turning.to(goal, NexusMotion.SPRING); else { turning.place(turn = goal); wave(); }
        render();
    }

    /** L'onda segue la luce dell'interruttore, da una parte all'altra: ogni modulo si raccoglie un poco mentre cambia. */
    private void wave() {
        float at = Math.max(0f, Math.min(1f, turn));
        Module[] order = { ai, research, images };
        for (int index = 0; index < order.length; index++) scale(order[index].box, 1f - .06f * dip(at * 1.5f - index * .25f));
        scale(nucleus, 1f - .1f * dip(at));
        links.invalidate();
    }

    private static float dip(float at) { return (float) Math.sin(Math.PI * Math.max(0f, Math.min(1f, at))); }

    private static void scale(View view, float value) { view.setScaleX(value); view.setScaleY(value); }

    /** Tenendo premuto il nucleo e scorrendo verso un modulo spento si accende solo quello. */
    private void aim() {
        Module[] order = { ai, images, research };
        core.aim(new CommandKeyView.Aim() {
            @Override public boolean can(int index) {
                Module part = order[index];
                return part.lamp == OFF && part.box.isEnabled() && part.box.getVisibility() == View.VISIBLE && (part != ai || PublicAccess.viewing || AiPower.canStart(AiPower.state(snapshot)));
            }

            @Override public void point(int index) {
                if (index >= 0) PowerTouch.point(order[index].part);
                links.aim(index);
                core.setCaption(index < 0 ? "Scorri" : order[index] == ai ? "AI" : order[index] == research ? "Web" : "Immagini");
            }

            @Override public void end(int index) {
                links.aim(-1);
                if (index >= 0) {
                    PowerTouch.choose();
                    links.fire(index);
                    if (order[index] == ai) tapAi();
                    else if (order[index] == research) tapResearch();
                    else tapImages();
                }
                render();
            }

            @Override public void lean(float x, float y) { heart.lean(x, y); }
        }, new String[] { "nexus", "image", "browser" }, ai.box, images.box, research.box);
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
        words.setSingleLine(true);
        words.setEllipsize(TextUtils.TruncateAt.END);
        part.name = name;
        part.words = words;
        words.setPadding(stacked ? ui.dp(14) : 0, stacked ? 0 : ui.dp(8), 0, 0);
        box.addView(words, stacked ? new LinearLayout.LayoutParams(0, -2, 1) : new LinearLayout.LayoutParams(-2, -2));
        part.lamp = -1;
        part.surface = null;
        part.alpha = 1f;
        LinearLayout.LayoutParams params = stacked ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(0, -2, 1);
        if (row.getChildCount() > 0) params.setMargins(stacked ? 0 : ui.dp(8), stacked ? ui.dp(8) : 0, 0, 0);
        row.addView(box, params);
    }

    /** Solo a motore acceso: riavvio, oppure una pausa a tempo che finisce da sola. */
    private LinearLayout engineTools() {
        LinearLayout tools = new LinearLayout(ui.context());
        tools.setOrientation(LinearLayout.VERTICAL);
        TextView label = ui.text("Metti in pausa l'AI per", 12, NexusUi.MUTED);
        label.setPadding(0, 0, 0, ui.dp(8));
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
        tools.setPadding(0, 0, 0, ui.dp(8));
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

    private void tapAi() {
        if (!PublicAccess.viewing) toggleAi();
        else if (ai.lamp == OFF) open(); else controls.closePublic(this::render);
    }

    private void tapResearch() { if (PublicAccess.viewing) allow(PublicAccess.SEARCH, research); else toggleResearch(research.power.ask(research.lamp != ON)); }

    private void tapImages() { if (PublicAccess.viewing) allow(PublicAccess.IMAGES, images); else toggleImages(images.power.ask(images.lamp != ON)); }

    /** Tolto agli altri resta acceso per te; concesso, si accende anche sul PC. Se per loro è ancora tutto chiuso si apre con questa parte sola. */
    private void allow(String name, Module part) {
        if (ai.lamp == OFF) { open(name); return; }
        boolean takes = part.lamp != OFF;
        if (takes || !PublicAccess.shares(snapshot, name)) controls.share(name, !takes, this::render);
        if (!takes) wake(part);
    }

    private void wake(Module part) {
        if (part == research && searchLamp == OFF) toggleResearch(research.power.ask(true));
        if (part == images && imagesLamp == OFF && images.box.getVisibility() == View.VISIBLE) toggleImages(images.power.ask(true));
    }

    /** Il nucleo apre tutto o chiude tutto. Aprire accende anche ciò che serve: una porta aperta su un motore spento non serve a nessuno. */
    private void toggleOpen() {
        if (PublicAccess.shown(snapshot) && AiPower.state(snapshot) != AiPower.PAUSED) controls.closePublic(this::render);
        else open(PublicAccess.ALL);
        render();
    }

    /** Agli altri l'AI con le sole parti indicate. */
    private void open(String... parts) {
        controls.openPublic(parts, () -> {
            if (PublicAccess.open(snapshot)) {
                boolean search = PublicAccess.shares(snapshot, PublicAccess.SEARCH), draw = PublicAccess.shares(snapshot, PublicAccess.IMAGES);
                if (AiPower.canStart(AiPower.state(snapshot))) {
                    if (search && draw) { AllPower.begin(AllPower.ALL_ON); controls.planAll("all-start"); render(); return; }
                    controls.startAi();
                }
                if (search) wake(research);
                if (draw) wake(images);
            }
            render();
        });
    }

    private void toggleResearch(boolean on) { resources.care().switchSearch(on, () -> { research.power.forget(); render(); }); }

    private void toggleImages(boolean on) { resources.switchImages(on, () -> { images.power.forget(); render(); }); }

    // #endregion

    // #region Stato dal vivo

    void update(JSONObject value) {
        snapshot = value;
        render();
    }

    /** Disegna lo stato misurato; finché qualcosa cambia si ridisegna più volte al secondo, così l'arrivo si vede appena c'è. */
    private void render() {
        if (card == null) return;
        int aiState = AiPower.state(snapshot);
        String searchState = AllPower.research(snapshot), imageState = AllPower.images(snapshot);
        overall = AllPower.overall(aiState, searchState, imageState);
        AllPower.observe(overall);
        boolean moving = AllPower.inProgress(), allOn = moving && AllPower.target() == AllPower.ALL_ON;

        renderAi(aiState, moving, allOn);
        boolean others = PublicAccess.viewing;
        searchLamp = research.power.read(searchState);
        show(research, others ? PublicAccess.lamp(snapshot, PublicAccess.SEARCH, searchLamp, aiState) : searchLamp, null, NexusUi.TEXT, !moving && !"unknown".equals(searchState), moving);
        imagesLamp = images.power.read(imageState);
        int lamp = others ? PublicAccess.lamp(snapshot, PublicAccess.IMAGES, imagesLamp, aiState) : imagesLamp;
        long until = AllPower.imagesStopAt(snapshot);
        images.box.setVisibility("none".equals(imageState) ? View.GONE : View.VISIBLE);
        show(images, lamp, !others && lamp == ON && until > 0 ? "Fino " + Formats.clock(until) : null, NexusUi.TEXT, !moving && ("on".equals(imageState) || "off".equals(imageState)), moving);
        if (others) renderOpen(aiState, moving && allOn, !"none".equals(imageState)); else renderCore(aiState, moving, allOn, !"none".equals(imageState));
        // Uguale nelle due facce: passando dall'una all'altra la pagina non si sposta.
        ui.reveal(stop, !moving && overall == AllPower.MIXED);
        engineFold.setOpen(!moving && AiPower.canRestart(aiState));
        boolean opening = door.render(snapshot);
        renderPc();

        card.removeCallbacks(ticker);
        if (moving || opening || research.power.moving() || images.power.moving()) card.postDelayed(ticker, 400L);
    }

    private void renderAi(int state, boolean moving, boolean allOn) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        long until = service == null ? 0L : service.optLong("aiPausedUntil");
        // Durante «Accendi tutto» il motore resta qualche secondo non pronto mentre carica il modello: è attesa, non un guasto.
        boolean changing = state == AiPower.STARTING || state == AiPower.BUSY || moving && (allOn ? state != AiPower.READY : state != AiPower.PAUSED);
        boolean stuck = !changing && state == AiPower.DOWN;
        PowerPace.follow(PowerPace.AI, state == AiPower.READY, changing ? MOVING : state == AiPower.READY ? ON : OFF);
        if (PublicAccess.viewing) {
            show(ai, PublicAccess.lamp(snapshot, state), stuck ? "Non risponde" : null, stuck ? NexusUi.DANGER_TEXT : NexusUi.TEXT, !moving && !stuck && state != AiPower.UNKNOWN, moving || changing);
            return;
        }
        show(ai, changing ? MOVING : state == AiPower.READY ? ON : OFF,
            changing ? null : stuck ? "Non risponde" : state == AiPower.PAUSED && until > System.currentTimeMillis() ? "Fino " + Formats.clock(until) : null,
            stuck ? NexusUi.DANGER_TEXT : NexusUi.TEXT, !moving && (AiPower.canStart(state) || AiPower.canStop(state)), moving || changing);
    }

    /** `text` prende il posto del nome solo quando c'è da sapere qualcosa che la luce non dice. `busy`: aspetta il PC, quindi non risponde al tocco ma non sbiadisce. */
    private void show(Module part, int lamp, String text, int color, boolean usable, boolean busy) {
        String shown = text != null ? text : part.name, spoken = text != null ? text : lamp == MOVING ? "sta cambiando" : lamp == ON ? part.on : part.off;
        if (part.lamp != lamp) {
            part.lamp = lamp;
            part.light.lamps(lamp);
            int fill = lamp == ON ? Color.rgb(7, 35, 36) : lamp == MOVING ? Color.rgb(24, 24, 20) : Color.rgb(5, 17, 18);
            int stroke = lamp == ON ? Color.argb(96, 101, 221, 218) : lamp == MOVING ? Color.argb(84, 246, 205, 160) : Color.argb(26, 132, 190, 192);
            dye(part, fill, stroke);
        }
        pace(part.light, part);
        if (!shown.contentEquals(part.words.getText())) part.words.setText(shown);
        part.words.setTextColor(color);
        part.box.setContentDescription(part.label + (PublicAccess.viewing ? " per gli altri, " : ", ") + spoken);
        boolean enabled = usable && lamp != MOVING;
        part.box.setEnabled(enabled);
        float alpha = enabled || busy || lamp == MOVING ? 1f : .5f;
        if (alpha != part.alpha) {
            part.alpha = alpha;
            if (part.box.isShown() && ui.motion().enabled()) part.box.animate().alpha(alpha).setDuration(ui.motion().duration(NexusMotion.QUICK)).start(); else part.box.setAlpha(alpha);
        }
        part.light.hold(true);
    }

    /** Ogni luce segue il passo della sua parte, uguale sull'anello e sul modulo. */
    private void pace(CommandKeyView light, Module... parts) {
        long[] started = new long[parts.length], expected = new long[parts.length];
        for (int index = 0; index < parts.length; index++) {
            int part = parts[index].part;
            long[] pace = PublicAccess.viewing ? PublicAccess.pace(snapshot, part, AiPower.state(snapshot)) : new long[] { PowerPace.started(part), PowerPace.expected(part) };
            started[index] = pace[0];
            expected[index] = pace[1];
        }
        light.pace(started, expected);
    }

    /** La superficie passa da una tinta all'altra: sostituirla di colpo faceva lampeggiare il modulo. */
    private void dye(Module part, int fill, int stroke) {
        boolean first = part.surface == null;
        if (first) part.box.setBackground(ui.pressable(part.surface = ui.rounded(fill, 20, stroke), Color.rgb(11, 34, 35), 20, false));
        int wasFill = part.fill, wasStroke = part.stroke;
        part.fill = fill;
        part.stroke = stroke;
        if (part.dye != null) part.dye.cancel();
        if (first || !part.box.isShown() || !ui.motion().enabled()) { tint(part.surface, fill, stroke); return; }
        android.animation.ArgbEvaluator mix = new android.animation.ArgbEvaluator();
        part.dye = android.animation.ValueAnimator.ofFloat(0f, 1f);
        part.dye.setDuration(ui.motion().duration(NexusMotion.ENTER));
        part.dye.setInterpolator(ui.motion().standard());
        part.dye.addUpdateListener(run -> {
            float at = (float) run.getAnimatedValue();
            part.fill = (int) mix.evaluate(at, wasFill, fill);
            part.stroke = (int) mix.evaluate(at, wasStroke, stroke);
            tint(part.surface, part.fill, part.stroke);
        });
        part.dye.start();
    }

    private void tint(android.graphics.drawable.GradientDrawable surface, int fill, int stroke) {
        surface.setColors(new int[] { NexusUi.lighten(fill, 10), fill, fill });
        surface.setStroke(ui.dp(1), stroke);
    }

    /** La faccia degli altri: il nucleo apre e chiude, l'anello e i fili dicono che cosa arriva fuori adesso. */
    private void renderOpen(int aiState, boolean rising, boolean withImages) {
        boolean asked = PublicAccess.shown(snapshot), live = PublicAccess.live(snapshot, aiState);
        boolean waits = ai.lamp == MOVING;
        core.set("people", (waits ? "Sta cambiando. " : live ? "Aperta agli altri. " : "Chiusa agli altri. ") + (live || waits && asked ? "Chiudi: resta accesa solo per te" : "Apri la tua AI agli altri per un'ora"), false, true);
        int web = research.lamp, pictures = images.lamp;
        if (withImages) core.lamps(ai.lamp, pictures, web); else core.lamps(ai.lamp, web);
        if (withImages) pace(core, ai, images, research); else pace(core, ai, research);
        links.states(ai.lamp, pictures, web);
        if (!core.aiming()) core.setCaption(waits && rising ? PcPower.span(AllPower.elapsedMs()) : live || waits && asked ? "Chiudi" : "Apri");
        core.setEnabled(aiState != AiPower.UNKNOWN);
        core.hold(waits);
        heart.setMood(waits ? WARM : live ? NexusUi.ACCENT : NexusUi.MUTED, waits ? ControlCoreView.ENERGY_RESPONDING : live ? ControlCoreView.ENERGY_LISTENING : ControlCoreView.ENERGY_IDLE, waits || live ? 1f : .1f, heart.isShown());
    }

    private void renderCore(int aiState, boolean moving, boolean allOn, boolean withImages) {
        boolean on = overall == AllPower.ALL_ON, unknown = overall == AllPower.UNKNOWN;
        boolean part = !moving && (ai.lamp == MOVING && aiState == AiPower.STARTING || research.lamp == MOVING || images.lamp == MOVING);
        boolean rising = moving ? allOn : ai.lamp == MOVING || research.lamp == MOVING && research.power.rising() || images.lamp == MOVING && images.power.rising();
        // Quanto è acceso lo mostrano le luci dell'anello, i fili e i moduli: a voce lo dice il tasto.
        String spoken = moving || part ? rising ? "Accensione in corso. " : "Spegnimento in corso. " : on ? "Tutto acceso. " : overall == AllPower.ALL_OFF ? "Tutto spento. " : overall == AllPower.MIXED ? "In parte acceso. " : "";

        core.set("power", spoken + (on ? "Spegni tutto: motore AI, ricerca web e immagini, dopo la conferma. Il PC resta acceso" : "Accendi tutto: motore AI, ricerca web e immagini sul PC"), false, true);
        if (withImages) core.lamps(ai.lamp, images.lamp, research.lamp); else core.lamps(ai.lamp, research.lamp);
        if (withImages) pace(core, ai, images, research); else pace(core, ai, research);
        links.states(ai.lamp, images.lamp, research.lamp);
        if (!core.aiming()) core.setCaption(moving ? PcPower.span(AllPower.elapsedMs()) : unknown ? "" : on ? "Spegni" : "Accendi");
        core.setEnabled(!moving && !unknown && aiState != AiPower.BUSY);
        core.hold(moving || aiState == AiPower.BUSY);
        boolean waits = moving || ai.lamp == MOVING;
        heart.setMood(waits ? WARM : overall == AllPower.ALL_OFF || unknown ? NexusUi.MUTED : NexusUi.ACCENT,
            waits ? ControlCoreView.ENERGY_RESPONDING : on ? ControlCoreView.ENERGY_LISTENING : ControlCoreView.ENERGY_IDLE,
            waits || on ? 1f : overall == AllPower.MIXED ? .6f : .1f, heart.isShown());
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
