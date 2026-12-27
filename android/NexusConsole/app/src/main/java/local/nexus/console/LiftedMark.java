package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.ControlCoreView;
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
    }

    private static final int CORE_DP = 260, HEADER_ORBIT_DP = 15, SLOTS = 5, NODE_DP = 56, LABEL_DP = 100, REACH_DP = 84;
    /** Raggio dell'orbita in parti del lato della vista. */
    private static final float ORBIT = .4f;

    private final NexusUi ui;
    private final Motion motion;
    private final Home home;
    private final ControlCoreView core;
    private final ImageView plate;
    private final Node[] nodes = new Node[SLOTS];
    private float share, nowX, nowY, goalX, goalY, goalScale, spreadX, spreadY;
    private ValueAnimator run;
    private boolean out, carrying;

    LiftedMark(NexusUi ui, Home home) {
        super(ui.context());
        this.ui = ui;
        this.motion = ui.motion();
        this.home = home;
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
        if (run != null) run.cancel();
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
        if (run != null) run.cancel();
        if (!motion.enabled()) { follow(goal); if (!open) drop(); return; }
        ValueAnimator next = run = ValueAnimator.ofFloat(share, goal);
        next.setDuration(motion.duration(open ? NexusMotion.SPRING : NexusMotion.BACK_COMMIT));
        next.setInterpolator(open ? motion.spring() : motion.emphasized());
        next.addUpdateListener(animation -> { if (run == next) follow((float) animation.getAnimatedValue()); });
        next.addListener(new AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(Animator animation) { if (run == next && !open) drop(); }
        });
        next.start();
    }

    /** Tutto com'era, subito: pausa, cambio di pagina, collegamento perso. */
    void drop() {
        ValueAnimator last = run;
        run = null;
        if (last != null) last.cancel();
        if (!out) return;
        out = carrying = false;
        share = 0f;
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
            goalScale = Math.max(ui.dp(26), Math.min(ui.dp(94), Math.min(spreadX, spreadY) - ui.dp(NODE_DP / 2 + 12))) / (ORBIT * ui.dp(CORE_DP));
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
        JSONObject activity = snapshot == null ? null : snapshot.optJSONObject("activity"), programs = activity == null ? null : activity.optJSONObject("programs");
        Map<String, Weight> all = new HashMap<>();
        double ram = snapshot == null ? 0 : Formats.big(snapshot, "memory", "totalBytes");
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
        float load = LoadTone.of(snapshot);
        core.setMood(LoadTone.color(load), ControlCoreView.ENERGY_LISTENING + (ControlCoreView.ENERGY_SPEAKING - ControlCoreView.ENERGY_LISTENING) * load, 1f, out && motion.enabled());
        List<Weight> heavy = weights(snapshot);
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

    private float fromX, fromY, startX, startY;
    private boolean moved, hot;
    private Runnable open, still;

    /**
     * Un'app si solleva sotto il dito. {@code launch}: lasciata sul segno. {@code inPlace}: lasciata dov'era, senza muoverla.
     * Coordinate dello schermo.
     */
    void lift(AppPlateDrawable icon, float rawX, float rawY, int top, Runnable launch, Runnable inPlace) {
        drop();
        carrying = true;
        moved = hot = released = false;
        open = launch;
        still = inPlace;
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
        plate.setImageDrawable(icon);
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
        }
        // Avvicinandosi l'orbita si carica e il segno attira l'icona.
        float near = Math.max(0f, Math.min(1f, 1f - (away - reach) / ui.dp(220)));
        core.setCharge(over ? 1f : .9f * near * near);
        core.lean((px - goalX) / Math.max(1f, away) * .5f * near, (py - goalY) / Math.max(1f, away) * .5f * near);
        float pull = over ? .35f : 0f;
        put(plate, px + (goalX - px) * pull, py + (goalY - py) * pull);
    }

    private void release(boolean lifted) {
        boolean opens = lifted && hot, stays = lifted && !moved;
        Runnable then = opens ? open : stays ? still : null;
        open = still = null;
        core.lean(0f, 0f);
        plate.animate().cancel();
        if (opens) {
            performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS);
            plate.animate().translationX(goalX - plate.getWidth() / 2f).translationY(goalY - plate.getHeight() / 2f).scaleX(.2f).scaleY(.2f).alpha(0f)
                .setDuration(motion.duration(NexusMotion.ENTER)).setInterpolator(motion.emphasized()).start();
            // L'app è entrata nel segno: un attimo di luce piena, poi torna accanto al nome.
            postDelayed(() -> { if (carrying) settle(false); }, motion.duration(NexusMotion.SECTION_SWAP));
        } else {
            core.setCharge(0f);
            plate.animate().translationX(startX - plate.getWidth() / 2f).translationY(startY - plate.getHeight() / 2f).scaleX(1f).scaleY(1f).alpha(0f)
                .setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.emphasized()).start();
            settle(false);
        }
        released = true;
        if (then != null) then.run();
    }

    private boolean released;

    /** Il dito è ancora giù con l'app sollevata. */
    boolean held() { return carrying && !released; }

    // #endregion
}
