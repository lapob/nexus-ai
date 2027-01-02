package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.Glide;
import local.nexus.console.ui.HoldGesture;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.ToTopView;
import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

/**
 * La scena dell'orologio: anello al bordo, nucleo e pagine. Tutto dipende da tre numeri (pagina, apertura della domanda,
 * ritorno Indietro) e {@link #layoutScene} li traduce in posizioni: dito, ghiera e animazioni muovono gli stessi
 * numeri, quindi un gesto interrotto riparte da dov'è. Solo trasformazioni, nessuna misura rifatta mentre si muove.
 */
@SuppressLint("ViewConstructor")
final class WatchScene extends FrameLayout {
    interface Listener {
        void onPage(int page);
        /** Vero se la domanda aperta si può lasciare con Indietro. */
        boolean onLeaveStage();
        void onStageLeft();
        /** Dal nucleo non si torna più indietro: lo stesso gesto tira fuori il menu. */
        void onMenu(float x, float y);
        /** Corona girata all'indietro sulla prima pagina: le app aperte. */
        void onSwitch();
        void onVolume(int percent, boolean settled);
        /** Dito tenuto fermo in una pagina, nel punto dato. */
        void onHeld(float x, float y);
    }

    private static final float CORE_BASE = .6f, STAGE_Y = .235f, STAGE_SCALE = .62f, ALONE_SCALE = 1.16f;
    /** 0 il nucleo lascia posto a testi e tasti, 1 è solo e sta al centro dello schermo. */
    private float alone;
    private static final float ROTARY_STEP = .85f;

    final WatchPages pages;
    private final Motion motion;
    private final NexusUi ui;
    private final Listener listener;
    private final int size, slop;
    private final WatchSky sky;
    private final WatchDial dial;
    private final WatchStage stage;
    private final ToTopView toTop;
    /** Nucleo, pagine, fogli e domanda: tutto ciò che si muove passa da qui, e al bordo si scioglie. */
    private final WatchLens lens;
    private final FrameLayout coreHolder;
    private final ControlCoreView core;
    private final HoldGesture hold;
    private final ImageView badge;
    private final TextView counter;
    /** {@code returning}: quanto la pagina ha già lasciato il posto al nucleo, da 0 a 1. */
    private float position = WatchPages.CORE, stageOpen, returning, resist;
    private int page = WatchPages.CORE;
    private boolean asking;
    private int stageTone = NexusUi.ACCENT;
    /** Elenco delle app: finché ha strada scorre lui, ai suoi estremi si torna a cambiare pagina. */
    private android.widget.AbsListView list;
    /** Ogni cosa che si muove nella scena, dito compreso: cambiando idea a metà strada curva, non riparte. */
    private final Glide pager, stager, returner, sheeter, loner, yielder;

    WatchScene(NexusUi ui, int size, WatchPages.Commands commands, Listener listener) {
        super(ui.context());
        this.ui = ui;
        this.motion = ui.motion();
        this.size = size;
        this.listener = listener;
        slop = ViewConfiguration.get(ui.context()).getScaledTouchSlop();
        pager = new Glide(motion, false, .001f, value -> { position = value; layoutScene(); });
        pager.place(position);
        stager = new Glide(motion, false, .001f, value -> { stageOpen = value; layoutScene(); });
        returner = new Glide(motion, true, .001f, value -> { returning = Math.max(0f, Math.min(1f, value)); layoutScene(); });
        sheeter = new Glide(motion, false, .001f, value -> { sheetOpen = value; layoutScene(); if (sheet == null && value <= .001f) clearSheet(); });
        loner = new Glide(motion, false, .001f, value -> { alone = value; layoutScene(); });
        yielder = new Glide(motion, false, .001f, value -> { resist = value; layoutScene(); });
        sky = new WatchSky(ui.context(), motion);
        addView(sky, new LayoutParams(size, size));
        dial = new WatchDial(ui.context(), motion, WatchPages.COUNT);
        addView(dial, new LayoutParams(size, size));
        lens = new WatchLens(ui.context());
        addView(lens, new LayoutParams(size, size));
        coreHolder = new FrameLayout(ui.context());
        core = new ControlCoreView(ui.context(), motion);
        coreHolder.addView(core, new LayoutParams(-1, -1));
        badge = new ImageView(ui.context());
        badge.setAlpha(0f);
        coreHolder.addView(badge, new LayoutParams(ui.dp(38), ui.dp(38), Gravity.CENTER));
        counter = ui.bold(ui.text("", 34, NexusUi.TEXT));
        counter.setAlpha(0f);
        coreHolder.addView(counter, new LayoutParams(-2, -2, Gravity.CENTER));
        int base = Math.round(size * CORE_BASE);
        lens.addView(coreHolder, new LayoutParams(base, base));
        coreHolder.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        hold = new HoldGesture(coreHolder, core);
        coreHolder.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        hold.set(null, null, null, null);
        core.setRestful(true);
        pages = new WatchPages(ui, size, commands);
        for (View view : pages.pages) lens.addView(view, new LayoutParams(size, size));
        stage = new WatchStage(ui, size);
        lens.addView(stage, new LayoutParams(size, size));
        toTop = new ToTopView(ui, Math.round(size * .165f), this::scroller, this::toTop);
        LayoutParams low = new LayoutParams(toTop.size(), toTop.size(), Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        low.topMargin = Math.round(size * TOP_Y - toTop.size() / 2f);
        addView(toTop, low);
        getViewTreeObserver().addOnScrollChangedListener(this::followTop);
        // Il nucleo sta sopra le pagine solo per ricevere il tocco: le pagine vuote lo lasciano passare.
        layoutScene();
    }

    // #region Stato

    int page() { return page; }
    boolean asking() { return asking; }
    WatchDial dial() { return dial; }
    WatchSky sky() { return sky; }
    void setList(android.widget.AbsListView value) { list = value; }

    /** `command`: attorno al nucleo c'è già il tasto con le sue luci, quindi l'orbita si toglie e il centro si apre per il segno. */
    void setCore(int tone, float energy, float life, boolean command) {
        commanding = command;
        core.setMood(tone, energy, life, motion.enabled());
        if (!asking) dressCore();
        sky.setGlow(WatchPages.CORE, tone, .25f + .45f * life);
    }

    /** La luce dietro ai valori del PC è il suo sforzo: ciano quando è tranquillo, ambra e poi rossa quando non lo è. */
    void setLoad(float load) { for (int page : new int[] { WatchPages.PC, WatchPages.SYSTEM }) sky.setGlow(page, LoadTone.color(load), .3f + .5f * load); }

    /** Il PC ha smesso di faticare. */
    void calm() { sky.relax(); }

    private boolean commanding;

    private void dressCore() {
        core.setOrbit(!commanding);
        core.setHollow(commanding, motion.enabled());
    }

    void lean(float x, float y) { core.lean(x, y); }

    void setRing(long from, long until) { core.setRing(from, until); }

    /** Il nucleo si forma adesso, da solo e grande: è la prima cosa che si vede di Control. */
    void awaken() { core.awaken(); }

    /** Apre una domanda o ne aggiorna il contenuto: il nucleo sale e cambia tinta, le pagine arretrano. */
    void ask(WatchStage.Spec spec) {
        closeSheet();
        boolean moving = motion.enabled();
        stageTone = spec.tone;
        stage.show(spec, asking && stageOpen > .5f);
        core.setMood(spec.tone, spec.energy, spec.life, moving);
        core.setOrbit(true);
        core.setSteps(spec.done, spec.steps);
        core.setPc(spec.pc);
        coreHolder.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_YES);
        dressCentre(spec, moving);
        coreHolder.setContentDescription(spec.title.isEmpty() ? spec.said : spec.title);
        hold.set(null, null, spec.hold, spec.holdLabel);
        core.setRestful(false);
        float goal = spec.bare() ? 1f : 0f;
        if (!asking) { loner.place(alone = goal); asking = true; animateStage(1f); }
        else loner.to(goal, NexusMotion.SPRING);
    }

    private String centre = "";

    /** Al centro un segno o un numero: quello di prima se ne va del tutto, poi arriva l'altro. Uguale a prima, resta fermo. */
    private void dressCentre(WatchStage.Spec spec, boolean moving) {
        String next = spec.badge != null ? spec.badge + spec.tone : spec.counter != null ? "#" : "";
        boolean swaps = !next.equals(centre), busy = moving && (badge.getAlpha() > 0f || counter.getAlpha() > 0f);
        centre = next;
        if (!swaps) { if (spec.counter != null) setCounter(spec.counter); return; }
        fade(badge, false);
        fade(counter, false);
        Runnable arrive = () -> {
            if (!next.equals(centre)) return;
            core.setHollow(!next.isEmpty(), moving);
            if (spec.badge != null) badge.setImageDrawable(new NexusGlyphDrawable(motion, spec.badge, ControlCoreView.blend(spec.tone, Color.WHITE, .55f), ui.dp(38)));
            if (spec.counter != null) setCounter(spec.counter);
            if (!next.isEmpty()) fade(spec.badge != null ? badge : counter, true);
        };
        if (busy) postDelayed(arrive, motion.duration(NexusMotion.QUICK)); else arrive.run();
    }

    void setCounter(String text) { if (!text.contentEquals(counter.getText())) counter.setText(text); }

    void closeStage() {
        if (!asking) return;
        asking = false;
        centre = "";
        hold.set(null, null, null, null);
        coreHolder.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        dressCore();
        core.setRing(0L, 0L);
        core.setRestful(true);
        fade(badge, false);
        fade(counter, false);
        animateStage(0f);
    }

    private void fade(View view, boolean shown) {
        view.animate().cancel();
        if (motion.enabled()) view.animate().alpha(shown ? 1f : 0f).setDuration(motion.duration(shown ? NexusMotion.ENTER : NexusMotion.QUICK)).start();
        else view.setAlpha(shown ? 1f : 0f);
    }

    void go(int target) {
        int next = Math.max(0, Math.min(WatchPages.COUNT - 1, target));
        if (next != page) { page = next; WatchTouch.feel(WatchTouch.STEP); listener.onPage(next); }
        pager.to(next, NexusMotion.SPRING);
    }

    private void animateStage(float goal) { stager.to(goal, NexusMotion.SPRING); }

    // #endregion

    // #region Foglio

    private WatchSheet sheet;
    /** Fogli attraversati per arrivare a quello aperto: Indietro li ripercorre. */
    private final java.util.ArrayDeque<WatchSheet> trail = new java.util.ArrayDeque<>();
    private float sheetOpen;
    /** Il foglio aperto copre anche l'anello. */
    private boolean veils;

    boolean showing(WatchSheet value) { return sheet == value; }

    /** Il foglio cresce dal punto toccato; la pagina sotto si allontana. */
    void openSheet(WatchSheet value, View from) {
        int[] spot = new int[2], home = new int[2];
        from.getLocationInWindow(spot);
        getLocationInWindow(home);
        openSheet(value, spot[0] - home[0] + from.getWidth() / 2f, spot[1] - home[1] + from.getHeight() / 2f);
    }

    /** Da un foglio all'altro si passa sul posto, senza tornare alla pagina. */
    void openSheet(WatchSheet value, float x, float y) {
        if (asking || sheet == value) return;
        // Tornando a un foglio già attraversato la strada si accorcia, altrimenti si allunga.
        if (sheet != null) { sheeter.place(sheetOpen = .6f); if (trail.contains(value)) while (trail.pop() != value) { } else trail.push(sheet); }
        clearSheet();
        sheet = value;
        // Solo la scheda di un valore vive dentro l'anello.
        veils = !(value instanceof WatchMetrics);
        View view = value.view();
        lens.addView(view, lens.indexOfChild(stage), new LayoutParams(size, size));
        view.setPivotX(x);
        view.setPivotY(y);
        animateSheet(1f);
    }

    /** Dal menu si arriva dritti alla pagina: quelle in mezzo non passano davanti. */
    void jump(int target) {
        if (target != page) {
            returner.place(returning = 0f);
            page = target;
            pager.place(position = target);
            listener.onPage(target);
            // Senza un foglio o una domanda da chiudere nessuna animazione ridisegnerebbe la pagina.
            layoutScene();
        }
        closeSheet();
    }

    void closeSheet() {
        if (sheet == null) return;
        sheet = null;
        trail.clear();
        dial.setChosen(-1);
        animateSheet(0f);
    }

    private void animateSheet(float goal) { sheeter.to(goal, NexusMotion.SPRING); }

    // Al centro in basso, dove le righe già sfumano verso il bordo.
    private static final float TOP_Y = .888f;

    /** «Torna in cima» segue l'elenco davanti, pagina o foglio che sia; mentre una scena passa si fa da parte. */
    private void followTop() {
        android.widget.AbsListView now = scroller();
        boolean still = sheet != null ? sheetOpen > .97f : returning == 0f && Math.abs(position - page) < .03f && sheetOpen < .03f;
        View first = now == null || now.getChildCount() == 0 ? null : now.getChildAt(0);
        if (asking || first == null || first.getHeight() == 0) { toTop.follow(false, 0f); return; }
        float gone = now.getFirstVisiblePosition() + (now.getPaddingTop() - first.getTop()) / (float) first.getHeight(), road = now.getCount() - now.getChildCount() + 1f;
        // Solo se fuori vista c'è almeno un altro schermo di voci: altrimenti in cima ci si torna con un dito.
        boolean isLong = now.getCount() >= 2 * now.getChildCount();
        toTop.follow(still && isLong && gone > .9f && now.canScrollVertically(-1), now.canScrollVertically(1) ? gone / Math.max(1f, road) : 1f);
    }

    private void toTop() {
        android.widget.AbsListView now = scroller();
        if (now == null) return;
        removeCallbacks(roll);
        owed = 0f;
        WatchTouch.feel(WatchTouch.PRESS);
        if (motion.enabled()) now.smoothScrollToPositionFromTop(0, 0, 420); else now.setSelection(0);
    }

    private View sheetView() {
        View view = lens.getChildAt(lens.indexOfChild(stage) - 1);
        return view == pages.pages[WatchPages.COUNT - 1] ? null : view;
    }

    private void clearSheet() { View view = sheetView(); if (view != null) lens.removeView(view); }

    // #endregion

    // #region Posizioni

    private void layoutScene() {
        float open = Math.max(0f, Math.min(1f, stageOpen)), covered = Math.max(0f, Math.min(1f, sheetOpen));
        View cover = sheetView();
        if (cover != null) {
            cover.setAlpha(covered * covered * (1f - open));
            cover.setScaleX(.42f + .58f * sheetOpen);
            cover.setScaleY(.42f + .58f * sheetOpen);
        }
        for (int index = 0; index < WatchPages.COUNT; index++) {
            View view = pages.pages[index];
            // Tornando, la pagina esce a destra e il nucleo arriva da sinistra, senza passare per quelle in mezzo.
            boolean arrives = returning > 0f && index == WatchPages.CORE;
            float away = arrives ? 0f : index - position, near = arrives ? returning : (1f - Math.min(1f, Math.abs(away))) * (1f - returning);
            // Tra una pagina e l'altra niente trasparenza e una misura sola: scorrono intere, una dopo l'altra come su un nastro.
            // Le parole della pagina se ne vanno prima che arrivino quelle della domanda: mai due scritte nello stesso punto.
            float alpha = (near > 0f ? 1f : 0f) * Math.max(0f, 1f - 2.4f * open) * (1f - covered) * (1f - covered);
            boolean shown = alpha > .004f;
            if (shown != (view.getVisibility() == VISIBLE)) view.setVisibility(shown ? VISIBLE : INVISIBLE);
            if (!shown) continue;
            float scale = (1f - .08f * open) * (1f + .12f * covered);
            view.setAlpha(alpha);
            WatchLens.focus(view, motion.enabled() ? Math.max(covered, open) : 0f);
            view.setTranslationX(arrives ? (returning - 1f) * size : returning * size + (across ? away * size : 0f));
            view.setTranslationY(across ? 0f : away * size);
            WatchPages.drift(pages.pages[index], across ? 0f : away, size);
            view.setScaleX(scale);
            view.setScaleY(scale);
        }
        float home = Math.max(returning, 1f - Math.min(1f, Math.abs(position - WatchPages.CORE))), alpha = Math.max((home > 0f ? 1f : 0f) * (1f - covered) * (1f - covered), open);
        boolean coreShown = alpha > .004f;
        if (coreShown != (coreHolder.getVisibility() == VISIBLE)) coreHolder.setVisibility(coreShown ? VISIBLE : INVISIBLE);
        if (coreShown) {
            // Il nucleo e il tasto che ha davanti sono una cosa sola: stessa scala, stessa strada della pagina.
            float away = returning > 0f ? 0f : WatchPages.CORE - position, homeScale = 1f + .12f * covered, atHome = homeScale * WatchPages.CORE_SIZE / .42f, scale = atHome + (STAGE_SCALE + (ALONE_SCALE - STAGE_SCALE) * alone - atHome) * stageOpen;
            float homeY = .5f + (WatchPages.CORE_Y - .5f + pages.coreDrift() / size) * homeScale + (across ? 0f : away), y = homeY + (STAGE_Y + (.5f - STAGE_Y) * alone - homeY) * stageOpen, half = size * CORE_BASE / 2f;
            coreHolder.setAlpha(alpha);
            coreHolder.setScaleX(scale);
            coreHolder.setScaleY(scale);
            coreHolder.setTranslationX(size / 2f - half + (returning > 0f ? returning - 1f : across ? away : 0f) * size * (1f - open));
            coreHolder.setTranslationY(size * y - half);
        }
        boolean stageShown = open > .004f;
        if (stageShown != (stage.getVisibility() == VISIBLE)) stage.setVisibility(stageShown ? VISIBLE : INVISIBLE);
        if (stageShown) {
            stage.setAlpha(open * open);
            stage.setTranslationY((1f - open) * size * .16f);
        }
        focusEdges(open, covered);
        // Sotto un elenco o il menu l'anello si spegne: arrivano fino al bordo.
        dial.setPlace(position, open, veils ? covered : 0f, covered, returning);
        sky.setPlace(position + (WatchPages.CORE - position) * returning, returning > 0f ? position > WatchPages.CORE ? 1 : -1 : across ? 1 : 0, open, stageTone, alone);
        setTranslationX(resist * size * .1f);
        if (toTop != null) followTop();
    }

    /** Al bordo c'è qualcosa mentre una scena passa, e sempre dove un elenco scorre. */
    private void focusEdges(float open, float covered) {
        if (!motion.enabled()) { lens.set(0f, 0f); return; }
        float between = Math.abs(position - Math.round(position)), lists = Math.max(0f, 1f - Math.abs(position - WatchPages.APPS)) * (1f - returning) * (1f - covered);
        float moving = Math.max(Math.min(1f, 4f * between), Math.max(passing(returning), passing(covered)));
        lens.set(moving * (1f - open), Math.max(lists, sheet != null && sheet.list() != null ? covered : 0f) * (1f - open));
    }

    private static float passing(float at) { return Math.min(1f, 4f * at * (1f - at)); }

    // #endregion

    // #region Dito e ghiera

    private static final int NONE = 0, PAGING = 1, BACK = 2, VOLUME = 3, STEP = 4, HELD = 5, MENU = 6;
    private int gesture = NONE;
    private float downX, downY, startPosition;
    /** Verso sinistra si va avanti di una pagina ovunque, anche sopra l'elenco delle app. */
    private boolean sideways;
    /** Le pagine passano di fianco invece che in verticale: vale finché non sono ferme. */
    private boolean across;
    private VelocityTracker velocity;

    /** Il dito è sceso sull'anello del volume: lungo l'anello lo gira, di traverso è uno dei soliti gesti. */
    private boolean ring;
    private float pressX, pressY;
    private final Runnable held = this::hold;

    private void hold() {
        if (gesture != NONE || asking || sheet != null || local.nexus.console.ui.CommandKeyView.aimingNow()) return;
        gesture = HELD;
        WatchTouch.feel(WatchTouch.EDGE);
        listener.onHeld(pressX, pressY);
    }

    /** La pressione lunga si conta qui: un elenco che scorre tiene i movimenti per sé. */
    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN) {
            pressX = event.getX();
            pressY = event.getY();
            postDelayed(held, ViewConfiguration.getLongPressTimeout() + 100L);
        } else if (action != MotionEvent.ACTION_MOVE || Math.hypot(event.getX() - pressX, event.getY() - pressY) > slop) removeCallbacks(held);
        return super.dispatchTouchEvent(event);
    }

    private boolean onVolumeRing(float x, float y) {
        return !asking && sheet == null && page == WatchPages.AUDIO && pages.volume() >= 0 && Math.hypot(x - size / 2f, y - size / 2f) > size * .405f;
    }

    @Override public boolean onInterceptTouchEvent(MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                downX = event.getX();
                downY = event.getY();
                gesture = NONE;
                if (velocity != null) velocity.recycle();
                velocity = VelocityTracker.obtain();
                track(event);
                if (returner.running() && returner.goal() == 1f) arrived();
                if (pager.running()) { boolean aside = across; pager.place(position); begin(PAGING); sideways = across = aside; return true; }
                ring = onVolumeRing(downX, downY);
                return ring;
            case MotionEvent.ACTION_MOVE: track(event); return decide(event);
            // Dopo una pressione lunga alzare il dito non preme anche ciò che c'era sotto.
            default: return gesture == HELD;
        }
    }

    /** Le coordinate della scena si spostano con lei: per la velocità e il gesto Indietro contano quelle dello schermo. */
    private void track(MotionEvent event) {
        MotionEvent screen = MotionEvent.obtain(event);
        screen.setLocation(event.getRawX(), event.getRawY());
        velocity.addMovement(screen);
        screen.recycle();
    }

    private boolean decide(MotionEvent event) {
        if (gesture != NONE) return true;
        float dx = event.getX() - downX, dy = event.getY() - downY;
        if (ring) {
            float x = downX - size / 2f, y = downY - size / 2f;
            if (Math.hypot(dx, dy) <= slop) return false;
            if (Math.abs(dx * y - dy * x) >= Math.abs(dx * x + dy * y)) { begin(VOLUME); return true; }
        }
        if (dx > slop && dx > Math.abs(dy) * 1.2f) begin(asking || sheet != null || page != WatchPages.CORE ? BACK : MENU);
        else if (!asking && sheet == null && -dx > slop && -dx > Math.abs(dy) * 1.2f) { begin(PAGING); sideways = across = true; }
        else if (sheet != null) { if (sheet.list() == null && Math.abs(dy) > slop && Math.abs(dy) > Math.abs(dx)) begin(STEP); }
        else if (!asking && Math.abs(dy) > slop && Math.abs(dy) > Math.abs(dx) && !listScrolls(dy < 0 ? 1 : -1)) begin(PAGING);
        if (gesture == NONE) return false;
        // Il movimento parte dalla soglia: né scatti, né strada persa quando uno scorrimento veloce arriva in pochi passi.
        downX += Math.signum(dx) * Math.min(Math.abs(dx), slop);
        downY += Math.signum(dy) * Math.min(Math.abs(dy), slop);
        return true;
    }

    private android.widget.AbsListView scroller() { return sheet != null ? sheet.list() : page == WatchPages.APPS ? list : null; }

    private boolean listScrolls(int direction) { android.widget.AbsListView now = scroller(); return now != null && now.canScrollVertically(direction); }

    private float owed;
    private long listMovedAt;
    private float haste = 1f;
    /** La corona scorre l'elenco come una ruota: ogni scatto aggiunge strada, smaltita con dolcezza fotogramma dopo fotogramma. */
    private final Runnable roll = new Runnable() {
        @Override public void run() {
            int step = Math.round(Math.abs(owed) < 2f || !motion.enabled() ? owed : owed * .34f);
            if (step == 0 || !listScrolls(step > 0 ? 1 : -1)) { owed = 0f; return; }
            owed -= step;
            scroller().scrollListBy(step);
            postOnAnimation(this);
        }
    };

    private void begin(int kind) {
        gesture = kind;
        sideways = across = false;
        startPosition = position;
        if (kind == BACK) { stager.place(stageOpen); returner.place(returning); sheeter.place(sheetOpen); }
        // Il menu esce dal bordo insieme al dito.
        else if (kind == MENU) { listener.onMenu(0f, size / 2f); sheeter.place(sheetOpen = 0f); }
    }

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_DOWN || velocity == null) return true;
        track(event);
        if (gesture == NONE && action == MotionEvent.ACTION_MOVE && !decide(event)) return true;
        if (gesture == NONE) {
            if (ring && action == MotionEvent.ACTION_UP) turnVolume(event.getX(), event.getY(), true);
            return true;
        }
        float dy = event.getY() - downY, dx = event.getRawX() - downX;
        // Anche l'ultimo tratto, quello che arriva alzando il dito.
        if (action != MotionEvent.ACTION_CANCEL) {
            if (gesture == PAGING) {
                float wanted = startPosition - (sideways ? dx : dy) / size;
                // Verso destra è Indietro: di fianco si va solo avanti.
                if (sideways) wanted = Math.max((float) Math.floor(startPosition), wanted);
                // Oltre la prima e l'ultima pagina la scena resiste e torna.
                float last = WatchPages.COUNT - 1;
                position = wanted < 0 ? wanted * .3f : wanted > last ? last + (wanted - last) * .3f : wanted;
                pager.follow(position);
            } else if (gesture == BACK) {
                float amount = Math.max(0f, Math.min(1f, dx / size));
                if (asking) { if (listener.onLeaveStage()) stager.follow(stageOpen = 1f - amount); else yielder.follow(resist = amount); }
                else if (sheet != null) sheeter.follow(sheetOpen = 1f - amount);
                else returner.follow(returning = amount);
            } else if (gesture == MENU) sheeter.follow(sheetOpen = Math.max(0f, Math.min(1f, dx / (size * .6f))));
            else if (gesture == VOLUME && action == MotionEvent.ACTION_MOVE) turnVolume(event.getX(), event.getY(), false);
            layoutScene();
        }
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
            velocity.computeCurrentVelocity(1000);
            float seconds = Math.max(.016f, (event.getEventTime() - event.getDownTime()) / 1000f);
            finish(action == MotionEvent.ACTION_CANCEL, speed(velocity.getXVelocity(), dx / seconds), speed(velocity.getYVelocity(), dy / seconds), dx, event);
            velocity.recycle();
            velocity = null;
            gesture = NONE;
        }
        return true;
    }

    /** Con lo schermo in affanno le ultime coordinate arrivano tardi e Android misura zero: allora vale la velocità di tutto il gesto. */
    private static float speed(float last, float whole) { return Math.abs(last) < 1f ? whole : last; }

    private void finish(boolean cancelled, float speedX, float speedY, float dx, MotionEvent event) {
        float fling = size * 1.1f;
        if (gesture == PAGING) {
            if (sideways) speedY = speedX;
            // La pagina resta attaccata al dito: basta portarla via per un terzo e prosegue da sola.
            float gone = position - page;
            int nearest = Math.abs(gone) > .3f ? page + (gone > 0f ? 1 : -1) : page;
            if (!cancelled && Math.abs(speedY) > fling) {
                // Un colpo di dito cambia pagina nel suo verso; se torna indietro sullo stesso gesto, annulla.
                if (speedY < 0) nearest = position < page ? page : page + 1;
                else nearest = position > page ? page : page - 1;
            }
            go(Math.max(page - 1, Math.min(page + 1, nearest)));
        } else if (gesture == BACK) {
            boolean leave = !cancelled && (dx > size * .38f && speedX > -fling || speedX > fling);
            if (leave) back();
            else if (asking) { animateStage(1f); relax(); }
            else if (sheet != null) animateSheet(1f);
            else returner.to(0f, NexusMotion.SPRING);
        } else if (gesture == MENU) {
            if (!cancelled && (dx > size * .22f && speedX > -fling || speedX > fling)) { WatchTouch.feel(WatchTouch.STEP); animateSheet(1f); } else closeSheet();
        } else if (gesture == STEP) {
            float dy = event.getY() - downY;
            if (!cancelled && sheet != null && Math.abs(dy) > slop) sheet.step(dy < 0 ? 1 : -1);
        } else if (gesture == VOLUME) turnVolume(event.getX(), event.getY(), true);
    }

    /**
     * Indietro, dal gesto o dal tasto, risale di un gradino: domanda, foglio, foglio di prima, pagina, nucleo. Dal nucleo
     * apre il menu. Non chiude mai Control: per quello c'è la corona.
     */
    void back() {
        if (asking) { if (listener.onLeaveStage()) listener.onStageLeft(); relax(); return; }
        if (sheet != null) {
            if (trail.isEmpty()) closeSheet();
            else openSheet(trail.peek(), size / 2f, size / 2f);
            return;
        }
        if (page == WatchPages.CORE) { listener.onMenu(0f, size / 2f); return; }
        pager.place(position = page);
        page = WatchPages.CORE;
        WatchTouch.feel(WatchTouch.STEP);
        listener.onPage(WatchPages.CORE);
        returner.to(1f, NexusMotion.SPRING, this::arrived);
    }

    /** Il nucleo è già al suo posto: la posizione lo raggiunge senza che si veda. */
    private void arrived() {
        returner.place(returning = 0f);
        pager.place(position = page);
        layoutScene();
    }

    /** La schermata che non si può lasciare cede un poco e torna. */
    private void relax() { if (resist != 0f) yielder.to(0f, NexusMotion.SPRING); }

    /** Al ritorno in primo piano la scena è al suo posto. */
    void settle() {
        yielder.place(resist = 0f);
        stager.place(stageOpen = asking ? 1f : 0f);
        arrived();
    }

    /** L'arco del volume parte in basso a sinistra (130°) e gira per 280°. */
    private void turnVolume(float x, float y, boolean settled) {
        double angle = Math.toDegrees(Math.atan2(y - size / 2f, x - size / 2f));
        double turned = ((angle - 130) % 360 + 360) % 360;
        // Nello spazio vuoto in basso vale l'estremo più vicino.
        int percent = turned > 320 ? 0 : (int) Math.round(Math.min(280, turned) / 2.8);
        // Dal muto al massimo passando sotto non si salta mai.
        if (Math.abs(percent - pages.volume()) > 45 && !settled) return;
        if (!settled || Math.abs(percent - pages.volume()) <= 45) showVolume(percent);
        listener.onVolume(pages.volume(), settled);
    }

    void showVolume(int percent) {
        if (percent != pages.volume() && percent % 5 == 0) WatchTouch.feel(WatchTouch.FINE);
        pages.showLevel(percent);
        dial.setVolume(percent, pages.muted());
        glowVolume(percent, pages.muted());
    }

    /** Il colore della copertina: anello del volume e tasti dell'audio. */
    void setTone(int tone) { dial.setTone(tone); pages.setTone(tone); }

    /** Più è alto il volume, più luce c'è dietro ai comandi. */
    void glowVolume(int percent, boolean muted) { sky.setGlow(WatchPages.AUDIO, muted ? WatchStage.WARM : sky.coverTone(), .15f + Math.max(0, percent) / 100f * .6f); }

    private float turned;
    private long lastTurn, pagedAt, sensedAt;

    /** Ghiera o corona: volume nella pagina Audio, sensori nel Sistema, altrimenti una pagina per scatto; prima della prima ci sono le app aperte. */
    boolean rotate(float axis) {
        if (asking) return true;
        long now = android.os.SystemClock.uptimeMillis();
        if (now - lastTurn > 400L) turned = 0f;
        lastTurn = now;
        float forward = -axis;
        if (sheet == null && page == WatchPages.CORE && pages.held()) {
            turned += forward;
            if (Math.abs(turned) < ROTARY_STEP) return true;
            pages.turn(turned > 0 ? 1 : -1);
            turned = 0f;
            pagedAt = now;
            return true;
        }
        // Chi sta sfogliando le pagine passa oltre; il volume si muove solo con un giro nuovo, a pagina ferma.
        if (sheet == null && page == WatchPages.AUDIO && pages.volume() >= 0 && now - pagedAt > 600L) {
            turned += forward * 4f;
            int steps = (int) turned;
            if (steps == 0) return true;
            turned -= steps;
            showVolume(Math.max(0, Math.min(100, pages.volume() + steps)));
            listener.onVolume(pages.volume(), false);
            return true;
        }
        // Nel sistema la corona passa da un sensore all'altro; finita l'orbita torna a cambiare pagina.
        if (sheet == null && page == WatchPages.SYSTEM && now - pagedAt > 600L) {
            turned += forward;
            if (Math.abs(turned) < ROTARY_STEP) return true;
            int step = turned > 0 ? 1 : -1;
            if (pages.sensors.step(step)) { turned = 0f; sensedAt = now; return true; }
            if (now - sensedAt < 600L) { turned = 0f; sensedAt = now; return true; }
            turned -= forward;
        }
        // Lo stesso vale per l'elenco delle app: chi sta girando pagina non ci resta dentro.
        if (listScrolls(forward > 0 ? 1 : -1) && (sheet != null || now - pagedAt > 600L)) {
            removeCallbacks(roll);
            // Girando in fretta la corona fa più strada: un elenco lungo si attraversa in pochi giri.
            long gap = now - listMovedAt;
            haste = gap > 160L ? 1f : Math.min(2.6f, haste + (gap < 70L ? .16f : 0f));
            owed += forward * haste * ViewConfiguration.get(getContext()).getScaledVerticalScrollFactor();
            listMovedAt = now;
            postOnAnimation(roll);
            return true;
        }
        // Arrivati in cima all'elenco, lo stesso giro di corona non deve anche cambiare pagina.
        if (page == WatchPages.APPS && sheet == null && now - listMovedAt < 600L) { listMovedAt = now; return true; }
        turned += forward;
        if (Math.abs(turned) < ROTARY_STEP) return true;
        int step = turned > 0 ? 1 : -1;
        turned = 0f;
        if (sheet != null) { sheet.step(step); return true; }
        if (page == 0 && step < 0) {
            // Chi arriva in cima girando si ferma lì: le app si aprono solo con un giro nuovo.
            if (now - pagedAt > 600L) listener.onSwitch(); else pagedAt = now;
            return true;
        }
        pagedAt = now;
        if (!pager.running()) across = false;
        go(page + step);
        return true;
    }

    // #endregion
}