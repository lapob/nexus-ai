package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.HoldGesture;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusGlyphDrawable;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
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
 * cambia lo stato, il blocco sotto sfuma tutto insieme; se cambia solo un'etichetta, si aggiorna e basta. Dove non c'è
 * nulla da decidere lo stato lo dice il segno al centro: nessuna parola, e il nucleo non si sposta mai.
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
        /** Spento ma pronto: il nucleo aspetta di essere tenuto premuto. */
        READY(Color.rgb(142, 211, 211), ControlCoreView.ENERGY_LISTENING, .5f),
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
        /** Il corpo luminoso del segno: PC presente, spento o cercato. */
        int pc = ControlCoreView.PC_LIT;
        /** Tappe del collegamento attorno al nucleo: fatte e in tutto; 0 lascia libera l'orbita. */
        int done, steps;
        /** Prima scena dell'app: il nucleo si forma davanti agli occhi. */
        boolean awakens;
        final List<Action> actions = new ArrayList<>();
        /** Pulsanti minori sotto i principali (es. «Annulla»). */
        final List<Action> secondary = new ArrayList<>();
        /** Si torna dopo un'assenza: lo stato di prima non deve vedersi nemmeno mentre sfuma. */
        boolean instant;
        /** Tocco sull'emblema (per TalkBack: azione con questo nome); null se non serve. */
        Runnable emblemAction;
        String emblemActionLabel;
        /** Emblema tenuto premuto ({@link HoldGesture}) e il suo nome per TalkBack; null se non serve. */
        Runnable holdAction;
        String holdLabel;

        /** Niente da leggere né da toccare: c'è solo il nucleo. */
        private boolean bare() { return title.isEmpty() && detail.isEmpty() && actions.isEmpty() && secondary.isEmpty(); }

        private String centre() { return badge != null ? badge + mood : counter != null ? "#" : ""; }

        private String structure() {
            StringBuilder key = new StringBuilder(title).append('|').append(detail);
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
    private HoldGesture gesture;
    private ImageView badge;
    private TextView counter;
    private LinearLayout sceneView, columnView, actions, secondary;
    private TextView title, detail;
    private boolean anchored, placed;
    private String structure = "", centre = "";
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
            if (spec.awakens && !shell.launched()) emblem.awaken();
        }
        boolean animate = inPlace && motion.enabled() && !spec.instant;
        emblem.setMood(spec.mood.tone, spec.mood.energy, spec.mood.life, animate);
        emblem.setRing(ringFrom, ringUntil);
        emblem.setSteps(spec.done, spec.steps);
        emblem.setPc(spec.pc);
        gesture.set(spec.emblemAction, spec.emblemActionLabel, spec.holdAction, spec.holdLabel);
        if (pending != null && animate) { pending = spec; return; }
        boolean words = !spec.structure().equals(structure), middle = !spec.centre().equals(centre);
        if (!animate || !words && !middle) {
            pending = null;
            columnView.animate().cancel();
            columnView.setAlpha(1f);
            setCenter(spec, animate);
            apply(spec);
            enterFromCommand(inPlace);
            return;
        }
        // Prima se ne va ciò che c'era, parole e segno insieme, poi arriva il nuovo: mai due stati nello stesso istante.
        pending = spec;
        int shownAt = generation;
        columnView.animate().cancel();
        if (middle) { fade(badge, false, true); fade(counter, false, true); }
        if (words) columnView.animate().setStartDelay(0L).alpha(0f).setDuration(motion.duration(NexusMotion.QUICK)).setInterpolator(motion.standard()).start();
        // Un timer, non la fine dell'animazione: se il sistema la interrompe, la scena resterebbe allo stato di prima.
        columnView.postDelayed(() -> {
            Spec next = pending;
            pending = null;
            if (next == null || shownAt != generation) return;
            setCenter(next, true);
            apply(next);
            columnView.animate().alpha(1f).setDuration(motion.duration(NexusMotion.ENTER)).setInterpolator(motion.standard()).start();
        }, motion.duration(NexusMotion.QUICK));
    }

    /** Aperta da un comando o dalla pagina: il segno arriva dal punto toccato, o dall'intestazione, e i testi salgono sotto di lui. */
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

    private static final int TEXT_LEAD_MS = 230;

    private void setCenter(Spec spec, boolean animate) {
        centre = spec.centre();
        emblem.setHollow(spec.badge != null || spec.counter != null, animate);
        if (spec.badge != null && !centre.equals(badge.getTag())) {
            badge.setTag(centre);
            badge.setImageDrawable(new NexusGlyphDrawable(motion, spec.badge, ControlCoreView.blend(spec.mood.tone, Color.WHITE, .55f), ui.dp(34)));
        }
        if (spec.counter != null) counter.setText(spec.counter);
        fade(badge, spec.badge != null, animate);
        fade(counter, spec.counter != null, animate);
    }

    private void fade(View view, boolean shown, boolean animate) {
        view.animate().cancel();
        if (animate) view.animate().alpha(shown ? 1f : 0f).setDuration(motion.duration(shown ? NexusMotion.ENTER : NexusMotion.QUICK)).setInterpolator(motion.standard()).start();
        else view.setAlpha(shown ? 1f : 0f);
    }

    /** Una tappa del collegamento, sul posto: si chiude un tratto dell'orbita. */
    void setSteps(int done, int steps) {
        if (onScreen()) emblem.setSteps(done, steps);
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
        structure = centre = "";
        anchored = placed = false;
        LinearLayout content = shell.content;
        content.setGravity(wide ? Gravity.CENTER : Gravity.TOP);
        // Dalla dashboard scorsa in basso la scena parte comunque dall'alto.
        shell.scroll.scrollTo(0, 0);
        emblem = new ControlCoreView(ui.context(), motion);
        emblemHolder = new FrameLayout(ui.context());
        emblemHolder.addView(emblem, new FrameLayout.LayoutParams(-1, -1));
        gesture = new HoldGesture(emblemHolder, emblem);
        badge = new ImageView(ui.context());
        badge.setAlpha(0f);
        emblemHolder.addView(badge, new FrameLayout.LayoutParams(ui.dp(34), ui.dp(34), Gravity.CENTER));
        // Gli stati li dice il segno: le stesse cose, a voce, stanno nella sua descrizione.
        emblemHolder.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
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
        openForFlight(column);
        columnView = column;
        if (wide) {
            // In orizzontale emblema a sinistra e colonna a destra: in verticale i pulsanti finivano sotto il bordo.
            LinearLayout row = new LinearLayout(ui.context());
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            openForFlight(row);
            sceneView = row;
            content.addView(row, new LinearLayout.LayoutParams(-1, -2));
            row.addView(emblemHolder, new LinearLayout.LayoutParams(0, wideEmblem(), .9f));
            row.addView(column, new LinearLayout.LayoutParams(0, -2, 1.1f));
        } else {
            // Emblema ancorato a un terzo dello schermo: cambiano testi e pulsanti, il centro della scena resta fermo.
            LinearLayout scene = new LinearLayout(ui.context());
            scene.setOrientation(LinearLayout.VERTICAL);
            scene.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.TOP);
            openForFlight(scene);
            sceneView = scene;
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

        detail = ui.text("", 14, NexusUi.MUTED);
        detail.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.TOP);
        detail.setLineSpacing(ui.dp(3), 1f);
        detail.setPadding(ui.dp(SIDE_DP), 0, ui.dp(SIDE_DP), ui.dp(wide ? 8 : 20));
        column.addView(detail, new LinearLayout.LayoutParams(-1, -2));
        actions = actionColumn();
        column.addView(actions, new LinearLayout.LayoutParams(-1, -2));
        secondary = actionColumn();
        column.addView(secondary, new LinearLayout.LayoutParams(-1, -2));

    }

    /** L'emblema in volo esce dai bordi del suo contenitore: nessuno deve tagliarlo. */
    private static void openForFlight(LinearLayout parent) {
        parent.setClipChildren(false);
        parent.setClipToPadding(false);
    }

    private LinearLayout actionColumn() {
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.VERTICAL);
        return row;
    }

    /** Centro dell'emblema a questa quota della finestra, qualunque sia la schermata di provenienza. */
    private static final float ANCHOR = .33f;
    /** Da solo, senza nulla da leggere sotto, il nucleo sta quasi al centro. */
    private static final float ALONE = .45f;
    /** Spiegazione e pulsanti hanno gli stessi bordi. */
    private static final int SIDE_DP = 18;
    private static final int EMBLEM_DP = 232;

    /** In orizzontale l'emblema sta di fianco. */
    private int wideEmblem() {
        int room = ui.context().getResources().getConfiguration().screenHeightDp - 96;
        return ui.dp(Math.min(212, room));
    }

    @SuppressWarnings("deprecation")
    private int systemBottom() {
        android.view.WindowInsets insets = shell.root.getRootWindowInsets();
        return insets == null ? 0 : insets.getSystemWindowInsetBottom();
    }

    private void anchor(LinearLayout scene) {
        int[] fit = fit(scene, columnView.getHeight());
        if (fit == null) return;
        int size = fit[0], padding = fit[1], shift = scene.getPaddingTop() - padding;
        boolean resize = Math.abs(emblemHolder.getLayoutParams().height - size) > 2;
        if (Math.abs(shift) <= 2 && !resize) { anchored = true; return; }
        boolean glide = anchored && motion.enabled();
        if (!placed) {
            // Prima comparsa: la misura giusta arriva prima del disegno, così l'emblema non nasce in alto per poi scendere.
            placed = true;
            scene.getViewTreeObserver().addOnPreDrawListener(new android.view.ViewTreeObserver.OnPreDrawListener() {
                @Override public boolean onPreDraw() {
                    scene.getViewTreeObserver().removeOnPreDrawListener(this);
                    settle(scene, size, padding);
                    return false;
                }
            });
            return;
        }
        scene.post(() -> {
            settle(scene, size, padding);
            // Se lo spazio obbliga a spostarlo, l'emblema scivola: non salta.
            if (glide) {
                emblemHolder.setTranslationY(shift);
                emblemHolder.animate().translationY(0f).setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.emphasized()).start();
            }
        });
    }

    private void settle(LinearLayout scene, int size, int padding) {
        scene.setPadding(0, padding, 0, 0);
        if (emblemHolder.getLayoutParams().height == size) return;
        emblemHolder.getLayoutParams().height = size;
        emblemHolder.requestLayout();
    }

    /** Misura dell'emblema e spazio sopra di lui per una colonna alta {@code column}; null prima del primo disegno. */
    private int[] fit(LinearLayout scene, int column) {
        int window = shell.root.getHeight();
        if (window <= 0) return null;
        // Posizione nel layout, senza le traslazioni dell'animazione d'ingresso.
        int top = 0;
        for (View view = scene; view != null && view != shell.root; view = view.getParent() instanceof View ? (View) view.getParent() : null) {
            top += view.getTop() - view.getScrollY();
        }
        // Con poco spazio (testo grande, schermo piccolo) l'emblema sale e, se non basta, si rimpicciolisce: la scena sta
        // in una schermata sola, sopra la barra di sistema. Scorre soltanto se il contenuto non entra comunque.
        int bottom = Math.max(shell.scroll.getPaddingBottom() + shell.content.getPaddingBottom(), systemBottom() + ui.dp(12));
        int room = window - top - bottom - column;
        int size = Math.max(ui.dp(120), Math.min(ui.dp(EMBLEM_DP), room));
        int wanted = Math.max(ui.dp(24), Math.round(window * (column < ui.dp(48) ? ALONE : ANCHOR)) - size / 2 - top);
        return new int[] { size, Math.max(0, Math.min(wanted, room - size)) };
    }

    // #endregion

    // #region Aggiornamento sul posto

    private void apply(Spec spec) {
        structure = spec.structure();
        if (builtWide) makeRoom(!spec.bare());
        setOptional(title, spec.title);
        setOptional(detail, spec.detail);
        setActions(actions, spec.actions);
        setActions(secondary, spec.secondary);
        if (!spec.emblemDescription.contentEquals(emblemHolder.getContentDescription() == null ? "" : emblemHolder.getContentDescription())) emblemHolder.setContentDescription(spec.emblemDescription);
    }

    /** In orizzontale il nucleo da solo sta al centro e scivola di lato quando arriva la colonna. */
    private void makeRoom(boolean column) {
        int wanted = column ? View.VISIBLE : View.GONE;
        if (columnView.getVisibility() == wanted) return;
        float before = emblemHolder.getLeft() + emblemHolder.getWidth() / 2f;
        boolean glides = emblemHolder.isLaidOut() && motion.enabled();
        columnView.setVisibility(wanted);
        if (glides) emblemHolder.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            @Override public void onLayoutChange(View view, int left, int top, int right, int bottom, int oldLeft, int oldTop, int oldRight, int oldBottom) {
                view.removeOnLayoutChangeListener(this);
                view.setTranslationX(before - (left + right) / 2f);
                view.animate().translationX(0f).setDuration(motion.duration(NexusMotion.CONTENT_SWAP)).setInterpolator(motion.emphasized()).start();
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
                params.setMargins(ui.dp(SIDE_DP), 0, ui.dp(SIDE_DP), ui.dp(builtWide ? 6 : 10));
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
