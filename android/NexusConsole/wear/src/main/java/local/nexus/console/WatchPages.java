package local.nexus.console;

import static local.nexus.console.Formats.big;
import static local.nexus.console.Formats.number;

import local.nexus.console.ui.MediaKeyView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.PowerToggleView;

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
 * Le sei pagine dell'orologio, disegnate sulla forma tonda: ogni elemento ha il suo posto in frazioni del diametro,
 * così la stessa pagina entra uguale in un orologio piccolo e in uno grande. L'ordine va dal più usato; le app chiudono la
 * fila perché il loro elenco scorre. Ciò che si regola di rado sta in {@link WatchSettings}.
 */
final class WatchPages {
    static final int CORE = 0, SYSTEM = 1, AUDIO = 2, ENGINE = 3, PC = 4, APPS = 5, COUNT = 6;

    interface Commands {
        void toggleAi();
        void toggleAll();
        void power(boolean shutdown);
        void media(String op, Object value);
        void menu(View from);
        void timer(View from);
        void metric(int index, View from);
        void outputs(View from);
    }

    final FrameLayout[] pages = new FrameLayout[COUNT];
    private final NexusUi ui;
    private final int size;
    private final Commands commands;
    private final TextView[] values = new TextView[4], notes = new TextView[4];
    private TextView clock, state, hint, engineState, allState, track, artist, level, name, uptime;
    private PowerToggleView engine, all;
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
        engine(pages[ENGINE]);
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

    private void core(FrameLayout page) {
        clock = line(15, NexusUi.TEXT, false);
        state = line(16, NexusUi.TEXT, true);
        hint = line(12, NexusUi.MUTED, false);
        place(page, clock, size, .5f, .105f, .4f);
        place(page, state, size, .5f, .696f, .74f);
        place(page, hint, size, .5f, .774f, .7f);
        WatchKey menu = new WatchKey(ui, Math.round(size * .145f)).set("dashboard", "Apri il menu", false, false);
        menu.setOnClickListener(commands::menu);
        place(page, menu, size, .5f, .894f, 0f);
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

    private void engine(FrameLayout page) {
        TextView heading = line(13, Color.rgb(196, 212, 213), true);
        heading.setText("Accendi e spegni");
        heading.setAccessibilityHeading(true);
        place(page, heading, size, .5f, .195f, .64f);
        engineState = line(12, NexusUi.MUTED, false);
        engine = new PowerToggleView(ui.context(), ui.motion());
        engine.setContentDescription("Motore AI");
        engine.setOnClickListener(view -> commands.toggleAi());
        place(page, row("Motore AI", engineState, engine), size, .5f, .42f, .79f);
        allState = line(12, NexusUi.MUTED, false);
        all = new PowerToggleView(ui.context(), ui.motion());
        all.setContentDescription("Tutto: motore AI, ricerca web e immagini");
        all.setOnClickListener(view -> commands.toggleAll());
        place(page, row("Tutto", allState, all), size, .5f, .685f, .79f);
    }

    /** Superficie di vetro con nome, stato misurato e interruttore; tutta la riga si può toccare. */
    private View row(String label, TextView detail, PowerToggleView toggle) {
        LinearLayout row = ui.card();
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(ui.dp(16), ui.dp(2), ui.dp(6), ui.dp(2));
        row.setBackground(ui.pressable(row.getBackground(), NexusUi.lighten(NexusUi.SURFACE, 6), 22, false));
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        TextView title = line(14, NexusUi.TEXT, true);
        title.setText(label);
        title.setGravity(Gravity.START);
        detail.setGravity(Gravity.START);
        words.addView(title);
        words.addView(detail);
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(toggle);
        row.setOnClickListener(view -> { if (toggle.isEnabled()) toggle.performClick(); });
        row.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return row;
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
        place(page, restart, size, .3f, .475f, 0f);
        place(page, shutdown, size, .7f, .475f, 0f);
        label(page, "Riavvia", .3f, NexusUi.MUTED);
        label(page, "Spegni", .7f, NexusUi.DANGER_TEXT);
        timer = new WatchKey(ui, Math.round(size * .19f)).set("timer", "Spegni il PC tra un po'", false, false);
        timer.setOnClickListener(commands::timer);
        place(page, timer, size, .5f, .845f, 0f);
    }

    private void label(FrameLayout page, String text, float x, int color) {
        TextView view = line(13, color, false);
        view.setText(text);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        place(page, view, size, x, .678f, .32f);
    }

    // #endregion

    // #region Dati

    void setClock(String time) { set(clock, time); }

    /** Prima della prima lettura: il nucleo dice cosa sta succedendo, le altre pagine restano vuote, mai con zeri finti. */
    void setWaiting(String title, String detail) { set(state, title); set(hint, detail); }

    void update(JSONObject s) {
        int ai = AiPower.state(s);
        set(state, title(ai));
        set(hint, !WatchTimer.planned(s).isEmpty() ? "PC: " + WatchTimer.planned(s).toLowerCase(Locale.ITALIAN) : ai == AiPower.PAUSED ? "Tocca per accenderla" : ai == AiPower.READY ? "Tocca per spegnerla" : AiPower.STARTING == ai ? "Pochi secondi" : "");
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

        set(engineState, word(ai));
        engine.setState(ai == AiPower.READY ? PowerToggleView.ON : ai == AiPower.PAUSED ? PowerToggleView.OFF : PowerToggleView.MOVING);
        engine.setEnabled(AiPower.canStart(ai) || AiPower.canStop(ai));
        int overall = AllPower.overall(ai, AllPower.research(s), AllPower.images(s));
        AllPower.observe(overall);
        boolean busy = AllPower.inProgress();
        set(allState, busy ? (AllPower.target() == AllPower.ALL_ON ? "Accendo, " : "Spengo, ") + PcPower.span(AllPower.elapsedMs())
            : overall == AllPower.ALL_ON ? "Acceso" : overall == AllPower.ALL_OFF ? "Spento" : overall == AllPower.MIXED ? "In parte" : "Verifico…");
        all.setState(busy ? PowerToggleView.MOVING : overall == AllPower.ALL_ON ? PowerToggleView.ON : PowerToggleView.OFF);
        all.setEnabled(!busy && overall != AllPower.UNKNOWN);

        set(name, Formats.workstationDisplayName(s));
        planned = WatchTimer.planned(s);
        set(uptime, planned.isEmpty() ? "Acceso da " + Formats.formatUptime(s.optLong("uptimeSeconds")) : planned);
        uptime.setTextColor(planned.isEmpty() ? NexusUi.MUTED : WatchStage.WARM);
        timer.set("timer", planned.isEmpty() ? "Spegni il PC tra un po'" : planned + ". Tocca per cambiare", false, !planned.isEmpty());
    }

    /** Null: il PC non ha un desktop aperto, quindi nessun audio da comandare. */
    void updateMedia(JSONObject media) {
        boolean known = media != null;
        JSONObject song = known ? media.optJSONObject("playing") : null;
        playing = song != null && song.optBoolean("active");
        muted = known && media.optBoolean("muted");
        volume = known ? media.optInt("volume") : -1;
        String by = song == null ? "" : song.optString("artist");
        set(track, song == null ? known ? "Audio del PC" : "Audio non disponibile" : song.optString("title"));
        set(artist, song == null ? known ? "Niente in ascolto" : "Serve l'accesso a Windows" : by.isEmpty() ? playing ? "In ascolto" : "In pausa" : by);
        play.setOn(playing);
        play.setContentDescription(playing ? "Metti in pausa" : "Riproduci");
        play.setEnabled(song != null);
        previous.setEnabled(song != null && song.optBoolean("previous"));
        next.setEnabled(song != null && song.optBoolean("next"));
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
        set(level, percent < 0 ? "" : muted ? "Muto" : "Volume " + percent + "%");
    }

    /** Una riga per il menu: ciò che si vedrebbe entrando nella pagina. Le app contano da sé. */
    String summary(int page) {
        switch (page) {
            case CORE: return state.getText().toString();
            case SYSTEM: return "CPU " + values[0].getText() + ", GPU " + values[1].getText();
            case AUDIO: return volume < 0 ? "" : playing ? track.getText().toString() : level.getText().toString();
            case ENGINE: return allState.getText().length() == 0 ? "" : "Tutto: " + allState.getText().toString().toLowerCase(Locale.ITALIAN);
            case PC: return planned.isEmpty() ? uptime.getText().toString().replace("Acceso da", "Da") : planned.replaceFirst("^Si \\S+", "Timer");
            default: return "";
        }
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

    private static String word(int ai) {
        switch (ai) {
            case AiPower.READY: return "Acceso";
            case AiPower.STARTING: return "Si accende…";
            case AiPower.PAUSED: return "Spento";
            case AiPower.DOWN: return "Non risponde";
            default: return "Un momento…";
        }
    }

    private static String degrees(int value) { return value > 0 ? value + " °C" : ""; }
    private static String gigabytes(long bytes) { return bytes <= 0 ? "" : String.format(Locale.ITALIAN, "%.1f GB", bytes / 1073741824d); }
    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }

    // #endregion
}