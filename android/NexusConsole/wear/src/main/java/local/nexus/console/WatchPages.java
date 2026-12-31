package local.nexus.console;

import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.Glide;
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
 * così la stessa pagina entra uguale in un orologio piccolo e in uno grande. L'ordine è quello del telefono: prima
 * come sta il PC, poi le app, il nucleo in mezzo e l'audio. Ciò che si regola di rado sta in {@link WatchSettings}.
 */
final class WatchPages {
    static final int PC = 0, APPS = 1, CORE = 2, AUDIO = 3, COUNT = 4;
    /** Altezza del nucleo, in frazioni del diametro: la scena vi porta i suoi grani. */
    static final float CORE_Y = .345f;
    /** Quanto è largo il tasto sul nucleo. */
    static final float CORE_SIZE = .37f;

    interface Commands {
        void toggleAi();
        void toggleAll();
        /** Apre agli altri l'AI con le sole parti indicate, o richiude tutto. */
        void openTo(String... parts);
        void closePublic();
        /** Si guarda l'altra faccia del nucleo: la tua o quella degli altri. */
        void turned();
        /** Una parte che gli altri possono usare, oppure solo tu. */
        void share(String part, boolean on);
        /** Una parte sola: ricerca web o immagini. */
        void toggleSearch(boolean on);
        void toggleImages(boolean on);
        void power(boolean shutdown);
        void media(String op, Object value);
        void timer(View from);
        void metric(int index, View from);
        /** Chi pesa di più sul PC. */
        void strain(View from);
        void outputs(View from);
        void equalizer(View from);
        /** Il dito tira il nucleo verso una parte. */
        void lean(float x, float y);
        void openAssistant();
    }

    final FrameLayout[] pages = new FrameLayout[COUNT];
    private final NexusUi ui;
    private final int size;
    private final Commands commands;
    private final TextView[] values = new TextView[4];
    private final Surge surge = new Surge(4);
    private TextView clock, track, artist, level, uptime;
    private WatchWave wave;
    private WatchKey all, engine, search, images;
    private View enginePart, searchPart, imagesPart;
    private boolean known;
    private final PartPower searchPower = new PartPower(PowerPace.RESEARCH), imagesPower = new PartPower(PowerPace.IMAGES);
    private LightLinksView links;
    private JSONObject latest;
    /** Mentre qualcosa cambia la pagina si rilegge da sola, senza aspettare i dati successivi. */
    private final Runnable again = () -> power(latest, AiPower.state(latest));
    private MediaKeyView previous, play, next, mute, output, tones;
    private WatchKey timer;
    private WatchDoor door;
    private String planned = "";
    private boolean playing, muted;
    private final MediaHold hold = new MediaHold();
    private int volume = -1;

    WatchPages(NexusUi ui, int size, Commands commands) {
        this.ui = ui;
        this.size = size;
        this.commands = commands;
        turning = new Glide(ui.motion(), true, .002f, value -> { turn = value; wave(); });
        for (int index = 0; index < COUNT; index++) pages[index] = new FrameLayout(ui.context());
        core(pages[CORE]);
        pc(pages[PC]);
        audio(pages[AUDIO]);
    }

    // #region Costruzione

    /** Posto di un elemento e quanto se ne scosta mentre la pagina passa. */
    private static final class Spot { float base, drift, x, y; }

    static void reposition(View view, float x, float y, int size) {
        Spot spot = (Spot) view.getTag();
        spot.x = x;
        spot.y = y;
        settle(view, spot, size);
    }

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
        // Acceso, spento, in corso: lo dicono le luci del tasto e delle sue parti. Le stesse parole stanno solo nella descrizione.
        all = new WatchKey(ui, Math.round(size * CORE_SIZE)).set("power", "Accendi tutto", false, true).lamps(WatchKey.OFF, WatchKey.OFF, WatchKey.OFF);
        all.clear();
        all.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        all.setOnClickListener(view -> { if (!PublicAccess.viewing) commands.toggleAll(); else if (PublicAccess.shown(latest) && AiPower.state(latest) != AiPower.PAUSED) commands.closePublic(); else commands.openTo(PublicAccess.ALL); });
        place(page, all, size, .5f, CORE_Y, 0f);
        engine = part("nexus");
        engine.setOnClickListener(view -> { if (!PublicAccess.viewing) commands.toggleAi(); else if (engine.isSelected()) commands.closePublic(); else commands.openTo(); });
        search = part("browser");
        search.setOnClickListener(view -> { if (PublicAccess.viewing) allow(PublicAccess.SEARCH, search); else commands.toggleSearch(searchPower.ask(!search.isSelected())); });
        images = part("image");
        images.setOnClickListener(view -> { if (PublicAccess.viewing) allow(PublicAccess.IMAGES, images); else commands.toggleImages(imagesPower.ask(!images.isSelected())); });
        place(page, enginePart = named(engine, "AI"), size, .205f, .6f, 0f);
        place(page, searchPart = named(search, "Web"), size, .5f, .675f, 0f);
        place(page, imagesPart = named(images, "Immagini"), size, .795f, .6f, 0f);
        for (WatchKey key : new WatchKey[] { engine, images, search }) links.link(all, key, false);
        aim();
        door = new WatchDoor(ui, size, this::turned);
        place(page, door, size, .5f, .866f, 0f);
        door.setVisibility(View.INVISIBLE);
        for (View view : new View[] { links, all, enginePart, searchPart, imagesPart }) view.setVisibility(View.INVISIBLE);
        turning.place(turn = PublicAccess.viewing ? 1f : 0f);
    }

    // #region Le due facce del nucleo

    /** 0 la tua, 1 quella degli altri; in mezzo un'onda passa sulle parti, che restano al loro posto. */
    private float turn;
    private Glide turning;
    private int searchLamp, imagesLamp;

    private void turned() {
        float goal = PublicAccess.viewing ? 1f : 0f;
        if (all.isShown()) turning.to(goal, NexusMotion.SPRING); else { turning.place(turn = goal); wave(); }
        if (latest != null) { power(latest, AiPower.state(latest)); access(latest); }
        commands.turned();
    }

    private void wave() {
        View[] order = { enginePart, searchPart, imagesPart };
        for (int index = 0; index < order.length; index++) {
            float value = 1f - .08f * (float) Math.sin(Math.PI * Math.max(0f, Math.min(1f, turn * 1.5f - index * .25f)));
            order[index].setScaleX(value);
            order[index].setScaleY(value);
        }
        links.invalidate();
    }

    /** Tolta agli altri resta accesa per te; concessa, si accende anche sul PC. Se per loro è ancora tutto chiuso si apre con questa parte sola. */
    private void allow(String name, WatchKey key) {
        if (!engine.isSelected()) { commands.openTo(name); return; }
        boolean takes = key.isSelected();
        if (takes || !PublicAccess.shares(latest, name)) commands.share(name, !takes);
        if (!takes) wake(name);
        power(latest, AiPower.state(latest));
    }

    private void face(String sign) { all.set(sign, String.valueOf(all.getContentDescription()), false, true); }

    private void wake(String name) {
        if (name.equals(PublicAccess.SEARCH) && searchLamp == WatchKey.OFF) commands.toggleSearch(searchPower.ask(true));
        if (name.equals(PublicAccess.IMAGES) && imagesLamp == WatchKey.OFF && imagesPart.getVisibility() == View.VISIBLE) commands.toggleImages(imagesPower.ask(true));
    }

    /** Appena aperta si accende anche ciò che gli altri possono usare. */
    void wakeShared() { for (String part : new String[] { PublicAccess.SEARCH, PublicAccess.IMAGES }) if (PublicAccess.shares(latest, part)) wake(part); }

    // #endregion

    /** Prima della prima lettura c'è solo il nucleo; poi il comando e le sue parti gli crescono attorno. */
    private void unfold() {
        if (known) return;
        known = true;
        for (View view : new View[] { links, all, enginePart, searchPart, imagesPart }) view.setVisibility(View.VISIBLE);
        grow();
    }

    /** Il tasto, poi le parti una dopo l'altra. */
    void grow() {
        if (!known || !ui.motion().enabled()) return;
        View[] order = { all, enginePart, searchPart, imagesPart, door };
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
        all.aim(new CommandKeyView.Aim() {
            @Override public boolean can(int part) {
                return !order[part].isSelected() && order[part].isEnabled() && order[part].isShown() && (order[part] != engine || PublicAccess.viewing || AiPower.canStart(AiPower.state(latest)));
            }

            @Override public void point(int part) {
                if (part >= 0) PowerTouch.point(part);
                links.aim(part);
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

    /** Di chi è l'AI adesso; un server più vecchio non lo sa e allora non si mostra. */
    void access(JSONObject s) {
        door.setVisibility(PublicAccess.known(s) ? View.VISIBLE : View.INVISIBLE);
        door.show(s);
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
        place(page, track, size, .5f, .2f, .6f);
        place(page, artist, size, .5f, .285f, .66f);
        previous = key(MediaKeyView.PREVIOUS, "Brano precedente", "previous");
        play = key(MediaKeyView.PLAY, "Riproduci", "toggle");
        next = key(MediaKeyView.NEXT, "Brano successivo", "next");
        place(page, previous, size, .23f, .52f, 0f);
        place(page, play, size, .5f, .52f, 0f);
        place(page, next, size, .77f, .52f, 0f);
        level = line(13, NexusUi.TEXT, false);
        place(page, level, size, .5f, .66f, .28f);
        mute = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.MUTE).glass();
        mute.setOnClickListener(view -> commands.media("mute", !muted));
        orbit(page, mute, POWER_ANGLE[0], 0f);
        tones = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.EQUALIZER).glass();
        tones.setContentDescription("Equalizzatore");
        tones.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); commands.equalizer(view); });
        orbit(page, tones, POWER_ANGLE[1], 0f);
        output = new MediaKeyView(ui.context(), ui.motion(), MediaKeyView.OUTPUT).glass();
        output.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); commands.outputs(view); });
        orbit(page, output, POWER_ANGLE[2], 0f);
        hush(1f, 0f);
    }

    /** 0 in ascolto, 1 in silenzio; e quanto spazio prende il tasto centrale quando in silenzio può ancora servire. */
    private float hush = 1f, ready;
    private android.animation.ValueAnimator hushing;
    private boolean silent = true, resumable;

    /** In silenzio il volume è il protagonista; appena qualcosa suona torna il telecomando. I tre tasti sulla cornice restano fermi. */
    private void hush(boolean value, boolean canResume) {
        if (value == silent && canResume == resumable) return;
        silent = value;
        resumable = canResume;
        if (hushing != null) hushing.cancel();
        float goal = value ? 1f : 0f, room = canResume ? 1f : 0f, from = hush, had = ready;
        if (!ui.motion().enabled() || !level.isShown()) { hush(goal, room); return; }
        hushing = android.animation.ValueAnimator.ofFloat(0f, 1f);
        hushing.setDuration(ui.motion().duration(NexusMotion.SPRING));
        hushing.setInterpolator(ui.motion().emphasized());
        hushing.addUpdateListener(animation -> { float t = (float) animation.getAnimatedValue(); hush(mix(from, goal, t), mix(had, room, t)); });
        hushing.start();
    }

    private void hush(float at, float room) {
        hush = at;
        ready = room;
        move(track, .5f, mix(.2f, mix(.545f, .44f, room), at), mix(1f, .9f, at));
        move(level, .5f, mix(.66f, mix(.385f, .29f, room), at), mix(1.2f, mix(3.4f, 2.8f, room), at));
        move(play, .5f, mix(.49f, .595f, at), mix(1.2f, 1f, at));
        float shown = Math.max(1f - at, room);
        play.setAlpha(shown);
        play.setVisibility(shown < .01f ? View.INVISIBLE : View.VISIBLE);
        for (MediaKeyView side : new MediaKeyView[] { previous, next }) {
            side.setVisibility(at > .99f ? View.INVISIBLE : View.VISIBLE);
            side.setAlpha(Math.max(0f, 1f - 2f * at));
            move(side, .5f + (side == next ? .27f : -.27f) * (1f - .4f * at), .49f, 1f - .3f * at);
        }
    }

    private static float mix(float from, float to, float at) { return from + (to - from) * at; }

    private MediaKeyView key(int kind, String label, String op) {
        MediaKeyView key = new MediaKeyView(ui.context(), ui.motion(), kind);
        key.setContentDescription(label);
        key.setOnClickListener(view -> {
            if (kind == MediaKeyView.PLAY) { hold.toggled(playing); play.setOn(!playing); }
            commands.media(op, null);
        });
        return key;
    }

    private static final String[] METRICS = { "CPU", "GPU", "RAM", "VRAM" };
    /** I quattro valori da sinistra a destra, ognuno sotto il suo arco. */
    private static final int[] METRIC_ORDER = { WatchDial.RAM, WatchDial.CPU, WatchDial.GPU, WatchDial.VRAM };
    private static final float[] METRIC_ANGLE = { 201f, 247f, 293f, 339f }, POWER_ANGLE = { 138f, 90f, 42f };
    private static final float ORBIT = .33f;

    /** Tutto il PC in una pagina che segue la cornice: i valori ad arco in alto, i comandi ad arco in basso, il lavoro dell'ultimo minuto al centro. */
    private void pc(FrameLayout page) {
        for (int place = 0; place < METRIC_ORDER.length; place++) orbit(page, value(METRIC_ORDER[place]), METRIC_ANGLE[place], .21f);
        wave = new WatchWave(ui);
        wave.setLayoutParams(new FrameLayout.LayoutParams(Math.round(size * .42f), Math.round(size * .15f)));
        wave.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); commands.strain(view); });
        place(page, wave, size, .5f, .515f, .42f);
        uptime = line(12, NexusUi.MUTED, false);
        place(page, uptime, size, .5f, .598f, .4f);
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
        // I due nomi dell'onda hanno il colore della loro linea.
        if (index == WatchDial.CPU || index == WatchDial.GPU) label.setTextColor(index == WatchDial.CPU ? NexusUi.ACCENT : WatchWave.SECOND);
        values[index] = line(21, NexusUi.TEXT, true);
        cell.addView(label);
        cell.addView(values[index]);
        cell.setFocusable(true);
        cell.setBackground(ui.pressable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT), NexusUi.SURFACE, 18, false));
        cell.setOnClickListener(view -> { WatchTouch.feel(WatchTouch.PRESS); commands.metric(index, view); });
        return cell;
    }

    /** «100%» è più largo di due cifre: si stringe quel poco che serve, mai puntini al posto del numero. */
    private void fit(TextView value, String next) {
        float room = ((View) value.getParent()).getLayoutParams().width;
        if (room <= 0f) return;
        float full = android.util.TypedValue.applyDimension(android.util.TypedValue.COMPLEX_UNIT_SP, 21, value.getResources().getDisplayMetrics());
        android.text.TextPaint paint = value.getPaint();
        float wide = Math.max(paint.measureText(next), paint.measureText(value.getText().toString())) / paint.getTextSize() * full;
        float fitted = (float) Math.floor(Math.min(full, full * (room - ui.dp(1)) / wide));
        if (Math.abs(fitted - value.getTextSize()) >= 1f) value.setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, fitted);
    }

    // #endregion

    // #region Dati

    void setClock(String time) { set(clock, time); }

    void update(JSONObject s) {
        int ai = AiPower.state(s);
        unfold();
        int[] percent = WatchMetrics.percents(s);
        for (int index = 0; index < 4; index++) {
            fit(values[index], percent[index] + "%");
            ui.motion().countTo(values[index], percent[index], "%");
            if (surge.rises(index, percent[index], android.os.SystemClock.uptimeMillis())) Surge.beat(ui.motion(), values[index]);
            values[index].setTextColor(percent[index] >= 90 && index != WatchDial.VRAM ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
        }
        power(s, ai);

        wave.show();
        planned = WatchTimer.planned(s);
        set(uptime, planned.isEmpty() ? Formats.formatUptime(s.optLong("uptimeSeconds")) : planned.replaceFirst("^.*alle", "Alle"));
        uptime.setTextColor(planned.isEmpty() ? NexusUi.MUTED : WatchStage.WARM);
        timer.set("timer", planned.isEmpty() ? "Spegni il PC tra un po'" : planned, false, !planned.isEmpty());
    }

    private void power(JSONObject s, int ai) {
        String research = AllPower.research(s), drawing = AllPower.images(s);
        int overall = AllPower.overall(ai, research, drawing);
        AllPower.observe(overall);
        boolean busy = AllPower.inProgress(), allOn = busy && AllPower.target() == AllPower.ALL_ON, present = !"none".equals(drawing);
        int engineLamp = ai == AiPower.READY && (!busy || allOn) ? WatchKey.ON : ai == AiPower.PAUSED && !allOn ? WatchKey.OFF : WatchKey.MOVING;
        searchLamp = searchPower.read(research);
        imagesLamp = imagesPower.read(drawing);
        boolean others = PublicAccess.viewing;
        int web = others ? PublicAccess.lamp(s, PublicAccess.SEARCH, searchLamp, ai) : searchLamp, pictures = others ? PublicAccess.lamp(s, PublicAccess.IMAGES, imagesLamp, ai) : imagesLamp;
        int brain = others ? PublicAccess.lamp(s, ai) : engineLamp;
        light(engine, others ? "AI per gli altri" : "Motore AI", brain, !busy && ai != AiPower.UNKNOWN && (!others || ai != AiPower.DOWN), busy);
        // Se non risponde si può comunque spegnere e riaccendere.
        if (!others && !busy && (AiPower.canStart(ai) || AiPower.canStop(ai))) engine.setEnabled(true);
        light(search, others ? "Ricerca web per gli altri" : "Ricerca web", web, !busy && !"unknown".equals(research), busy);
        light(images, others ? "Immagini per gli altri" : "Immagini", pictures, !busy && ("on".equals(drawing) || "off".equals(drawing)), busy);
        imagesPart.setVisibility(present ? View.VISIBLE : View.INVISIBLE);
        boolean asked = PublicAccess.shown(s), live = PublicAccess.live(s, ai), waits = others && brain == WatchKey.MOVING;
        if (present) all.lamps(brain, pictures, web); else all.lamps(brain, web);
        links.states(brain, pictures, web);
        PowerPace.follow(PowerPace.AI, ai == AiPower.READY, engineLamp);
        WatchKey[] keys = { engine, images, search };
        long[] started = new long[PowerPace.COUNT], expected = new long[PowerPace.COUNT];
        for (int part = 0; part < PowerPace.COUNT; part++) {
            long[] pace = others ? PublicAccess.pace(s, part, ai) : new long[] { PowerPace.started(part), PowerPace.expected(part) };
            started[part] = pace[0];
            expected[part] = pace[1];
            keys[part].pace(new long[] { started[part] }, new long[] { expected[part] });
        }
        all.pace(present ? started : new long[] { started[0], started[2] }, present ? expected : new long[] { expected[0], expected[2] });
        all.hold(others ? waits : busy);
        latest = s;
        all.removeCallbacks(again);
        if (busy || waits || searchPower.moving() || imagesPower.moving()) all.postDelayed(again, 500L);
        if (others) {
            all.setEnabled(ai != AiPower.UNKNOWN);
            face("people");
            all.setContentDescription((waits ? "Sta cambiando. " : live ? "Aperta agli altri. " : "Chiusa agli altri. ") + (live || waits && asked ? "Tocca per tenerla solo per te" : "Tocca per aprirla agli altri per un’ora"));
            return;
        }
        all.setEnabled(!busy && overall != AllPower.UNKNOWN);
        face("power");
        all.setContentDescription((busy ? allOn ? "Accensione in corso. " : "Spegnimento in corso. " : ai == AiPower.DOWN ? "Il motore AI non risponde. "
            : overall == AllPower.ALL_ON ? "Tutto acceso. " : overall == AllPower.ALL_OFF ? "Tutto spento. " : overall == AllPower.MIXED ? "In parte acceso. " : "")
            + (overall == AllPower.ALL_ON ? "Spegni tutto" : "Accendi tutto"));
    }

    /** Null: il PC non ha un desktop aperto, quindi nessun audio da comandare. */
    void updateMedia(JSONObject media) {
        boolean known = media != null;
        JSONObject song = known ? media.optJSONObject("playing") : null;
        // Un programma può suonare senza dire a Windows che cosa: il suono si sente comunque.
        boolean sounding = known && media.optBoolean("sounding");
        playing = song == null ? sounding : song.optBoolean("active");
        hush(song == null && !sounding, known && hold.answers(sounding));
        muted = known && media.optBoolean("muted");
        volume = known ? media.optInt("volume") : -1;
        String by = song == null ? "" : song.optString("artist");
        set(track, song == null ? channel : song.optString("title"));
        track.setTextColor(song == null && !sounding ? NexusUi.MUTED : NexusUi.TEXT);
        // Regolando un canale il suo nome prende la riga dell'artista: dice che cosa muovono corona e anello.
        set(artist, song == null || channel.isEmpty() ? by : channel);
        play.setOn(playing);
        play.setContentDescription(playing ? "Metti in pausa" : "Riproduci");
        // Chi non dice a Windows che cosa suona obbedisce comunque ai tasti: finché si sente restano accesi.
        play.setEnabled(known && (song != null || hold.answers(sounding)));
        previous.setEnabled(song == null ? sounding : song.optBoolean("previous"));
        next.setEnabled(song == null ? sounding : song.optBoolean("next"));
        mute.setOn(muted);
        mute.setEnabled(known);
        boolean mixing = MixerChannels.master(media) != null;
        output.setEnabled(known && (mixing || media.optJSONArray("outputs") != null && media.optJSONArray("outputs").length() > 1));
        output.setOn(mixing);
        tones.setVisibility(mixing && WatchEqualizer.target(MixerChannels.master(media), "") != null ? View.VISIBLE : View.INVISIBLE);
        output.setContentDescription(mixing ? "Scegli il canale da regolare" : "Scegli dove si sente");
        mute.setContentDescription(muted ? "Riattiva l'audio" : "Togli l'audio");
        showLevel(volume);
    }

    /** Sopra una copertina le righe secondarie si fanno più chiare. */
    void onCover(boolean shown) {
        artist.setTextColor(shown ? Color.rgb(214, 226, 227) : NexusUi.MUTED);
        float shadow = shown ? ui.dp(4) : 0f;
        for (TextView view : new TextView[] { track, artist, level }) view.setShadowLayer(shadow, 0, 0, Color.BLACK);
    }

    /** I tasti prendono la luce del brano. */
    void setTone(int tone) { for (MediaKeyView key : new MediaKeyView[] { previous, play, next, mute, output, tones }) key.setTone(tone); }

    void showLevel(int percent) {
        volume = percent;
        // In silenzio il numero è grande e il nome del canale prende il posto del brano.
        set(level, percent < 0 ? "" : percent + "%");
    }

    /** Canale del mixer che la corona sta regolando; vuoto per il volume generale. */
    private String channel = "";
    void setChannel(String name) { channel = name; }

    /** Quante parti del nucleo sono accese, in percentuale. */
    int lit() {
        int on = (engine.isSelected() ? 1 : 0) + (search.isSelected() ? 1 : 0) + (images.isSelected() ? 1 : 0);
        return on * 100 / (imagesPart.getVisibility() == View.VISIBLE ? 3 : 2);
    }
    int volume() { return volume; }
    boolean muted() { return muted; }

    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }

    // #endregion
}