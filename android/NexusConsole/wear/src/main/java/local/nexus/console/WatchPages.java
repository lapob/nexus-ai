package local.nexus.console;

import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.LightLinksView;
import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Surge;
import local.nexus.motion.NexusMotion;

import android.graphics.Color;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

/**
 * Le quattro pagine dell'orologio, disegnate sulla forma tonda: ogni elemento ha il suo posto in frazioni del diametro,
 * così la stessa pagina entra uguale in un orologio piccolo e in uno grande. L'ordine va dal più usato; le app chiudono la
 * fila perché il loro elenco scorre. Ciò che si regola di rado sta in {@link WatchSettings}.
 */
final class WatchPages {
    static final int CORE = 0, PC = 1, AUDIO = 2, APPS = 3, COUNT = 4;
    /** Altezza del nucleo, in frazioni del diametro: la scena vi porta i suoi grani. */
    static final float CORE_Y = .415f;

    interface Commands {
        void toggleAi();
        void toggleAll();
        /** Una parte sola: ricerca web o immagini. */
        void toggleSearch(boolean on);
        void toggleImages(boolean on);
        void power(boolean shutdown);
        void media(String op, Object value);
        void timer(View from);
        void metric(int index, View from);
        void outputs(View from);
        /** Il dito tira il nucleo verso una parte. */
        void lean(float x, float y);
    }

    final FrameLayout[] pages = new FrameLayout[COUNT];
    private final NexusUi ui;
    private final int size;
    private final Commands commands;
    private final TextView[] values = new TextView[4];
    private final Surge surge = new Surge(4);
    private TextView clock, state, hint, track, artist, level, name, uptime;
    private WatchKey all, engine, search, images;
    private View enginePart, searchPart, imagesPart;
    private boolean known;
    private final PartPower searchPower = new PartPower(PowerPace.RESEARCH), imagesPower = new PartPower(PowerPace.IMAGES);
    private LightLinksView links;
    private JSONObject latest;
    /** Mentre qualcosa cambia la pagina si rilegge da sola, senza aspettare i dati successivi. */
    private final Runnable again = () -> power(latest, AiPower.state(latest));
    private MediaKeyView previous, play, next, mute, output;
    private WatchKey timer;
    private String planned = "";
    private boolean playing, muted;
    private int volume = -1;

    WatchPages(NexusUi ui, int size, Commands commands) {
        this.ui = ui;
        this.size = size;
        this.commands = commands;
        for (int index = 0; index < COUNT; index++) pages[index] = new FrameLayout(ui.context());
        core(pages[CORE]);
        pc(pages[PC]);
        audio(pages[AUDIO]);
    }

    // #region Costruzione

    /** Posto di un elemento e quanto se ne scosta mentre la pagina passa. */
    private static final class Spot { float base, drift, x, y; }

    /** Sposta il centro di un elemento già al suo posto; la scala è quella con cui si vede lì. */
    private void move(View view, float x, float y, float scale) {
        Spot spot = (Spot) view.getTag();
        spot.x = x;
        spot.y = y;
        view.setScaleX(scale);
        view.setScaleY(scale);
        settle(view, spot, size);
    }

    private static void settle(View view, Spot spot, int size) {
        view.setTranslationX(size * spot.x - view.getWidth() / 2f - view.getLeft());
        spot.base = size * spot.y - view.getHeight() / 2f - view.getTop();
        view.setTranslationY(spot.base + spot.drift);
    }

    /** Gli elementi non viaggiano in blocco: chi sta davanti nel verso del movimento parte prima, gli altri lo seguono. */
    static void drift(FrameLayout page, float away, int size) {
        int count = page.getChildCount();
        for (int index = 0; index < count; index++) {
            View child = page.getChildAt(index);
            // I fili uniscono tasti che ora si scostano: si spengono appena la pagina si muove.
            if (child instanceof LightLinksView) {
                float shown = Math.max(0f, 1f - 5f * Math.abs(away));
                if (shown != child.getAlpha()) { child.setAlpha(shown); child.invalidate(); }
                continue;
            }
            if (!(child.getTag() instanceof Spot)) continue;
            Spot spot = (Spot) child.getTag();
            float drift = away * size * .055f * Math.min(6, away > 0 ? index : count - 1 - index);
            if (drift == spot.drift) continue;
            spot.drift = drift;
            child.setTranslationY(spot.base + drift);
        }
    }

    /** Centro dell'elemento in frazioni del diametro; larghezza 0 = quella che gli serve. */
    static void place(FrameLayout parent, View view, int size, float centerX, float centerY, float width) {
        parent.addView(view, new FrameLayout.LayoutParams(width == 0f ? -2 : Math.round(size * width), -2));
        Spot spot = new Spot();
        spot.x = centerX;
        spot.y = centerY;
        view.setTag(spot);
        view.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            settle(v, spot, size);
        });
    }

    private TextView line(int sp, int color, boolean strong) {
        TextView view = ui.text("", sp, color);
        if (strong) ui.bold(view);
        view.setGravity(Gravity.CENTER);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    /** Nucleo e comando insieme: il tasto sta sui grani vivi della scena, con una luce per ogni parte e ciascuna parte sotto. */
    private void core(FrameLayout page) {
        links = new LightLinksView(ui, WatchKey.WAIT_FRAME_MS);
        page.addView(links, new FrameLayout.LayoutParams(size, size));
        clock = line(13, NexusUi.MUTED, false);
        place(page, clock, size, .5f, .078f, .3f);
        state = line(15, NexusUi.TEXT, true);
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        // Finché ci si collega le parole stanno sotto il nucleo intero; con il tasto e le sue parti salgono in alto.
        place(page, state, size, .5f, .735f, .7f);
        hint = line(12, NexusUi.MUTED, false);
        place(page, hint, size, .5f, .82f, .6f);
        all = new WatchKey(ui, Math.round(size * .38f)).set("power", "Accendi tutto", false, true).lamps(WatchKey.OFF, WatchKey.OFF, WatchKey.OFF);
        all.clear();
        all.setOnClickListener(view -> commands.toggleAll());
        place(page, all, size, .5f, CORE_Y, 0f);
        engine = part("nexus");
        engine.setOnClickListener(view -> commands.toggleAi());
        search = part("browser");
        search.setOnClickListener(view -> commands.toggleSearch(searchPower.ask(!search.isSelected())));
        images = part("image");
        images.setOnClickListener(view -> commands.toggleImages(imagesPower.ask(!images.isSelected())));
        place(page, enginePart = named(engine, "AI"), size, .215f, .65f, 0f);
        place(page, searchPart = named(search, "Web"), size, .5f, .795f, 0f);
        place(page, imagesPart = named(images, "Immagini"), size, .785f, .65f, 0f);
        for (WatchKey key : new WatchKey[] { engine, images, search }) links.link(all, key, false);
        aim();
        for (View view : new View[] { links, all, enginePart, searchPart, imagesPart }) view.setVisibility(View.INVISIBLE);
    }

    /** Prima della prima lettura c'è solo il nucleo; poi il comando e le sue parti gli crescono attorno. */
    private void unfold() {
        if (known) return;
        known = true;
        move(state, .5f, .152f, 1f);
        for (View view : new View[] { links, all, enginePart, searchPart, imagesPart }) view.setVisibility(View.VISIBLE);
        grow();
    }

    /** Il tasto, poi le parti una dopo l'altra. */
    void grow() {
        if (!known || !ui.motion().enabled()) return;
        View[] order = { all, enginePart, searchPart, imagesPart };
        for (int index = 0; index < order.length; index++) {
            order[index].setScaleX(.6f);
            order[index].setScaleY(.6f);
            order[index].animate().scaleX(1f).scaleY(1f).setStartDelay(index * 45L).setDuration(ui.motion().duration(NexusMotion.SPRING)).setInterpolator(ui.motion().spring()).start();
        }
    }

    /** Di quanto il tasto si scosta mentre la pagina passa: il nucleo della scena lo segue. */
    float coreDrift() { return ((Spot) all.getTag()).drift; }

    /** Tenendo premuto il tasto grande e scorrendo verso una parte spenta si accende solo quella. */
    private void aim() {
        WatchKey[] order = { engine, images, search };
        String[] names = { "Solo AI", "Solo immagini", "Solo web" };
        all.aim(new CommandKeyView.Aim() {
            @Override public boolean can(int part) {
                return !order[part].isSelected() && order[part].isEnabled() && order[part].isShown() && (order[part] != engine || AiPower.canStart(AiPower.state(latest)));
            }

            @Override public void point(int part) {
                if (part >= 0) PowerTouch.point(part);
                links.aim(part);
                set(state, part < 0 ? "Scorri o gira" : names[part]);
            }

            @Override public void end(int part) {
                links.aim(-1);
                if (part >= 0) {
                    PowerTouch.choose();
                    links.fire(part);
                    order[part].callOnClick();
                }
                power(latest, AiPower.state(latest));
            }

            @Override public void lean(float x, float y) { commands.lean(x, y); }
        }, new String[] { "nexus", "image", "browser" }, engine, images, search);
    }

    /** Il dito è fermo sul nucleo: la corona sceglie al posto suo. */
    boolean held() { return all.touched(); }
    void turn(int step) { all.turn(step); }

    private WatchKey part(String glyph) { return new WatchKey(ui, Math.round(size * .195f)).set(glyph, "", false, true).lamps(WatchKey.OFF); }

    private View named(WatchKey key, String label) {
        LinearLayout column = new LinearLayout(ui.context());
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        column.addView(key, new LinearLayout.LayoutParams(-2, -2));
        TextView words = line(11, NexusUi.MUTED, false);
        words.setText(label);
        words.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams params = ui.wrapBlock();
        params.width = -2;
        params.topMargin = ui.dp(1);
        column.addView(words, params);
        return column;
    }

    /** Il comando non è partito: le luci tornano a dire soltanto ciò che è misurato. */
    void forget() { searchPower.forget(); imagesPower.forget(); }

    private static void light(WatchKey key, String label, int lamp, boolean usable, boolean busy) {
        key.lamps(lamp);
        key.hold(busy || lamp == WatchKey.MOVING);
        key.setSelected(lamp == WatchKey.ON);
        key.setEnabled(usable && lamp != WatchKey.MOVING);
        key.setContentDescription(label + (lamp == WatchKey.ON ? ": acceso. Tocca per spegnere" : lamp == WatchKey.OFF ? ": spento. Tocca per accendere" : ": sta cambiando"));
    }

    private void audio(FrameLayout page) {
        track = line(15, NexusUi.TEXT, true);
        artist = line(12, NexusUi.MUTED, false);
        place(page, track, size, .5f, .23f, .66f);
        place(page, artist, size, .5f, .32f, .7f);
        previous = key(MediaKeyView.PREVIOUS, "Brano precedente", "previous");
        play = key(MediaKeyView.PLAY, "Riproduci", "toggle");
        next = key(MediaKeyView.NEXT, "Brano successivo", "next");
        place(page, previous, size, .23f, .52f, 0f);
        place(page, play, size, .5f, .52f, 0f);
        place(page, next, size, .77f, .52f, 0f);
        level = line(13, NexusUi.TEXT, false);
        place(page, level, size, .5f, .685f, .5f);
        mute = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.MUTE);
        mute.setOnClickListener(view -> commands.media("mute", !muted));
        place(page, mute, size, .39f, .84f, 0f);
        output = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.OUTPUT);
        output.setContentDescription("Scegli dove si sente");
        output.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); commands.outputs(view); });
        place(page, output, size, .61f, .84f, 0f);
        hush(1f);
    }

    /** 0 in ascolto, 1 in silenzio. */
    private float hush = 1f;
    private android.animation.ValueAnimator hushing;
    private boolean silent = true;

    /** In silenzio il volume è il protagonista e restano tre tasti lungo la cornice; appena qualcosa suona torna il telecomando. */
    private void hush(boolean value) {
        if (value == silent) return;
        silent = value;
        if (hushing != null) hushing.cancel();
        if (!ui.motion().enabled() || !level.isShown()) { hush(value ? 1f : 0f); return; }
        hushing = android.animation.ValueAnimator.ofFloat(hush, value ? 1f : 0f);
        hushing.setDuration(ui.motion().duration(NexusMotion.SPRING));
        hushing.setInterpolator(ui.motion().emphasized());
        hushing.addUpdateListener(animation -> hush((float) animation.getAnimatedValue()));
        hushing.start();
    }

    private void hush(float at) {
        hush = at;
        move(track, .5f, mix(.23f, .565f, at), mix(1f, .86f, at));
        move(level, .5f, mix(.685f, .4f, at), mix(1f, 3f, at));
        move(play, .5f, mix(.52f, .825f, at), 1f);
        move(mute, mix(.39f, .275f, at), mix(.84f, .755f, at), 1f);
        move(output, mix(.61f, .725f, at), mix(.84f, .755f, at), 1f);
        for (MediaKeyView side : new MediaKeyView[] { previous, next }) {
            side.setVisibility(at > .99f ? View.INVISIBLE : View.VISIBLE);
            side.setAlpha(Math.max(0f, 1f - 2f * at));
            move(side, .5f + (side == next ? .27f : -.27f) * (1f - .4f * at), .52f, 1f - .3f * at);
        }
    }

    private static float mix(float from, float to, float at) { return from + (to - from) * at; }

    private MediaKeyView key(int kind, String label, String op) {
        MediaKeyView key = new MediaKeyView(ui.context(), ui.motion(), kind);
        key.setContentDescription(label);
        key.setOnClickListener(view -> {
            if (kind == MediaKeyView.PLAY) play.setOn(!playing);
            commands.media(op, null);
        });
        return key;
    }

    private static final String[] METRICS = { "CPU", "GPU", "RAM", "VRAM" };
    /** I quattro valori da sinistra a destra, ognuno accanto al suo quarto d'anello. */
    private static final int[] METRIC_ORDER = { WatchDial.RAM, WatchDial.CPU, WatchDial.GPU, WatchDial.VRAM };
    private static final float[] METRIC_ANGLE = { 199f, 248f, 292f, 341f }, POWER_ANGLE = { 138f, 90f, 42f };
    private static final float ORBIT = .33f;

    /** Tutto il PC in una pagina che segue la cornice: i valori ad arco in alto, i comandi ad arco in basso, il nome al centro. */
    private void pc(FrameLayout page) {
        for (int place = 0; place < METRIC_ORDER.length; place++) orbit(page, value(METRIC_ORDER[place]), METRIC_ANGLE[place], .21f);
        name = line(15, NexusUi.TEXT, true);
        place(page, name, size, .5f, .525f, .62f);
        uptime = line(12, NexusUi.MUTED, false);
        place(page, uptime, size, .5f, .603f, .34f);
        int diameter = Math.round(size * .2f);
        WatchKey restart = new WatchKey(ui, diameter).set("restart", "Riavvia il computer, dopo la conferma", false, true);
        WatchKey shutdown = new WatchKey(ui, diameter).set("power", "Spegni il computer, dopo la conferma", true, true);
        timer = new WatchKey(ui, diameter).set("timer", "Spegni il PC tra un po'", false, false);
        restart.setOnClickListener(view -> commands.power(false));
        shutdown.setOnClickListener(view -> commands.power(true));
        timer.setOnClickListener(commands::timer);
        orbit(page, restart, POWER_ANGLE[0], 0f);
        orbit(page, timer, POWER_ANGLE[1], 0f);
        orbit(page, shutdown, POWER_ANGLE[2], 0f);
    }

    /** Un posto sull'orbita interna: gradi in senso orario, zero a destra. */
    private void orbit(FrameLayout page, View view, float degrees, float width) {
        double angle = Math.toRadians(degrees);
        place(page, view, size, .5f + ORBIT * (float) Math.cos(angle), .5f + ORBIT * (float) Math.sin(angle), width);
    }

    private View value(int index) {
        LinearLayout cell = new LinearLayout(ui.context());
        cell.setOrientation(LinearLayout.VERTICAL);
        cell.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView label = line(11, NexusUi.MUTED, false);
        label.setText(METRICS[index]);
        values[index] = line(19, NexusUi.TEXT, true);
        cell.addView(label);
        cell.addView(values[index]);
        cell.setFocusable(true);
        cell.setBackground(ui.pressable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT), NexusUi.SURFACE, 18, false));
        cell.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); commands.metric(index, view); });
        return cell;
    }

    // #endregion

    // #region Dati

    void setClock(String time) { set(clock, time); }

    /** Prima della prima lettura: il nucleo dice cosa sta succedendo, le altre pagine restano vuote, mai con zeri finti. */
    void setWaiting(String title, String detail) { if (known) return; set(state, title); set(hint, detail); }

    void update(JSONObject s) {
        int ai = AiPower.state(s);
        unfold();
        set(hint, "");
        int[] percent = WatchMetrics.percents(s);
        for (int index = 0; index < 4; index++) {
            ui.motion().countTo(values[index], percent[index], "%");
            if (surge.rises(index, percent[index], android.os.SystemClock.uptimeMillis())) Surge.beat(ui.motion(), values[index]);
            values[index].setTextColor(percent[index] >= 90 && index != WatchDial.VRAM ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
        }
        power(s, ai);

        set(name, Formats.workstationDisplayName(s));
        planned = WatchTimer.planned(s);
        set(uptime, planned.isEmpty() ? Formats.formatUptime(s.optLong("uptimeSeconds")) : planned.replaceFirst("^.*alle", "Alle"));
        uptime.setTextColor(planned.isEmpty() ? NexusUi.MUTED : WatchStage.WARM);
        timer.set("timer", planned.isEmpty() ? "Spegni il PC tra un po'" : planned + ". Tocca per cambiare", false, !planned.isEmpty());
    }

    private void power(JSONObject s, int ai) {
        String research = AllPower.research(s), drawing = AllPower.images(s);
        int overall = AllPower.overall(ai, research, drawing);
        AllPower.observe(overall);
        boolean busy = AllPower.inProgress(), allOn = busy && AllPower.target() == AllPower.ALL_ON, present = !"none".equals(drawing);
        int engineLamp = ai == AiPower.READY && (!busy || allOn) ? WatchKey.ON : ai == AiPower.PAUSED && !allOn ? WatchKey.OFF : WatchKey.MOVING;
        int searchLamp = searchPower.read(research), imagesLamp = imagesPower.read(drawing);
        light(engine, "Motore AI", engineLamp, !busy, busy);
        // Se non risponde si può comunque spegnere e riaccendere.
        if (!busy && (AiPower.canStart(ai) || AiPower.canStop(ai))) engine.setEnabled(true);
        light(search, "Ricerca web", searchLamp, !busy && !"unknown".equals(research), busy);
        light(images, "Immagini", imagesLamp, !busy && ("on".equals(drawing) || "off".equals(drawing)), busy);
        String soon = WatchTimer.planned(s);
        imagesPart.setVisibility(present ? View.VISIBLE : View.INVISIBLE);
        if (present) all.lamps(engineLamp, imagesLamp, searchLamp); else all.lamps(engineLamp, searchLamp);
        links.states(engineLamp, imagesLamp, searchLamp);
        PowerPace.follow(PowerPace.AI, ai == AiPower.READY, engineLamp);
        WatchKey[] keys = { engine, images, search };
        long[] started = new long[PowerPace.COUNT], expected = new long[PowerPace.COUNT];
        for (int part = 0; part < PowerPace.COUNT; part++) {
            started[part] = PowerPace.started(part);
            expected[part] = PowerPace.expected(part);
            keys[part].pace(new long[] { started[part] }, new long[] { expected[part] });
        }
        all.pace(present ? started : new long[] { started[0], started[2] }, present ? expected : new long[] { expected[0], expected[2] });
        all.hold(busy);
        latest = s;
        all.removeCallbacks(again);
        if (busy || searchPower.moving() || imagesPower.moving()) all.postDelayed(again, 1_000L);
        all.setContentDescription(overall == AllPower.ALL_ON ? "Spegni tutto" : "Accendi tutto");
        all.setEnabled(!busy && overall != AllPower.UNKNOWN);
        if (all.aiming()) return;
        boolean part = !busy && (searchPower.moving() || imagesPower.moving());
        int result = AllPower.recentResult();
        set(state, busy ? (allOn ? "Accendo, " : "Spengo, ") + PcPower.span(AllPower.elapsedMs())
            : part ? searchPower.moving() && searchPower.rising() || imagesPower.moving() && imagesPower.rising() ? "Accendo…" : "Spengo…"
            : ai == AiPower.STARTING || ai == AiPower.DOWN || ai == AiPower.BUSY ? title(ai)
            : !soon.isEmpty() ? soon.replaceFirst("^.*alle", "PC fino alle")
            : overall == AllPower.ALL_ON ? result == overall ? "Acceso in " + PcPower.span(AllPower.resultMs()) : "Tutto acceso"
            : overall == AllPower.ALL_OFF ? result == overall ? "Spento in " + PcPower.span(AllPower.resultMs()) : "Tutto spento"
            : overall == AllPower.MIXED ? "In parte acceso" : "Verifico…");
        state.setTextColor(busy || part || !soon.isEmpty() || ai == AiPower.STARTING || ai == AiPower.DOWN ? WatchStage.WARM : NexusUi.TEXT);
    }

    /** Null: il PC non ha un desktop aperto, quindi nessun audio da comandare. */
    void updateMedia(JSONObject media) {
        boolean known = media != null;
        JSONObject song = known ? media.optJSONObject("playing") : null;
        // Un programma può suonare senza dire a Windows che cosa: il suono si sente comunque.
        boolean sounding = known && media.optBoolean("sounding");
        playing = song == null ? sounding : song.optBoolean("active");
        hush(song == null && !sounding);
        muted = known && media.optBoolean("muted");
        volume = known ? media.optInt("volume") : -1;
        String by = song == null ? "" : song.optString("artist");
        set(track, song == null ? known ? sounding ? "Il PC sta suonando" : "Niente in ascolto" : "Audio non disponibile" : song.optString("title"));
        track.setTextColor(song == null && !sounding ? NexusUi.MUTED : NexusUi.TEXT);
        set(artist, by);
        play.setOn(playing);
        play.setContentDescription(playing ? "Metti in pausa" : "Riproduci");
        // Chi non dice a Windows che cosa suona obbedisce comunque ai tasti: restano accesi.
        play.setEnabled(known);
        previous.setEnabled(known && (song == null || song.optBoolean("previous")));
        next.setEnabled(known && (song == null || song.optBoolean("next")));
        mute.setOn(muted);
        mute.setEnabled(known);
        output.setEnabled(known && media.optJSONArray("outputs") != null && media.optJSONArray("outputs").length() > 1);
        mute.setContentDescription(muted ? "Riattiva l'audio" : "Togli l'audio");
        showLevel(volume);
    }

    /** Sopra una copertina le righe secondarie si fanno più chiare. */
    void onCover(boolean shown) {
        artist.setTextColor(shown ? Color.rgb(214, 226, 227) : NexusUi.MUTED);
        float shadow = shown ? ui.dp(4) : 0f;
        for (TextView view : new TextView[] { track, artist, level }) view.setShadowLayer(shadow, 0, 0, Color.BLACK);
    }

    void showLevel(int percent) {
        volume = percent;
        set(level, percent < 0 ? "" : percent + "%");
    }

    int volume() { return volume; }
    boolean muted() { return muted; }

    private static String title(int ai) {
        switch (ai) {
            case AiPower.READY: return "AI pronta";
            case AiPower.STARTING: return "AI in accensione";
            case AiPower.PAUSED: return "AI spenta";
            case AiPower.DOWN: return "AI non risponde";
            case AiPower.BUSY: return "Un momento…";
            default: return "Verifico…";
        }
    }

    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }

    // #endregion
}