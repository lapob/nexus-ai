package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.Glide;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusCanvasView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;
import local.nexus.motion.NexusMotion;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Build;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Il segno accanto al nome del PC che esce dalla barra e cresce. Allargando due dita mostra attorno a sé i programmi che
 * pesano di più; sollevando un'app diventa il posto in cui lasciarla per aprirla sul PC. È sempre lui: parte
 * dall'intestazione e ci torna, e un solo numero ({@link #share}) dice quanto ne è uscito.
 */
@SuppressLint("ViewConstructor")
final class LiftedMark extends FrameLayout {
    interface Home {
        /** L'emblema nell'intestazione: null se in questo momento non c'è. */
        View emblem();
        /** Il segno è uscito o è rientrato: cambia ciò che fa Indietro. */
        void onLifted(boolean out);
        /** Toccato un programma: la pagina che lo spiega. */
        void explain();
        /** Spazio dei gesti di sistema in basso. */
        int systemBottom();
    }

    /** Un'app sollevata e ciò che può succederle. */
    static final class Cargo {
        final AppPlateDrawable icon;
        /** Lasciata sul segno; altrove torna al suo posto. */
        final Runnable open;
        /** È già sulla scrivania: il segno la riduce a icona. */
        boolean lowers;
        /** Lanciata in fondo allo schermo: si chiude sul PC; null se è già chiusa. */
        Runnable close;
        /** L'app appena aperta dal segno: portandogliene un'altra le due si affiancano. */
        AppPlateDrawable beside;

        Cargo(AppPlateDrawable icon, Runnable open) { this.icon = icon; this.open = open; }
    }

    private static final int CORE_DP = 260, HEADER_ORBIT_DP = 15, SLOTS = 5, NODE_DP = 56, LABEL_DP = 100, REACH_DP = 84;
    /** Raggio dell'orbita in parti del lato della vista. */
    private static final float ORBIT = .4f;

    private final NexusUi ui;
    private final Motion motion;
    private final Home home;
    private final ControlCoreView core;
    private final ImageView plate, beside;
    /** Nel vuoto del nucleo, che cosa succede lasciandola lì: si vede solo quando la riduce a icona. */
    private final ImageView sign;
    private final Depth depth;
    private final HourRing hour;
    private final TextView moment;
    private final Node[] nodes = new Node[SLOTS];
    private float share, nowX, nowY, goalX, goalY, goalScale, spreadX, spreadY;
    private final Glide run;
    private boolean out, carrying;

    LiftedMark(NexusUi ui, Home home) {
        super(ui.context());
        this.ui = ui;
        this.motion = ui.motion();
        this.home = home;
        run = new Glide(motion, false, .001f, this::draw);
        setVisibility(INVISIBLE);
        setBackgroundColor(Color.rgb(2, 6, 7));
        getBackground().setAlpha(0);
        core = new ControlCoreView(ui.context(), motion);
        core.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(core, new LayoutParams(ui.dp(CORE_DP), ui.dp(CORE_DP)));
        for (int index = 0; index < SLOTS; index++) {
            Node node = nodes[index] = new Node(index);
            addView(node, new LayoutParams(ui.dp(LABEL_DP), -2));
        }
        hour = new HourRing(ui.context());
        addView(hour, 0, new LayoutParams(ui.dp(CORE_DP), ui.dp(CORE_DP)));
        moment = ui.bold(ui.text("", 17, NexusUi.TEXT));
        moment.setFontFeatureSettings("tnum");
        moment.setGravity(Gravity.CENTER);
        moment.setAlpha(0f);
        moment.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(moment, new LayoutParams(ui.dp(96), -2));
        depth = new Depth(ui.context());
        addView(depth, 0, new LayoutParams(-1, ui.dp(DEPTH_DP), Gravity.BOTTOM));
        beside = new ImageView(ui.context());
        beside.setAlpha(0f);
        beside.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(beside, new LayoutParams(ui.dp(AppPlateDrawable.SIZE_DP), ui.dp(AppPlateDrawable.SIZE_DP)));
        sign = new ImageView(ui.context());
        sign.setImageDrawable(new local.nexus.console.ui.NexusGlyphDrawable(motion, "tuck", NexusUi.TEXT, ui.dp(34)));
        sign.setAlpha(0f);
        sign.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(sign, new LayoutParams(ui.dp(34), ui.dp(34)));
        plate = new ImageView(ui.context());
        plate.setVisibility(INVISIBLE);
        plate.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(plate, new LayoutParams(ui.dp(AppPlateDrawable.SIZE_DP), ui.dp(AppPlateDrawable.SIZE_DP)));
        setOnClickListener(view -> settle(false));
        setContentDescription("Chiudi");
        if (Build.VERSION.SDK_INT >= 28) setAccessibilityPaneTitle("Programmi che pesano di più");
    }

    boolean out() { return out; }
    boolean carrying() { return carrying; }
    float share() { return share; }

    // #region Uscita e rientro

    private void leaveHeader() {
        run.stop();
        if (out) return;
        out = true;
        setVisibility(VISIBLE);
        core.setCharge(0f);
        core.lean(0f, 0f);
        Notice.dismiss(this);
        home.onLifted(true);
    }

    /** Il dito o l'animazione portano il segno tra l'intestazione (0) e il suo posto (1). */
    void follow(float value) {
        run.follow(value);
        draw(value);
    }

    private void draw(float value) {
        share = value;
        View emblem = home.emblem();
        float headX = getWidth() / 2f, headY = -ui.dp(HEADER_ORBIT_DP), headScale = ui.dp(HEADER_ORBIT_DP) / (ORBIT * ui.dp(CORE_DP));
        if (emblem != null && emblem.isAttachedToWindow()) {
            int[] at = new int[2], here = new int[2];
            emblem.getLocationInWindow(at);
            getLocationInWindow(here);
            headX = at[0] - here[0] + emblem.getWidth() / 2f;
            headY = at[1] - here[1] + emblem.getHeight() / 2f;
        }
        float eased = Math.max(0f, value), scale = headScale + (goalScale - headScale) * eased;
        nowX = headX + (goalX - headX) * eased;
        nowY = headY + (goalY - headY) * eased;
        put(core, nowX, nowY);
        core.setScaleX(scale);
        core.setScaleY(scale);
        // Nell'ultimo tratto i due segni sono uno sull'altro: si passano la luce.
        float mine = Math.min(1f, eased / .1f);
        core.setAlpha(mine);
        put(hour, nowX, nowY);
        put(moment, nowX, nowY);
        put(sign, nowX, nowY);
        sign.setAlpha(cargo != null && cargo.lowers ? Math.max(0f, eased * 2f - 1f) : 0f);
        put(beside, nowX - ui.dp(SEAT_DP), nowY);
        beside.setAlpha(cargo != null && cargo.beside != null ? Math.max(0f, eased * 2f - 1f) : 0f);
        hour.setAlpha(carrying ? 0f : Math.max(0f, Math.min(1f, (eased - .55f) / .45f)));
        if (emblem != null) emblem.setAlpha(1f - mine);
        // Il velo arriva prima dei programmi: niente si legge sotto le loro parole.
        getBackground().setAlpha(Math.round((carrying ? 238 : 251) * Math.min(1f, eased * 1.8f)));
        if (carrying) return;
        for (Node node : nodes) node.place(Math.min(1f, Math.max(0f, (eased - .4f - .04f * node.slot) / .42f)));
    }

    private static void put(View view, float x, float y) {
        view.setTranslationX(x - view.getWidth() / 2f);
        view.setTranslationY(y - view.getHeight() / 2f);
    }

    /** Si apre del tutto oppure rientra, da dov'è. */
    void settle(boolean open) {
        if (!out) return;
        float goal = open ? 1f : 0f;
        run.to(goal, NexusMotion.SPRING, open ? null : this::drop);
    }

    /** Tutto com'era, subito: pausa, cambio di pagina, collegamento perso. */
    void drop() {
        run.stop();
        if (!out) return;
        endScrub(false);
        out = carrying = false;
        cargo = null;
        beside.setImageDrawable(null);
        depth.show(0f, false);
        core.setHollow(false, false);
        run.place(share = 0f);
        plate.animate().cancel();
        plate.setVisibility(INVISIBLE);
        plate.setImageDrawable(null);
        setVisibility(INVISIBLE);
        View emblem = home.emblem();
        if (emblem != null) emblem.setAlpha(1f);
        home.onLifted(false);
    }

    /** Telefono girato o finestra ridimensionata: i posti calcolati non valgono più. */
    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        if (oldWidth > 0) post(this::drop);
    }

    // #endregion

    // #region Programmi che pesano di più

    /** Due dita cominciano ad allargarsi. */
    void grow(JSONObject snapshot, int top, int bottom) {
        if (!out) {
            float width = getWidth(), height = getHeight() - top - bottom;
            spreadX = Math.min(width / 2f - ui.dp(LABEL_DP / 2 + 8), ui.dp(190));
            spreadY = Math.min(height / 2f - ui.dp(NODE_DP / 2 + 62), ui.dp(156));
            goalX = width / 2f;
            goalY = top + height / 2f + ui.dp(8);
            // L'orbita resta staccata dai cerchi anche dove c'è poca altezza.
            goalScale = Math.max(ui.dp(26), Math.min(ui.dp(94), Math.min(spreadX, spreadY) - ui.dp(NODE_DP / 2 + 22))) / (ORBIT * ui.dp(CORE_DP));
            minutes = null;
            latest = null;
            // Dove c'è poca altezza l'ora sta più stretta: mai addosso ai cerchi dei programmi.
            hour.reset(Math.min(goalScale * ORBIT * ui.dp(CORE_DP) + ui.dp(TRACK_DP), Math.min(spreadX, spreadY) - ui.dp(NODE_DP / 2 + 8)));
            for (Node node : nodes) node.show(null);
            for (Node node : nodes) node.setVisibility(VISIBLE);
            feed(snapshot);
        }
        leaveHeader();
    }

    private static final class Weight {
        final String name;
        double value;
        int kind;
        Weight(String name) { this.name = name; }
    }

    private static final String[] KINDS = { "cpu", "gpu", "memory" }, NAMES = { "CPU", "GPU", "RAM" };
    private static final String[] SPOKEN = { "del processore", "della scheda grafica", "della memoria" };

    /** Un programma pesa quanto la risorsa che impegna di più: conta una volta sola, con quella. */
    private static List<Weight> weights(JSONObject snapshot) {
        JSONObject activity = snapshot == null ? null : snapshot.optJSONObject("activity");
        return weights(activity == null ? null : activity.optJSONObject("programs"), snapshot == null ? 0 : Formats.big(snapshot, "memory", "totalBytes"));
    }

    private static List<Weight> weights(JSONObject programs, double ram) {
        Map<String, Weight> all = new HashMap<>();
        for (int kind = 0; programs != null && kind < KINDS.length; kind++) {
            JSONArray list = programs.optJSONArray(KINDS[kind]);
            for (int index = 0; list != null && index < list.length(); index++) {
                JSONObject program = list.optJSONObject(index);
                String name = program == null ? "" : program.optString("name");
                double value = program == null ? 0 : kind == 2 ? ram > 0 ? program.optDouble("value") * 100 / ram : 0 : program.optDouble("value");
                if (name.isEmpty() || !(value >= .5)) continue;
                Weight weight = all.computeIfAbsent(name, Weight::new);
                if (value <= weight.value) continue;
                weight.value = Math.min(100, value);
                weight.kind = kind;
            }
        }
        List<Weight> heavy = new ArrayList<>(all.values());
        heavy.sort((a, b) -> Double.compare(b.value, a.value));
        return heavy.size() > SLOTS ? new ArrayList<>(heavy.subList(0, SLOTS)) : heavy;
    }

    /** Dati nuovi: chi c'era resta al suo posto e cambia solo il peso, chi arriva prende il posto di chi è uscito. */
    void feed(JSONObject snapshot) {
        if (carrying || snapshot == null) return;
        latest = snapshot;
        // Con il dito sull'orbita si guarda il passato: l'adesso aspetta.
        if (!scrubbing) seat(weights(snapshot), LoadTone.of(snapshot));
    }

    private void seat(List<Weight> heavy, float load) {
        core.setMood(LoadTone.color(load), ControlCoreView.ENERGY_LISTENING + (ControlCoreView.ENERGY_SPEAKING - ControlCoreView.ENERGY_LISTENING) * load, 1f, out && motion.enabled());
        Weight first = heavy.isEmpty() ? null : heavy.get(0);
        List<Node> free = new ArrayList<>();
        for (Node node : nodes) {
            Weight still = null;
            for (Weight weight : heavy) if (weight.name.equals(node.name)) still = weight;
            if (still == null) free.add(node); else { heavy.remove(still); node.show(still); }
        }
        for (Node node : free) node.show(heavy.isEmpty() ? null : heavy.remove(0));
        // I grani pendono verso chi pesa di più.
        for (Node node : nodes) if (first != null && first.name.equals(node.name)) core.lean((float) Math.cos(node.angle()) * .4f, (float) Math.sin(node.angle()) * .4f);
    }

    /** Un programma sull'orbita larga: quanto pesa nel cerchio, nome e risorsa dal lato lontano dal nucleo. */
    private final class Node extends LinearLayout {
        final int slot;
        String name = "";
        private final TextView title, metric;
        private final Ring ring;
        private float shown;

        Node(int slot) {
            super(LiftedMark.this.getContext());
            this.slot = slot;
            setOrientation(VERTICAL);
            setGravity(Gravity.CENTER_HORIZONTAL);
            ring = new Ring(getContext());
            LinearLayout words = new LinearLayout(getContext());
            words.setOrientation(VERTICAL);
            title = line(ui.text("", 13, NexusUi.TEXT));
            title.setMaxLines(2);
            metric = line(ui.text("", 11, NexusUi.MUTED));
            words.addView(title, new LayoutParams(-1, -2));
            words.addView(metric, new LayoutParams(-1, -2));
            boolean above = Math.sin(angle()) < 0;
            LayoutParams disc = new LayoutParams(ui.dp(NODE_DP), ui.dp(NODE_DP)), text = new LayoutParams(-1, -2);
            if (above) text.bottomMargin = ui.dp(5); else text.topMargin = ui.dp(5);
            addView(above ? words : ring, above ? text : disc);
            addView(above ? ring : words, above ? disc : text);
            setTag("weight:" + slot);
            setFocusable(true);
            if (Build.VERSION.SDK_INT >= 28) setScreenReaderFocusable(true);
            setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); drop(); home.explain(); });
        }

        private TextView line(TextView view) {
            view.setGravity(Gravity.CENTER);
            view.setMaxLines(1);
            view.setEllipsize(TextUtils.TruncateAt.END);
            return view;
        }

        /** Il più pesante in alto, gli altri ai lati e in basso, sempre equidistanti. */
        double angle() { return Math.toRadians(-90 + 72 * new int[] { 0, 1, 4, 2, 3 }[slot]); }

        void show(Weight weight) {
            if (weight == null) { name = ""; ring.set(0, 0); setEnabled(false); setClickable(false); place(shown); return; }
            boolean fresh = !weight.name.equals(name);
            name = weight.name;
            if (fresh) { title.setText(name); ring.from(0f); }
            String kind = NAMES[weight.kind];
            if (!kind.contentEquals(metric.getText())) metric.setText(kind);
            ring.set((float) weight.value / 100f, LoadTone.color((float) weight.value / 100f));
            setEnabled(true);
            setClickable(true);
            setContentDescription(name + ", " + Math.round(weight.value) + "% " + SPOKEN[weight.kind]);
            place(shown);
        }

        /** Nasce dal nucleo, si allontana fino al suo posto e lo accompagna mentre si muove. */
        void place(float value) {
            shown = value;
            boolean present = !name.isEmpty();
            float eased = value * (2f - value), far = (.55f + .45f * eased) * Math.min(1f, share);
            setAlpha(present ? eased : 0f);
            setImportantForAccessibility(present && value > 0f ? IMPORTANT_FOR_ACCESSIBILITY_YES : IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            float x = nowX + (float) Math.cos(angle()) * spreadX * far, y = nowY + (float) Math.sin(angle()) * spreadY * far;
            setTranslationX(x - getWidth() / 2f);
            // Al suo posto sta il cerchio, non il blocco con le parole.
            setTranslationY(y - ring.getTop() - ring.getHeight() / 2f);
        }

        @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
            super.onLayout(changed, left, top, right, bottom);
            place(shown);
        }
    }

    /** Il peso come arco, con il numero dentro. Si muove solo quando cambia. */
    private final class Ring extends NexusCanvasView {
        private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), digits = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF bounds = new RectF();
        private float value, target;
        private int tone = NexusUi.ACCENT;
        private ValueAnimator change;

        Ring(Context context) {
            super(context, LiftedMark.this.motion);
            line.setStyle(Paint.Style.STROKE);
            line.setStrokeCap(Paint.Cap.ROUND);
            digits.setTypeface(ui.bold(ui.text("", 15, NexusUi.TEXT)).getTypeface());
            digits.setTextAlign(Paint.Align.CENTER);
            digits.setColor(NexusUi.TEXT);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void from(float start) { value = start; }

        void set(float next, int color) {
            tone = color;
            if (Math.abs(next - target) < .004f && change != null) { invalidate(); return; }
            target = next;
            if (change != null) change.cancel();
            if (!motion.enabled()) { value = next; invalidate(); return; }
            change = ValueAnimator.ofFloat(value, next);
            change.setDuration(motion.duration(NexusMotion.SPRING));
            change.setInterpolator(motion.standard());
            change.addUpdateListener(animation -> { value = (float) animation.getAnimatedValue(); invalidate(); });
            change.start();
        }

        @Override protected void onDraw(Canvas canvas) {
            float stroke = dp(3), inset = stroke / 2f + dp(1);
            bounds.set(inset, inset, getWidth() - inset, getHeight() - inset);
            line.setStyle(Paint.Style.FILL);
            line.setColor(Color.argb(150, 8, 24, 26));
            canvas.drawOval(bounds, line);
            line.setStyle(Paint.Style.STROKE);
            line.setStrokeWidth(stroke);
            line.setColor(Color.argb(44, 150, 226, 224));
            canvas.drawOval(bounds, line);
            line.setColor(tone);
            canvas.drawArc(bounds, -90f, Math.max(4f, 360f * value), false, line);
            digits.setTextSize(getWidth() * .29f);
            canvas.drawText(String.format(Locale.ITALIAN, "%d%%", Math.max(1, Math.round(value * 100f))), getWidth() / 2f, getHeight() / 2f - (digits.ascent() + digits.descent()) / 2f, digits);
        }
    }

    // #endregion

    // #region App portata sul segno

    /** Altezza della fascia che chiude, e posto di ciascuna delle due app nel segno. */
    private static final int DEPTH_DP = 150, THROW_DP = 118, SEAT_DP = 24;
    private float fromX, fromY, startX, startY;
    private boolean moved, hot, deep;
    private Cargo cargo;

    /**
     * Un'app si solleva sotto il dito: il segno la apre (o la riduce a icona, se è già sulla scrivania), il fondo dello schermo la chiude. Coordinate dello schermo.
     */
    void lift(Cargo load, float rawX, float rawY, int top) {
        drop();
        carrying = true;
        moved = hot = deep = released = false;
        cargo = load;
        int[] here = new int[2];
        ((View) getParent()).getLocationOnScreen(here);
        startX = fromX = rawX - here[0];
        startY = fromY = rawY - here[1];
        float orbit = Math.min(ui.dp(66), getHeight() * .15f);
        goalX = getWidth() / 2f;
        goalY = top + orbit + ui.dp(44);
        // Se il dito è già lassù il segno si mette altrove, sopra gli avvisi o di lato: non si apre nulla senza averlo portato.
        if (fromY < goalY + ui.dp(REACH_DP + 70)) {
            if (getWidth() > getHeight()) { goalX = getWidth() * (fromX < getWidth() / 2f ? .78f : .22f); goalY = getHeight() / 2f; }
            else goalY = getHeight() - orbit - ui.dp(190);
        }
        goalScale = orbit / (ORBIT * ui.dp(CORE_DP));
        for (Node node : nodes) node.setVisibility(INVISIBLE);
        core.setMood(NexusUi.ACCENT, ControlCoreView.ENERGY_LISTENING, 1f, false);
        // Chi è già nel segno aspetta la compagna da un lato, e il nucleo le fa posto.
        beside.setImageDrawable(load.beside);
        beside.animate().cancel();
        beside.setScaleX(.8f);
        beside.setScaleY(.8f);
        core.setHollow(load.beside != null || load.lowers, motion.enabled());
        depth.bottom(home.systemBottom());
        plate.setImageDrawable(load.icon);
        plate.setAlpha(1f);
        plate.setScaleX(1f);
        plate.setScaleY(1f);
        plate.setVisibility(VISIBLE);
        leaveHeader();
        put(plate, fromX, fromY - ui.dp(LIFT_DP));
        plate.animate().scaleX(1.24f).scaleY(1.24f).setDuration(motion.duration(NexusMotion.RELEASE)).setInterpolator(motion.spring()).start();
        settle(true);
    }

    /** L'icona sta sopra il dito, che altrimenti la coprirebbe. */
    private static final int LIFT_DP = 30;

    void carry(MotionEvent event) {
        int[] here = new int[2];
        getLocationOnScreen(here);
        float x = event.getRawX() - here[0], y = event.getRawY() - here[1];
        int action = event.getActionMasked();
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) { release(action == MotionEvent.ACTION_UP); return; }
        if (action != MotionEvent.ACTION_MOVE) return;
        if (!moved && Math.hypot(x - startX, y - startY) > ViewConfiguration.get(getContext()).getScaledTouchSlop()) moved = true;
        fromX = x;
        fromY = y;
        float px = x, py = y - ui.dp(LIFT_DP), away = (float) Math.hypot(px - goalX, py - goalY), reach = ui.dp(REACH_DP);
        boolean over = moved && away < reach;
        if (over != hot) {
            hot = over;
            performHapticFeedback(over ? HapticFeedbackConstants.CONTEXT_CLICK : HapticFeedbackConstants.CLOCK_TICK);
            core.setMood(NexusUi.ACCENT, over ? ControlCoreView.ENERGY_SPEAKING : ControlCoreView.ENERGY_LISTENING, 1f, true);
            // Accanto alla compagna prende la sua stessa misura: nel segno ci stanno tutte e due.
            if (cargo != null && cargo.beside != null) grow(over ? .8f : 1.24f);
        }
        // In fondo si chiude: la fascia si accende scendendo, e solo dopo averla portata giù davvero.
        if (cargo != null && cargo.close != null) {
            float line = Math.max(getHeight() - ui.dp(THROW_DP), Math.min(startY + ui.dp(56), getHeight() - ui.dp(24)));
            boolean low = moved && !over && y > line;
            if (low != deep) {
                deep = low;
                performHapticFeedback(low ? HapticFeedbackConstants.CONTEXT_CLICK : HapticFeedbackConstants.CLOCK_TICK);
                grow(low ? .92f : 1.24f);
            }
            depth.show(moved ? low ? 1f : .55f * Math.max(0f, Math.min(1f, 1f - (line - y) / ui.dp(260))) : 0f, low);
        }
        // Avvicinandosi l'orbita si carica e il segno attira l'icona.
        float near = Math.max(0f, Math.min(1f, 1f - (away - reach) / ui.dp(220)));
        core.setCharge(over ? 1f : .9f * near * near);
        core.lean((px - goalX) / Math.max(1f, away) * .5f * near, (py - goalY) / Math.max(1f, away) * .5f * near);
        boolean two = cargo != null && cargo.beside != null;
        if (cargo != null && cargo.lowers) { sign.setScaleX(over ? 1.16f : 1f); sign.setScaleY(over ? 1.16f : 1f); }
        float pull = over ? two ? .92f : .35f : 0f, seat = two ? ui.dp(SEAT_DP) : 0f;
        put(plate, px + (goalX + seat - px) * pull, py + (goalY - py) * pull);
    }

    private void grow(float scale) {
        plate.animate().scaleX(scale).scaleY(scale).setDuration(motion.duration(NexusMotion.QUICK)).setInterpolator(motion.standard()).start();
    }

    private void release(boolean lifted) {
        boolean opens = lifted && hot, closes = lifted && deep;
        Runnable then = cargo == null ? null : opens ? cargo.open : closes ? cargo.close : null;
        boolean pair = opens && cargo.beside != null;
        core.lean(0f, 0f);
        plate.animate().cancel();
        if (opens) {
            performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS);
            if (pair) {
                // Fianco a fianco come sullo schermo del PC, un attimo per vederle insieme.
                plate.animate().translationX(goalX + ui.dp(SEAT_DP) - plate.getWidth() / 2f).translationY(goalY - plate.getHeight() / 2f).scaleX(.8f).scaleY(.8f)
                    .setDuration(motion.duration(NexusMotion.ENTER)).setInterpolator(motion.spring()).start();
                postDelayed(() -> { if (!carrying) return; for (View half : new View[] { plate, beside }) half.animate().alpha(0f).setDuration(motion.duration(NexusMotion.EXIT)).start(); }, motion.duration(NexusMotion.SECTION_SWAP));
            } else if (cargo.lowers) {
                // Come sul PC: scende e si appiattisce sulla linea della barra.
                plate.animate().translationX(goalX - plate.getWidth() / 2f).translationY(goalY + ui.dp(12) - plate.getHeight() / 2f).scaleX(.5f).scaleY(.06f).alpha(0f)
                    .setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.emphasized()).start();
            } else plate.animate().translationX(goalX - plate.getWidth() / 2f).translationY(goalY - plate.getHeight() / 2f).scaleX(.2f).scaleY(.2f).alpha(0f)
                .setDuration(motion.duration(NexusMotion.ENTER)).setInterpolator(motion.emphasized()).start();
            // L'app è entrata nel segno: un attimo di luce piena, poi torna accanto al nome.
            postDelayed(() -> { if (carrying) settle(false); }, motion.duration(pair ? NexusMotion.SPRING : NexusMotion.SECTION_SWAP));
        } else if (closes) {
            // Cade oltre il bordo e non torna.
            performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS);
            core.setCharge(0f);
            plate.animate().translationY(getHeight() + ui.dp(20)).scaleX(.6f).scaleY(.6f).alpha(0f)
                .setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.emphasized()).start();
            settle(false);
        } else {
            core.setCharge(0f);
            plate.animate().translationX(startX - plate.getWidth() / 2f).translationY(startY - plate.getHeight() / 2f).scaleX(1f).scaleY(1f).alpha(0f)
                .setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.emphasized()).start();
            settle(false);
        }
        depth.fade();
        released = true;
        if (then != null) then.run();
    }

    private boolean released;

    /** Il dito è ancora giù con l'app sollevata. */
    boolean held() { return carrying && !released; }

    /** Il fondo dello schermo mentre si porta un'app aperta: più ci si avvicina, più si accende. */
    private final class Depth extends NexusCanvasView {
        private final Paint wash = new Paint(), line = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float shown, goal;
        private boolean armed;
        private int bottom;
        private ValueAnimator change;

        Depth(Context context) {
            super(context, LiftedMark.this.motion);
            line.setStyle(Paint.Style.STROKE);
            line.setStrokeCap(Paint.Cap.ROUND);
            setVisibility(INVISIBLE);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        void bottom(int inset) { bottom = inset; }

        @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
            wash.setShader(new android.graphics.LinearGradient(0, height, 0, 0, Color.argb(150, 196, 62, 62), Color.argb(0, 196, 62, 62), android.graphics.Shader.TileMode.CLAMP));
        }

        void show(float next, boolean over) {
            if (change != null) change.cancel();
            armed = over;
            goal = shown = next;
            setVisibility(next > 0f ? VISIBLE : INVISIBLE);
            invalidate();
        }

        void fade() {
            if (shown <= 0f) return;
            change = ValueAnimator.ofFloat(shown, 0f);
            change.setDuration(motion.duration(NexusMotion.CONTENT_SWAP));
            change.addUpdateListener(animation -> { shown = (float) animation.getAnimatedValue(); if (shown <= 0f) setVisibility(INVISIBLE); invalidate(); });
            change.start();
        }

        @Override protected void onDraw(Canvas canvas) {
            wash.setAlpha(Math.round(255 * shown));
            canvas.drawRect(0, 0, getWidth(), getHeight(), wash);
            // Una croce che si apre: il segno di «Chiudi» usato in tutto Control.
            float arm = dp(9) * (armed ? 1.18f : .7f + .3f * shown), x = getWidth() / 2f, y = getHeight() - bottom - dp(34);
            line.setStrokeWidth(dp(armed ? 3 : 2));
            line.setColor(Color.argb(Math.round(255 * Math.min(1f, shown * 1.4f)), 255, armed ? 236 : 196, armed ? 236 : 196));
            canvas.drawLine(x - arm, y - arm, x + arm, y + arm, line);
            canvas.drawLine(x + arm, y - arm, x - arm, y + arm, line);
        }
    }

    // #endregion

    // #region L'ultima ora, girando un dito attorno al nucleo

    private static final int TRACK_DP = 15, MINUTES = 60, STEP = 5;
    private static final long MINUTE_MS = 60_000L;
    private JSONObject latest;
    private JSONObject[] minutes;
    private long openedAt;
    private boolean tracking, scrubbing;
    private float ago, turned, lastAngle;
    private int shownMinute;
    private ValueAnimator homecoming;

    /** Un punto al minuto dal PC; i minuti che mancano erano di riposo. */
    void remember(JSONObject answer) {
        JSONArray list = answer == null || !answer.optBoolean("available") ? null : answer.optJSONArray("minutes");
        if (!out || carrying || list == null || list.length() == 0) return;
        openedAt = System.currentTimeMillis();
        JSONObject[] next = new JSONObject[MINUTES];
        for (int index = 0; index < list.length(); index++) {
            JSONObject minute = list.optJSONObject(index);
            long back = minute == null ? -1L : (openedAt - minute.optLong("at")) / MINUTE_MS;
            if (back >= 0L && back < MINUTES) next[(int) back] = minute;
        }
        minutes = next;
        hour.reveal();
    }

    private static float loadOf(JSONObject minute) { return minute == null ? 0f : (float) Math.max(minute.optDouble("gpu"), minute.optDouble("cpu") * .7) / 100f; }

    @SuppressLint("ClickableViewAccessibility")
    @Override public boolean onTouchEvent(MotionEvent event) {
        float dx = event.getX() - goalX, dy = event.getY() - goalY, far = (float) Math.hypot(dx, dy), radius = hour.radius();
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                tracking = minutes != null && !carrying && share > .9f && far > radius * .45f && far < radius + ui.dp(26);
                if (!tracking) return super.onTouchEvent(event);
                if (homecoming != null) homecoming.cancel();
                homecoming = null;
                lastAngle = angle(dx, dy);
                turned = -ago * 360f / MINUTES;
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!tracking) return super.onTouchEvent(event);
                // Vicino al centro l'angolo non dice più nulla.
                if (far < radius * .3f) return true;
                float now = angle(dx, dy), step = (now - lastAngle + 540f) % 360f - 180f;
                lastAngle = now;
                turned = Math.max(-354f, Math.min(0f, turned + step));
                if (!scrubbing) {
                    if (Math.abs(step) * Math.PI / 180f * radius < 1f && turned > -4f) return true;
                    scrubbing = true;
                    core.setHollow(true, motion.enabled());
                    moment.animate().alpha(1f).setDuration(motion.duration(NexusMotion.QUICK)).start();
                    performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
                }
                glance(-turned * MINUTES / 360f, true);
                return true;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                if (!tracking) return super.onTouchEvent(event);
                tracking = false;
                if (scrubbing) endScrub(true);
                else if (event.getActionMasked() == MotionEvent.ACTION_UP) performClick();
                return true;
            default: return tracking || super.onTouchEvent(event);
        }
    }

    private static float angle(float x, float y) { return (float) Math.toDegrees(Math.atan2(y, x)); }

    /** Com'era {@code back} minuti fa. */
    private void glance(float back, boolean felt) {
        ago = back;
        hour.invalidate();
        int minute = Math.round(back);
        if (minute == shownMinute) return;
        if (felt && minute / STEP != shownMinute / STEP) performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
        shownMinute = minute;
        moment.setText(Formats.clock(openedAt - minute * MINUTE_MS));
        if (minute == 0) { if (latest != null) seat(weights(latest), LoadTone.of(latest)); return; }
        JSONObject then = minutes == null ? null : minutes[Math.min(MINUTES - 1, minute)];
        seat(weights(then == null ? null : then.optJSONObject("programs"), latest == null ? 0 : Formats.big(latest, "memory", "totalBytes")), loadOf(then));
    }

    /** Alzato il dito si torna ad adesso, ripercorrendo la strada. */
    private void endScrub(boolean animated) {
        if (homecoming != null) homecoming.cancel();
        homecoming = null;
        tracking = false;
        if (!scrubbing) return;
        moment.animate().cancel();
        if (!animated || !motion.enabled()) {
            scrubbing = false;
            moment.setAlpha(0f);
            core.setHollow(false, false);
            glance(0f, false);
            return;
        }
        ValueAnimator back = homecoming = ValueAnimator.ofFloat(ago, 0f);
        back.setDuration(motion.duration(NexusMotion.BACK_COMMIT));
        back.setInterpolator(motion.emphasized());
        back.addUpdateListener(animation -> { ago = (float) animation.getAnimatedValue(); hour.invalidate(); });
        back.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) {
                if (homecoming != back) return;
                homecoming = null;
                scrubbing = false;
                glance(0f, false);
            }
        });
        back.start();
        moment.animate().alpha(0f).setDuration(motion.duration(NexusMotion.ENTER)).start();
        core.setHollow(false, true);
    }

    @Override public void onInitializeAccessibilityNodeInfo(android.view.accessibility.AccessibilityNodeInfo info) {
        super.onInitializeAccessibilityNodeInfo(info);
        if (minutes == null) return;
        info.addAction(android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD);
        info.addAction(android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD);
    }

    /** Con il lettore di schermo si va indietro e avanti di cinque minuti. */
    @Override public boolean performAccessibilityAction(int action, android.os.Bundle arguments) {
        boolean back = action == android.view.accessibility.AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD;
        if (minutes == null || !back && action != android.view.accessibility.AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) return super.performAccessibilityAction(action, arguments);
        float next = Math.max(0f, Math.min(MINUTES - 1, ago + (back ? STEP : -STEP)));
        if (next == 0f) { endScrub(false); announceForAccessibility("Adesso"); return true; }
        scrubbing = true;
        core.setHollow(true, false);
        moment.setAlpha(1f);
        glance(next, false);
        StringBuilder words = new StringBuilder("Alle ").append(moment.getText());
        for (Node node : nodes) if (!node.name.isEmpty()) words.append(", ").append(node.getContentDescription());
        announceForAccessibility(words);
        return true;
    }

    /** Sessanta minuti attorno all'orbita: adesso è in alto, il passato va in senso antiorario. Più un minuto pesava, più è acceso. */
    private final class HourRing extends NexusCanvasView {
        private final Paint tick = new Paint(Paint.ANTI_ALIAS_FLAG), bead = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF bounds = new RectF();
        private float radius, drawn;
        private ValueAnimator reveal;

        HourRing(Context context) {
            super(context, LiftedMark.this.motion);
            tick.setStyle(Paint.Style.STROKE);
            tick.setStrokeCap(Paint.Cap.ROUND);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        }

        float radius() { return radius; }

        void reset(float next) {
            if (reveal != null) reveal.cancel();
            radius = next;
            drawn = 0f;
            invalidate();
        }

        /** Si traccia da adesso all'indietro: dice da sé in che verso va il tempo. */
        void reveal() {
            if (!motion.enabled()) { drawn = 1f; invalidate(); return; }
            reveal = ValueAnimator.ofFloat(0f, 1f);
            reveal.setDuration(motion.duration(NexusMotion.SPRING));
            reveal.setInterpolator(motion.standard());
            reveal.addUpdateListener(animation -> { drawn = (float) animation.getAnimatedValue(); invalidate(); });
            reveal.start();
        }

        @Override protected void onDraw(Canvas canvas) {
            if (minutes == null || drawn <= 0f) return;
            float x = getWidth() / 2f, y = getHeight() / 2f, slice = 360f / MINUTES;
            bounds.set(x - radius, y - radius, x + radius, y + radius);
            for (int index = 0; index < MINUTES * drawn; index++) {
                float load = loadOf(minutes[index]);
                boolean here = scrubbing && Math.abs(index - ago) < 2.5f;
                tick.setStrokeWidth(dp(1) + dp(3) * Math.min(1f, load) + (here ? dp(1) : 0));
                int tone = minutes[index] == null ? Color.rgb(120, 170, 170) : LoadTone.color(load);
                tick.setColor(Color.argb(minutes[index] == null ? 40 : Math.round(110 + 145 * Math.min(1f, load)), Color.red(tone), Color.green(tone), Color.blue(tone)));
                canvas.drawArc(bounds, -90f - slice * index - .6f, 1.2f, false, tick);
            }
            double at = Math.toRadians(-90f - slice * ago);
            float bx = x + (float) Math.cos(at) * radius, by = y + (float) Math.sin(at) * radius;
            bead.setColor(Color.argb(60, 190, 250, 246));
            canvas.drawCircle(bx, by, dp(scrubbing ? 11 : 7), bead);
            bead.setColor(Color.rgb(226, 252, 250));
            canvas.drawCircle(bx, by, dp(scrubbing ? 5 : 3), bead);
        }
    }

    // #endregion
}
