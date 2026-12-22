package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.LinkPathView;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.graphics.Color;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * Scena unica di Control: collegamento, conferme dei comandi, conto alla rovescia, varco offline e «Scollegato» sono
 * stati della stessa superficie, quindi da «Spegnere il PC?» a «PC spento» il nucleo è sempre lo stesso.
 *
 * Regola di movimento: una cosa per volta. L'emblema è sempre lo stesso nucleo e cambia solo colore ed energia; se
 * cambia lo stato, il blocco sotto sfuma tutto insieme; se cambia solo un'etichetta, si aggiorna e basta. Il tocco
 * sull'emblema scambia la spiegazione con gli ultimi tentativi nello stesso spazio: niente si sposta.
 */
final class GateStage {
    static final class Action {
        final String key, label, glyph, description;
        final int iconColor;
        final boolean primary, enabled;
        final Runnable onClick;
        boolean danger;

        Action(String key, String label, String glyph, int iconColor, boolean primary, boolean enabled, String description, Runnable onClick) {
            this.key = key;
            this.label = label;
            this.glyph = glyph;
            this.iconColor = iconColor;
            this.primary = primary;
            this.enabled = enabled;
            this.description = description;
            this.onClick = onClick;
        }

        /** Comando che spegne o interrompe: superficie rossa. */
        Action danger(boolean value) { danger = value; return this; }

        private String shape() { return key + ":" + glyph + ":" + primary + ":" + iconColor + ":" + danger; }
    }

    /** Umore del nucleo: tinta, energia e quanto è vivo (0 spento, 1 acceso). */
    enum Mood {
        CONNECTING(NexusUi.ACCENT, ControlCoreView.ENERGY_THINKING, 1f),
        OFFLINE(Color.rgb(104, 124, 126), ControlCoreView.ENERGY_ERROR, 0f),
        SERVER_OFF(Color.rgb(246, 190, 128), ControlCoreView.ENERGY_IDLE, .4f),
        STARTING(NexusUi.ACCENT, ControlCoreView.ENERGY_SPEAKING, 1f),
        WAKING(NexusUi.ACCENT, ControlCoreView.ENERGY_LISTENING, .6f),
        ASK_STOP(NexusUi.DANGER, ControlCoreView.ENERGY_LISTENING, .75f),
        ASK_RESTART(Color.rgb(142, 211, 211), ControlCoreView.ENERGY_LISTENING, .9f),
        STOPPING(NexusUi.DANGER, ControlCoreView.ENERGY_SPEAKING, 1f);

        final int tone;
        final float energy, life;

        Mood(int tone, float energy, float life) { this.tone = tone; this.energy = energy; this.life = life; }
    }

    static final class Spec {
        Mood mood = Mood.CONNECTING;
        String emblemDescription = "";
        /** Al centro del nucleo: il segno del comando oppure un numero che scende; null lascia il nucleo intero. */
        String badge, counter;
        String title = "";
        String detail = "";
        /** Stato di PC e server nel percorso ({@link LinkPathView}); -1 lo nasconde. */
        int pc = -1, server = -1;
        /** Ultimi tentativi, al posto della spiegazione quando `attemptsShown`; null se la scena non li ha. */
        String attempts;
        boolean attemptsShown;
        final List<Action> actions = new ArrayList<>();
        /** Nota piccola sotto i pulsanti principali; null la nasconde. */
        String note;
        /** Pulsanti dopo la nota (es. «Riprova»), così la nota resta accanto al pulsante che spiega. */
        final List<Action> secondary = new ArrayList<>();
        /** Riga viva aggiornata da chi possiede la scena. */
        boolean pulse;
        String footnote;
        /** All'avvio si vede solo il nucleo: i testi arrivano dopo questi millisecondi, se il PC non ha già risposto. */
        long quietMs;
        /** Tocco sull'emblema (per TalkBack: azione con questo nome); null se non serve. */
        Runnable emblemAction;
        String emblemActionLabel;

        private String structure() {
            StringBuilder key = new StringBuilder(title).append('|').append(detail).append('|').append(note).append('|').append(pulse)
                .append('|').append(footnote).append('|').append(pc < 0);
            for (Action action : actions) key.append('|').append(action.shape());
            for (Action action : secondary) key.append('/').append(action.shape());
            return key.toString();
        }
    }

    private final ConsoleShell shell;
    private final NexusUi ui;
    private final Motion motion;
    private int generation = -1;
    private String owner = "";
    private boolean builtWide;
    private FrameLayout emblemHolder;
    private ControlCoreView emblem;
    private ImageView badge;
    private TextView counter;
    private LinearLayout columnView, actions, secondary;
    private LinkPathView path;
    private TextView title, detail, attempts, note, pulse, footnote;
    private boolean attemptsVisible, anchored;
    private String structure = "";
    /** Stato in arrivo mentre il blocco sta sfumando: vale sempre l'ultimo. */
    private Spec pending;
    private long ringFrom, ringUntil;

    GateStage(ConsoleShell shell, NexusUi ui) {
        this.shell = shell;
        this.ui = ui;
        this.motion = ui.motion();
    }

    /** La scena è la superficie a schermo (nessun'altra schermata l'ha sostituita). */
    boolean onScreen() { return generation >= 0 && generation == shell.contentGeneration() && title != null; }

    /** La scena è a schermo e l'ultimo a disegnarla è {@code who}. */
    boolean ownedBy(String who) { return onScreen() && owner.equals(who); }

    TextView pulseLine() { return pulse; }

    /** L'emblema a schermo, per il volo da e verso il pulsante toccato; null se la scena non c'è. */
    View flyingEmblem() { return onScreen() ? emblemHolder : null; }

    /** Mostra lo stato richiesto: se la scena non è a schermo entra una volta sola, altrimenti cambia sul posto. */
    void present(String who, Spec spec, boolean entrance) {
        boolean wide = wide();
        boolean inPlace = onScreen() && wide == builtWide;
        if (!owner.equals(who)) ring(0L, 0L);
        owner = who;
        if (!inPlace) {
            if (entrance && !onScreen()) shell.enterNext();
            pending = null;
            shell.swapContent(() -> build(wide));
            generation = shell.contentGeneration();
            if (spec.quietMs > 0L && motion.enabled()) {
                columnView.setAlpha(0f);
                columnView.animate().alpha(1f).setStartDelay(spec.quietMs).setDuration(motion.duration(NexusMotion.ENTER)).setInterpolator(motion.standard()).start();
            }
        }
        boolean animate = inPlace && motion.enabled();
        emblem.setMood(spec.mood.tone, spec.mood.energy, spec.mood.life, animate);
        emblem.setRing(ringFrom, ringUntil);
        setCenter(spec, animate);
        setEmblemAction(spec);
        if (pending != null) { pending = spec; return; }
        if (!animate || spec.structure().equals(structure)) { apply(spec); showAttempts(spec.attemptsShown, animate); enterFromCommand(inPlace); return; }
        pending = spec;
        int shownAt = generation;
        columnView.animate().cancel();
        columnView.animate().setStartDelay(0L).alpha(0f).setDuration(motion.duration(NexusMotion.QUICK)).setInterpolator(motion.standard()).withEndAction(() -> {
            Spec next = pending;
            pending = null;
            if (next == null || shownAt != generation) return;
            apply(next);
            showAttempts(next.attemptsShown, false);
            columnView.animate().alpha(1f).setDuration(motion.duration(NexusMotion.ENTER)).setInterpolator(motion.standard()).start();
        }).start();
    }

    /** Aperta da un comando: l'emblema vola dal punto toccato e i testi salgono in sequenza sotto di lui. */
    private void enterFromCommand(boolean inPlace) {
        if (inPlace || !shell.launched()) return;
        shell.flyIn(emblemHolder);
        // I testi aspettano che l'emblema sia passato sopra il loro posto.
        motion.waveChildren(columnView, TEXT_LEAD_MS, this::onScreen);
    }

    /** Numero al centro (i secondi che mancano), sul posto. */
    void setCounter(String text) {
        if (onScreen() && !text.contentEquals(counter.getText())) counter.setText(text);
    }

    private static final int TEXT_LEAD_MS = 190;

    private void setCenter(Spec spec, boolean animate) {
        emblem.setHollow(spec.badge != null || spec.counter != null, animate);
        if (spec.badge != null && !spec.badge.equals(badge.getTag())) {
            badge.setTag(spec.badge);
            badge.setImageDrawable(new NexusGlyphDrawable(motion, spec.badge, ControlCoreView.blend(spec.mood.tone, Color.WHITE, .55f), ui.dp(34)));
        }
        if (spec.counter != null) counter.setText(spec.counter);
        fade(badge, spec.badge != null, animate);
        fade(counter, spec.counter != null, animate);
    }

    private void fade(View view, boolean shown, boolean animate) {
        view.animate().cancel();
        if (animate) view.animate().alpha(shown ? 1f : 0f).setDuration(motion.duration(NexusMotion.ENTER)).setInterpolator(motion.standard()).start();
        else view.setAlpha(shown ? 1f : 0f);
    }

    /** Solo la spiegazione e il percorso (le tappe del collegamento), sul posto. */
    void updateStep(String text, int pc, int server) {
        if (!onScreen()) return;
        path.set(pc, server);
        detail.setText(text);
    }

    void setFootnote(String text) {
        if (onScreen()) setOptional(footnote, text);
    }

    /** Anello sottile attorno al nucleo che si riempie fino all'istante dato (uptime); 0 lo toglie. */
    void ring(long from, long until) {
        ringFrom = from;
        ringUntil = until;
        if (emblem != null) emblem.setRing(from, until);
    }

    // #region Costruzione

    private boolean wide() {
        android.content.res.Configuration config = ui.context().getResources().getConfiguration();
        return config.screenWidthDp > config.screenHeightDp && config.screenHeightDp < 560;
    }

    private void build(boolean wide) {
        builtWide = wide;
        structure = "";
        attemptsVisible = false;
        anchored = false;
        LinearLayout content = shell.content;
        content.setGravity(wide ? Gravity.CENTER : Gravity.TOP);
        // Dalla dashboard scorsa in basso la scena parte comunque dall'alto.
        shell.scroll.scrollTo(0, 0);
        emblem = new ControlCoreView(ui.context(), motion);
        emblemHolder = new FrameLayout(ui.context());
        emblemHolder.addView(emblem, new FrameLayout.LayoutParams(-1, -1));
        badge = new ImageView(ui.context());
        badge.setAlpha(0f);
        emblemHolder.addView(badge, new FrameLayout.LayoutParams(ui.dp(34), ui.dp(34), Gravity.CENTER));
        counter = ui.bold(ui.text("", 34, NexusUi.TEXT));
        counter.setGravity(Gravity.CENTER);
        counter.setFontFeatureSettings("tnum");
        counter.setAlpha(0f);
        counter.setTag("power:countdown");
        counter.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_NONE);
        emblemHolder.addView(counter, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        LinearLayout column = new LinearLayout(ui.context());
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER_HORIZONTAL);
        columnView = column;
        if (wide) {
            // In orizzontale emblema a sinistra e colonna a destra: in verticale i pulsanti finivano sotto il bordo.
            android.content.res.Configuration config = ui.context().getResources().getConfiguration();
            LinearLayout row = new LinearLayout(ui.context());
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            openForFlight(row);
            content.addView(row, new LinearLayout.LayoutParams(-1, -2));
            row.addView(emblemHolder, new LinearLayout.LayoutParams(0, ui.dp(Math.min(212, config.screenHeightDp - 96)), .9f));
            row.addView(column, new LinearLayout.LayoutParams(0, -2, 1.1f));
        } else {
            // Emblema ancorato a un terzo dello schermo: cambiano testi e pulsanti, il centro della scena resta fermo.
            LinearLayout scene = new LinearLayout(ui.context());
            scene.setOrientation(LinearLayout.VERTICAL);
            scene.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.TOP);
            openForFlight(scene);
            // I margini del contenuto cambiano con la schermata di provenienza (la dashboard ne ha di più):
            // a layout fatto l'ancora si misura sulla finestra, così l'emblema sta sempre nello stesso punto.
            scene.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> anchor(scene));
            content.addView(scene, new LinearLayout.LayoutParams(-1, -2));
            scene.addView(emblemHolder, new LinearLayout.LayoutParams(-1, ui.dp(EMBLEM_DP)));
            // Su tablet e pieghevole aperto testi e pulsanti restano una colonna leggibile, non una striscia larga.
            int width = ui.context().getResources().getConfiguration().screenWidthDp > 520 ? ui.dp(440) : -1;
            scene.addView(column, new LinearLayout.LayoutParams(width, -2));
        }

        title = ui.bold(ui.text("", 26, NexusUi.TEXT));
        title.setGravity(Gravity.CENTER);
        title.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        title.setPadding(ui.dp(8), ui.dp(wide ? 0 : 6), ui.dp(8), ui.dp(wide ? 8 : 16));
        column.addView(title, new LinearLayout.LayoutParams(-1, -2));

        path = new LinkPathView(ui.context(), motion, title.getTypeface());
        LinearLayout.LayoutParams pathParams = new LinearLayout.LayoutParams(-1, -2);
        pathParams.gravity = Gravity.CENTER_HORIZONTAL;
        pathParams.bottomMargin = ui.dp(wide ? 8 : 16);
        path.setLayoutParams(pathParams);
        column.addView(path);

        // Spiegazione e tentativi occupano lo stesso spazio, misurato sul più alto dei due: scambiarli non sposta nulla.
        FrameLayout body = new FrameLayout(ui.context());
        body.setPadding(ui.dp(18), 0, ui.dp(18), ui.dp(wide ? 8 : 20));
        detail = bodyText();
        attempts = bodyText();
        attempts.setMinLines(3);
        attempts.setVisibility(View.GONE);
        body.addView(detail, new FrameLayout.LayoutParams(-1, -2));
        body.addView(attempts, new FrameLayout.LayoutParams(-1, -2));
        column.addView(body, new LinearLayout.LayoutParams(-1, -2));

        actions = actionColumn();
        column.addView(actions, new LinearLayout.LayoutParams(-1, -2));
        note = smallText(24, wide ? 6 : 12);
        column.addView(note, new LinearLayout.LayoutParams(-1, -2));
        secondary = actionColumn();
        column.addView(secondary, new LinearLayout.LayoutParams(-1, -2));

        pulse = ui.text("", 13, NexusUi.MUTED);
        pulse.setGravity(Gravity.CENTER);
        pulse.setPadding(ui.dp(24), ui.dp(wide ? 4 : 10), ui.dp(24), 0);
        // Può cambiare ogni secondo: TalkBack non deve rileggerla, il titolo resta la regione viva.
        pulse.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_NONE);
        pulse.setVisibility(View.GONE);
        column.addView(pulse, new LinearLayout.LayoutParams(-1, -2));
        footnote = smallText(24, 0);
        footnote.setTextColor(Color.rgb(134, 158, 160));
        footnote.setPadding(ui.dp(24), ui.dp(wide ? 4 : 8), ui.dp(24), 0);
        column.addView(footnote, new LinearLayout.LayoutParams(-1, -2));
    }

    /** L'emblema in volo esce dai bordi del suo contenitore: nessuno deve tagliarlo. */
    private static void openForFlight(LinearLayout parent) {
        parent.setClipChildren(false);
        parent.setClipToPadding(false);
    }

    private TextView bodyText() {
        TextView view = ui.text("", 14, NexusUi.MUTED);
        view.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.TOP);
        view.setLineSpacing(ui.dp(3), 1f);
        return view;
    }

    private TextView smallText(int side, int bottom) {
        TextView view = ui.text("", 12, NexusUi.MUTED);
        view.setGravity(Gravity.CENTER);
        view.setPadding(ui.dp(side), 0, ui.dp(side), ui.dp(bottom));
        view.setVisibility(View.GONE);
        return view;
    }

    private LinearLayout actionColumn() {
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.VERTICAL);
        return row;
    }

    /** Centro dell'emblema a questa quota della finestra, qualunque sia la schermata di provenienza. */
    private static final float ANCHOR = .33f;
    private static final int EMBLEM_DP = 232;

    @SuppressWarnings("deprecation")
    private int systemBottom() {
        android.view.WindowInsets insets = shell.root.getRootWindowInsets();
        return insets == null ? 0 : insets.getSystemWindowInsetBottom();
    }

    private void anchor(LinearLayout scene) {
        int window = shell.root.getHeight();
        if (window <= 0) return;
        // Posizione nel layout, senza le traslazioni dell'animazione d'ingresso.
        int top = 0;
        for (View view = scene; view != null && view != shell.root; view = view.getParent() instanceof View ? (View) view.getParent() : null) {
            top += view.getTop() - view.getScrollY();
        }
        // Con poco spazio (testo grande, schermo piccolo) l'emblema sale e, se non basta, si rimpicciolisce: la scena sta
        // in una schermata sola, sopra la barra di sistema. Scorre soltanto se il contenuto non entra comunque.
        int bottom = Math.max(shell.scroll.getPaddingBottom() + shell.content.getPaddingBottom(), systemBottom() + ui.dp(12));
        int room = window - top - bottom - columnView.getHeight();
        int size = Math.max(ui.dp(120), Math.min(ui.dp(EMBLEM_DP), room));
        int wanted = Math.max(ui.dp(24), Math.round(window * ANCHOR) - size / 2 - top);
        int padding = Math.max(0, Math.min(wanted, room - size));
        int shift = scene.getPaddingTop() - padding;
        boolean resize = Math.abs(emblemHolder.getLayoutParams().height - size) > 2;
        if (Math.abs(shift) <= 2 && !resize) { anchored = true; return; }
        boolean glide = anchored && motion.enabled();
        scene.post(() -> {
            scene.setPadding(0, padding, 0, 0);
            if (resize) {
                emblemHolder.getLayoutParams().height = size;
                emblemHolder.requestLayout();
            }
            // Se lo spazio obbliga a spostarlo, l'emblema scivola: non salta.
            if (glide) {
                emblemHolder.setTranslationY(shift);
                emblemHolder.animate().translationY(0f).setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.emphasized()).start();
            }
        });
    }

    // #endregion

    // #region Aggiornamento sul posto

    private void apply(Spec spec) {
        structure = spec.structure();
        if (!spec.title.contentEquals(title.getText())) title.setText(spec.title);
        if (!spec.detail.contentEquals(detail.getText())) detail.setText(spec.detail);
        if (spec.attempts != null && !spec.attempts.contentEquals(attempts.getText())) attempts.setText(spec.attempts);
        if (spec.attempts == null) attempts.setVisibility(View.GONE);
        else if (attempts.getVisibility() == View.GONE) attempts.setVisibility(View.INVISIBLE);
        path.setVisibility(spec.pc < 0 ? View.GONE : View.VISIBLE);
        if (spec.pc >= 0) path.set(spec.pc, spec.server);
        setActions(actions, spec.actions);
        setOptional(note, spec.note);
        setActions(secondary, spec.secondary);
        pulse.setVisibility(spec.pulse ? View.VISIBLE : View.GONE);
        // In orizzontale l'altezza serve ai pulsanti: il suggerimento resta nella versione verticale e in TalkBack.
        setOptional(footnote, builtWide && spec.emblemAction != null ? null : spec.footnote);
        emblemHolder.setContentDescription(spec.emblemDescription);
    }

    /** Spiegazione e tentativi: esce una, poi entra l'altra, senza scritte sovrapposte e senza altri movimenti. */
    private void showAttempts(boolean show, boolean animate) {
        if (show == attemptsVisible) return;
        attemptsVisible = show;
        TextView leaving = show ? detail : attempts, entering = show ? attempts : detail;
        leaving.animate().cancel();
        entering.animate().cancel();
        Runnable enter = () -> {
            leaving.setVisibility(View.INVISIBLE);
            leaving.setAlpha(1f);
            entering.setVisibility(View.VISIBLE);
            if (!animate) { entering.setAlpha(1f); return; }
            entering.setAlpha(0f);
            entering.animate().alpha(1f).setDuration(motion.duration(NexusMotion.QUICK)).setInterpolator(motion.standard()).start();
        };
        if (!animate) { enter.run(); return; }
        leaving.animate().alpha(0f).setDuration(motion.duration(NexusMotion.PRESS)).setInterpolator(motion.standard()).withEndAction(enter).start();
    }

    private void setEmblemAction(Spec spec) {
        Runnable action = spec.emblemAction;
        emblemHolder.setOnClickListener(action == null ? null : view -> {
            view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
            action.run();
        });
        emblemHolder.setClickable(action != null);
        emblemHolder.setFocusable(action != null);
        emblemHolder.setDefaultFocusHighlightEnabled(false);
        emblemHolder.setOnFocusChangeListener((view, focused) -> emblem.setHighlighted(focused));
        emblemHolder.setAccessibilityDelegate(action == null ? null : new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.addAction(new AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_CLICK, spec.emblemActionLabel));
            }
        });
    }

    /** Stessi pulsanti: cambiano solo etichetta e stato, e chi li sta toccando non li perde. */
    private void setActions(LinearLayout row, List<Action> wanted) {
        boolean same = row.getChildCount() == wanted.size();
        for (int index = 0; same && index < wanted.size(); index++) same = wanted.get(index).shape().equals(row.getChildAt(index).getTag());
        if (!same) {
            row.removeAllViews();
            for (Action action : wanted) {
                Button button = ui.action(action.label, action.glyph, action.iconColor, action.primary, action.danger);
                button.setTag(action.shape());
                button.setMinHeight(ui.dp(builtWide ? 48 : action.primary ? 56 : 50));
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
                params.setMargins(ui.dp(26), 0, ui.dp(26), ui.dp(builtWide ? 6 : 10));
                row.addView(button, params);
            }
        }
        for (int index = 0; index < wanted.size(); index++) {
            Action action = wanted.get(index);
            Button button = (Button) row.getChildAt(index);
            if (!action.label.contentEquals(button.getText())) button.setText(action.label);
            // Un pulsante in attesa («Invio del segnale…») si attenua: si vede che non serve toccarlo.
            float shown = action.enabled ? 1f : .6f;
            if (same && motion.enabled()) button.animate().alpha(shown).setDuration(motion.duration(NexusMotion.QUICK)).start();
            else button.setAlpha(shown);
            button.setEnabled(action.enabled);
            button.setContentDescription(action.description);
            button.setOnClickListener(v -> action.onClick.run());
        }
    }

    private static void setOptional(TextView view, String text) {
        boolean empty = text == null || text.isEmpty();
        if (!empty && !text.contentEquals(view.getText())) view.setText(text);
        view.setVisibility(empty ? View.GONE : View.VISIBLE);
    }

    // #endregion
}
