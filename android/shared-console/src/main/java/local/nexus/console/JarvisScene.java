package local.nexus.console;

import local.nexus.console.ui.CommandKeyView;
import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.CosmosView;
import local.nexus.console.ui.Glide;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.graphics.Rect;
import android.os.Build;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.util.List;

/**
 * Jarvis si vede così, uguale al polso e sul telefono: il nucleo nel suo cosmo e nient'altro. Nasce dal punto toccato,
 * segue la voce, e quando c'è qualcosa da leggere sale un poco e lascia sotto le parole di quel momento.
 */
@SuppressLint("ViewConstructor")
final class JarvisScene extends FrameLayout {
    enum State { REST, LISTENING, THINKING, SPEAKING }

    interface Listener { void onCore(); }

    private static final long LINGER_MS = 7_000L;

    private final NexusUi ui;
    private final Motion motion;
    private final boolean round;
    private final CosmosView cosmos;
    private final ControlCoreView core;
    private final TextView words;
    private final CommandKeyView yes, no;
    private final Glide birth, lift;
    private final Rect safe = new Rect();
    private State state = State.REST;
    private float arrived, raised, fromX, fromY, level, voiced;
    private int side;
    private boolean asking, away;
    /** Altezza delle parole mostrate adesso. */
    private float inked;

    JarvisScene(NexusUi ui, boolean round, Listener listener) {
        super(ui.context());
        this.ui = ui;
        this.motion = ui.motion();
        this.round = round;
        setClipChildren(false);
        cosmos = new CosmosView(getContext(), motion);
        addView(cosmos, new LayoutParams(-1, -1));
        core = new ControlCoreView(getContext(), motion);
        core.setOrbit(false);
        addView(core, new LayoutParams(1, 1));
        words = ui.text("", 20, NexusUi.TEXT);
        words.setGravity(Gravity.CENTER);
        words.setEllipsize(TextUtils.TruncateAt.END);
        words.setLineSpacing(0f, 1.12f);
        words.setAlpha(0f);
        words.addOnLayoutChangeListener((view, l, t, r, b, ol, ot, or, ob) -> {
            inked = round || wide() || words.getLayout() == null ? b - t : words.getLayout().getHeight();
            place();
        });
        addView(words, new LayoutParams(1, 1));
        int key = ui.dp(round ? 46 : 64);
        yes = new CommandKeyView(ui, key);
        no = new CommandKeyView(ui, key);
        for (View view : new View[] { no, yes }) { view.setVisibility(GONE); addView(view, new LayoutParams(key, key)); }
        // Tutto lo schermo è Jarvis: si tocca dove capita, senza mirare.
        setFocusable(true);
        setSoundEffectsEnabled(false);
        setDefaultFocusHighlightEnabled(false);
        setOnClickListener(view -> { performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); listener.onCore(); });
        birth = new Glide(motion, true, .001f, value -> { arrived = value; place(); });
        lift = new Glide(motion, true, .001f, value -> { raised = value; place(); });
        // Aperto per ascoltare: lo schermo resta acceso da subito, senza toccare la finestra a metà della nascita.
        setKeepScreenOn(true);
        setOnApplyWindowInsetsListener((view, insets) -> { inset(insets); return insets; });
        show(State.REST);
    }

    // #region Spazio

    @SuppressWarnings("deprecation")
    private void inset(WindowInsets insets) {
        Rect before = new Rect(safe);
        if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            safe.set(bars.left, bars.top, bars.right, bars.bottom);
        } else safe.set(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
        if (round) safe.setEmpty();
        if (!safe.equals(before)) arrange();
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        post(this::arrange);
    }

    private boolean wide() { return !round && getWidth() > getHeight(); }

    /** Ogni cosa ha il suo spazio, deciso una volta per misura: ciò che si muove poi sono solo trasformazioni. */
    private void arrange() {
        int width = getWidth(), height = getHeight();
        if (width == 0) return;
        float freeWide = width - safe.left - safe.right, freeHigh = height - safe.top - safe.bottom;
        side = Math.round(round ? width * .84f : wide() ? Math.min(freeHigh * .92f, freeWide * .46f) : Math.min(freeWide * .94f, freeHigh * .52f));
        LayoutParams seat = (LayoutParams) core.getLayoutParams();
        seat.width = seat.height = side;
        core.setLayoutParams(seat);
        int key = yes.getLayoutParams().width;
        float left, top, box, room, keysX, keysY, gap;
        if (round) {
            // Le parole stanno dove il tondo è ancora largo; con una domanda aperta lasciano il fondo ai due tasti.
            box = width * (asking ? .76f : .72f);
            left = (width - box) / 2f;
            top = height * (asking ? .455f : .59f);
            room = height * (asking ? .25f : .27f);
            keysX = width / 2f;
            keysY = height * .835f;
            gap = key * .16f;
        } else if (wide()) {
            box = Math.min(freeWide * .42f, ui.dp(460));
            left = safe.left + freeWide * .74f - box / 2f;
            room = freeHigh * (asking ? .5f : .8f);
            top = safe.top + freeHigh * .1f;
            keysX = left + box / 2f;
            keysY = safe.top + freeHigh * .8f;
            gap = ui.dp(16);
        } else {
            box = Math.min(freeWide - ui.dp(48), ui.dp(520));
            left = safe.left + (freeWide - box) / 2f;
            top = safe.top + freeHigh * .625f;
            room = freeHigh * (asking ? .2f : .3f);
            keysX = width / 2f;
            keysY = safe.top + freeHigh * .9f;
            gap = ui.dp(20);
        }
        LayoutParams lines = (LayoutParams) words.getLayoutParams();
        lines.width = Math.round(box);
        lines.height = Math.round(room);
        words.setLayoutParams(lines);
        words.setGravity(wide() || round ? Gravity.CENTER : Gravity.CENTER_HORIZONTAL | Gravity.TOP);
        words.setAutoSizeTextTypeUniformWithConfiguration(round ? 11 : 14, round ? 16 : 24, 1, TypedValue.COMPLEX_UNIT_SP);
        words.setTranslationX(left);
        words.setTranslationY(top);
        boolean both = no.getVisibility() == VISIBLE;
        yes.setTranslationX(both ? keysX + gap / 2f : keysX - key / 2f);
        no.setTranslationX(keysX - gap / 2f - key);
        for (View view : new View[] { yes, no }) view.setTranslationY(keysY - key / 2f);
        place();
    }

    private void place() {
        if (side == 0) return;
        float width = getWidth(), height = getHeight(), freeHigh = height - safe.top - safe.bottom, freeWide = width - safe.left - safe.right;
        float restX = safe.left + freeWide / 2f, restY = safe.top + freeHigh * (round ? .5f : wide() ? .5f : .46f), upX = restX, upY = restY, up = 1f;
        if (round) { upY = height * (asking ? .25f : .345f); up = asking ? .5f : .66f; }
        else if (wide()) upX = safe.left + freeWide * .29f;
        else { upY = safe.top + freeHigh * .34f; up = .9f; }
        float x = mix(fromX, mix(restX, upX, raised), arrived), y = mix(fromY, mix(restY, upY, raised), arrived);
        float scale = mix(.1f, mix(1f, up, raised), arrived) * (1f + .05f * voiced);
        core.setTranslationX(x - side / 2f);
        core.setTranslationY(y - side / 2f);
        core.setScaleX(scale);
        core.setScaleY(scale);
        core.setAlpha(Math.min(1f, arrived * 4f));
        // I grani occupano due quinti del lato: la corona e le comete partono dal loro bordo.
        cosmos.clear(words.getTranslationX(), words.getTranslationY(), words.getTranslationX() + words.getLayoutParams().width, words.getTranslationY() + inked, Math.max(0f, Math.min(1f, raised)));
        cosmos.place(x, y, side * .37f * scale, Math.max(0f, Math.min(1f, arrived)));
        setBackgroundColor(Color.argb(Math.round(255 * Math.min(1f, Math.max(0f, arrived * 1.35f))), Color.red(NexusUi.BG), Color.green(NexusUi.BG), Color.blue(NexusUi.BG)));
    }

    private static float mix(float from, float to, float amount) { return from + (to - from) * amount; }

    // #endregion
    // #region Entrata e uscita

    /** Il nucleo nasce dal punto toccato e cresce fino al suo posto. */
    void enter(float x, float y) {
        fromX = x;
        fromY = y;
        birth.to(1f, NexusMotion.SPRING);
    }

    /** Rientra nel punto da cui era nato. */
    void leave(Runnable gone) {
        if (away) return;
        away = true;
        hush();
        birth.to(0f, NexusMotion.SECTION_SWAP, gone);
    }

    /** Il gesto Indietro lo tira verso il punto di partenza prima ancora di lasciarlo. */
    void retreat(float progress) { if (!away) birth.place(arrived = 1f - .24f * progress); }

    void stay() { if (!away) birth.to(1f, NexusMotion.CONTENT_SWAP); }

    // #endregion
    // #region Stato

    void show(State next) {
        if (next != state) {
            motion.stir();
            if (next == State.LISTENING) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        }
        state = next;
        level = 0f;
        core.setMood(next == State.REST ? QUIET : NexusUi.ACCENT, next == State.LISTENING ? ControlCoreView.ENERGY_LISTENING : next == State.THINKING ? ControlCoreView.ENERGY_THINKING
            : next == State.SPEAKING ? ControlCoreView.ENERGY_SPEAKING : ControlCoreView.ENERGY_IDLE, next == State.REST ? .75f : 1f, true);
        core.setRestful(next == State.REST);
        cosmos.show(next == State.LISTENING ? CosmosView.LISTENING : next == State.THINKING ? CosmosView.THINKING : next == State.SPEAKING ? CosmosView.SPEAKING : CosmosView.REST);
        setContentDescription(next == State.REST ? "Jarvis: parla" : next == State.LISTENING ? "Jarvis ti ascolta: ho finito" : next == State.THINKING ? "Jarvis sta lavorando: ferma" : "Jarvis parla: interrompi");
        if (next != State.REST) setKeepScreenOn(true);
        removeCallbacks(linger);
        if (next == State.LISTENING && !asking) hush();
        else if (next == State.REST) postDelayed(linger, LINGER_MS);
        removeCallbacks(pulse);
        postOnAnimation(pulse);
    }

    private static final int QUIET = Color.rgb(126, 200, 200);

    /** La voce, di chi parla o di Jarvis: il nucleo e la sua corona la seguono. */
    void setLevel(float value) {
        level = value;
        cosmos.setLevel(value);
    }

    private final Runnable pulse = this::pulse;

    private void pulse() {
        float before = voiced;
        voiced += (level - voiced) * (level > voiced ? .3f : .12f);
        boolean alive = state == State.LISTENING || state == State.SPEAKING;
        if (!alive && voiced < .004f) voiced = 0f;
        if (voiced != before) { core.setCharge(voiced * .8f); place(); }
        if (isAttachedToWindow() && motion.enabled() && (alive || voiced > 0f)) postOnAnimation(pulse);
    }

    /** Ciò che Jarvis sta per fare, un segno per cosa; {@link #land} quando è fatta. */
    void work(List<String> glyphs) { cosmos.work(glyphs); }
    void land(int index) { cosmos.land(index); }
    void release() { cosmos.release(); }

    // #endregion
    // #region Parole

    private String shown = "", sentence = "";
    private List<String> pieces = List.of();
    private final Runnable linger = () -> { setKeepScreenOn(false); if (!asking) hush(); };

    /** Ciò che ha capito, più tenue: si vede se ha sentito giusto. */
    void heard(String text) { write(JarvisWords.start(text, room()), NexusUi.MUTED); }

    /** Le parole del momento, mentre le dice. */
    void saying(String text, float progress) {
        if (asking) return;
        if (!text.equals(sentence)) { sentence = text; pieces = JarvisWords.pieces(text, room()); }
        write(JarvisWords.at(pieces, progress), NexusUi.TEXT);
    }

    /** Una domanda o qualcosa che non è andato: resta scritta finché non si risponde. */
    void ask(String text, boolean trouble, String glyph, String label, Runnable accept, Runnable refuse) {
        asking = accept != null;
        yes.setVisibility(asking ? VISIBLE : GONE);
        no.setVisibility(refuse == null ? GONE : VISIBLE);
        if (asking) {
            yes.set(glyph, label, false, true);
            yes.setOnClickListener(view -> { settle(); accept.run(); });
        }
        if (refuse != null) {
            no.set("close-app", "No", false, false);
            no.setOnClickListener(view -> { settle(); refuse.run(); });
        }
        arrange();
        write(text, trouble ? NexusUi.DANGER_TEXT : NexusUi.TEXT);
        if (motion.enabled()) for (View key : new View[] { yes, no }) {
            key.setAlpha(0f);
            key.setScaleX(.7f);
            key.setScaleY(.7f);
            key.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(motion.duration(NexusMotion.SPRING)).setInterpolator(motion.spring()).start();
        }
    }

    /** Domanda chiusa: i tasti se ne vanno, il nucleo riprende il suo spazio. */
    void settle() {
        if (!asking) return;
        asking = false;
        yes.setVisibility(GONE);
        no.setVisibility(GONE);
        arrange();
    }

    void hush() { write("", NexusUi.TEXT); }

    private int room() { return round ? 58 : 130; }

    private void write(String text, int color) {
        if (text.equals(shown)) return;
        boolean first = shown.isEmpty();
        shown = text;
        lift.to(text.isEmpty() ? 0f : 1f, NexusMotion.SPRING);
        words.animate().cancel();
        Runnable dress = () -> { if (!shown.isEmpty()) { words.setTextColor(color); words.setText(shown); } };
        if (!motion.enabled()) { dress.run(); words.setAlpha(text.isEmpty() ? 0f : 1f); return; }
        if (text.isEmpty()) { words.animate().alpha(0f).setStartDelay(0L).setDuration(motion.duration(NexusMotion.EXIT)).start(); return; }
        // Le parole di prima se ne vanno prima che arrivino le nuove: mai due frasi nello stesso punto.
        words.animate().alpha(0f).setStartDelay(0L).setDuration(first ? 0L : motion.duration(NexusMotion.PRESS)).withEndAction(() -> {
            dress.run();
            if (!shown.isEmpty()) words.animate().alpha(1f).setStartDelay(first ? motion.duration(NexusMotion.QUICK) : 0L).setDuration(motion.duration(NexusMotion.ENTER)).start();
        }).start();
    }

    // #endregion
}