package local.nexus.console;

import static local.nexus.console.Formats.big;
import static local.nexus.console.Formats.number;

import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.LightLinksView;
import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.graphics.Color;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.Locale;

/**
 * Le cinque pagine dell'orologio, disegnate sulla forma tonda: ogni elemento ha il suo posto in frazioni del diametro,
 * così la stessa pagina entra uguale in un orologio piccolo e in uno grande. L'ordine va dal più usato; le app chiudono la
 * fila perché il loro elenco scorre. Ciò che si regola di rado sta in {@link WatchSettings}.
 */
final class WatchPages {
    static final int CORE = 0, AUDIO = 1, PC = 2, SYSTEM = 3, APPS = 4, COUNT = 5;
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
    }

    final FrameLayout[] pages = new FrameLayout[COUNT];
    private final NexusUi ui;
    private final int size;
    private final Commands commands;
    private final TextView[] values = new TextView[4], notes = new TextView[4];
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
        system(pages[SYSTEM]);
        audio(pages[AUDIO]);
        pc(pages[PC]);
    }

    // #region Costruzione

    /** Posto di un elemento e quanto se ne scosta mentre la pagina passa. */
    private static final class Spot { float base, drift; }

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
        view.setTag(spot);
        view.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            v.setTranslationX(size * centerX - (r - l) / 2f - l);
            spot.base = size * centerY - (b - t) / 2f - t;
            v.setTranslationY(spot.base + spot.drift);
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

    /** Ogni valore sta accanto al suo quarto d'anello: non serve una legenda. */
    private void system(FrameLayout page) {
        String[] labels = { "CPU", "GPU", "RAM", "VRAM" };
        for (int index = 0; index < 4; index++) {
            LinearLayout cell = new LinearLayout(ui.context());
            cell.setOrientation(LinearLayout.VERTICAL);
            cell.setGravity(Gravity.CENTER_HORIZONTAL);
            TextView label = line(12, NexusUi.MUTED, false);
            label.setText(labels[index]);
            values[index] = line(24, NexusUi.TEXT, true);
            notes[index] = line(12, NexusUi.MUTED, false);
            cell.addView(label);
            cell.addView(values[index]);
            cell.addView(notes[index]);
            cell.setFocusable(true);
            cell.setPadding(0, ui.dp(5), 0, ui.dp(5));
            cell.setBackground(ui.pressable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT), NexusUi.SURFACE, 22, false));
            int metric = index;
            cell.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); commands.metric(metric, view); });
            place(page, cell, size, index % 2 == 0 ? .32f : .68f, index < 2 ? .325f : .675f, .33f);
        }
    }

    /** Nucleo e comando insieme: il tasto sta sui grani vivi della scena, con una luce per ogni parte e ciascuna parte sotto. */
    private void core(FrameLayout page) {
        links = new LightLinksView(ui, WatchKey.WAIT_FRAME_MS);
        page.addView(links, new FrameLayout.LayoutParams(size, size));
        clock = line(13, NexusUi.MUTED, false);
        place(page, clock, size, .5f, .078f, .3f);
        state = line(15, NexusUi.TEXT, true);
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        place(page, state, size, .5f, .152f, .6f);
        hint = line(12, NexusUi.MUTED, false);
        place(page, hint, size, .5f, .8f, .6f);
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
        for (View view : new View[] { links, all, enginePart, searchPart, imagesPart }) {
            view.setVisibility(View.VISIBLE);
            if (view == links || !ui.motion().enabled()) continue;
            view.setScaleX(.7f);
            view.setScaleY(.7f);
            view.animate().scaleX(1f).scaleY(1f).setDuration(ui.motion().duration(NexusMotion.SPRING)).setInterpolator(ui.motion().spring()).start();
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
                set(state, part < 0 ? "Scorri" : names[part]);
            }

            @Override public void end(int part) {
                links.aim(-1);
                if (part >= 0) order[part].callOnClick();
                power(latest, AiPower.state(latest));
            }
        }, engine, images, search);
    }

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
    }

    private MediaKeyView key(int kind, String label, String op) {
        MediaKeyView key = new MediaKeyView(ui.context(), ui.motion(), kind);
        key.setContentDescription(label);
        key.setOnClickListener(view -> {
            if (kind == MediaKeyView.PLAY) play.setOn(!playing);
            commands.media(op, null);
        });
        return key;
    }

    private void pc(FrameLayout page) {
        name = line(15, NexusUi.TEXT, true);
        uptime = line(12, NexusUi.MUTED, false);
        place(page, name, size, .5f, .155f, .6f);
        place(page, uptime, size, .5f, .24f, .78f);
        int diameter = Math.round(size * .3f);
        WatchKey restart = new WatchKey(ui, diameter).set("restart", "Riavvia il computer, dopo la conferma", false, true);
        WatchKey shutdown = new WatchKey(ui, diameter).set("power", "Spegni il computer, dopo la conferma", true, true);
        restart.setOnClickListener(view -> commands.power(false));
        shutdown.setOnClickListener(view -> commands.power(true));
        place(page, restart, size, .3f, .51f, 0f);
        place(page, shutdown, size, .7f, .51f, 0f);
        timer = new WatchKey(ui, Math.round(size * .19f)).set("timer", "Spegni il PC tra un po'", false, false);
        timer.setOnClickListener(commands::timer);
        place(page, timer, size, .5f, .845f, 0f);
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
            values[index].setTextColor(percent[index] >= 90 && index != WatchDial.VRAM ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
        }
        String clockRate = Formats.gigahertz(number(s, "activity", "cpuMhz")), heat = degrees(number(s, "activity", "cpuTemperatureC"));
        set(notes[0], heat.isEmpty() && clockRate != null ? clockRate : heat);
        set(notes[1], degrees(number(s, "activity", "gpuTemperatureC")));
        set(notes[2], gigabytes(big(s, "memory", "usedBytes")));
        set(notes[3], gigabytes(big(s, "activity", "gpuMemoryUsedBytes")));

        power(s, ai);

        set(name, Formats.workstationDisplayName(s));
        planned = WatchTimer.planned(s);
        set(uptime, planned.isEmpty() ? Formats.formatUptime(s.optLong("uptimeSeconds")) : planned);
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
            : !soon.isEmpty() ? "PC: " + soon.toLowerCase(Locale.ITALIAN)
            : overall == AllPower.ALL_ON ? result == overall ? "Acceso in " + PcPower.span(AllPower.resultMs()) : "Tutto acceso"
            : overall == AllPower.ALL_OFF ? result == overall ? "Spento in " + PcPower.span(AllPower.resultMs()) : "Tutto spento"
            : overall == AllPower.MIXED ? "In parte acceso" : "Verifico…");
        state.setTextColor(busy || part || !soon.isEmpty() || ai == AiPower.STARTING || ai == AiPower.DOWN ? WatchStage.WARM : NexusUi.TEXT);
    }

    /** Null: il PC non ha un desktop aperto, quindi nessun audio da comandare. */
    void updateMedia(JSONObject media) {
        boolean known = media != null;
        JSONObject song = known ? media.optJSONObject("playing") : null;
        playing = song != null && song.optBoolean("active");
        muted = known && media.optBoolean("muted");
        volume = known ? media.optInt("volume") : -1;
        String by = song == null ? "" : song.optString("artist");
        set(track, song == null ? known ? "Niente in ascolto" : "Audio non disponibile" : song.optString("title"));
        set(artist, song == null ? known ? "" : "Serve l'accesso a Windows" : by);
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

    private static String degrees(int value) { return value > 0 ? value + " °C" : ""; }
    private static String gigabytes(long bytes) { return bytes <= 0 ? "" : String.format(Locale.ITALIAN, "%.1f GB", bytes / 1073741824d); }
    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }

    // #endregion
}