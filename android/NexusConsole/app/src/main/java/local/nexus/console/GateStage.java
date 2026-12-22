package local.nexus.console;

import local.nexus.console.ui.ControlCoreView;
import local.nexus.console.ui.Motion;
import local.nexus.console.ui.NexusGateView;
import local.nexus.console.ui.NexusUi;
import local.nexus.motion.NexusMotion;

import android.animation.LayoutTransition;
import android.graphics.Color;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

/**
 * Scena d'ingresso unica di Control: collegamento, varco offline e «Scollegato» sono stati della stessa
 * superficie, non schermate diverse. Lo schermo si sostituisce una sola volta (entrando nella scena); poi
 * l'emblema si trasforma, i testi sfumano sul posto e i pulsanti si ricompongono con un'animazione di
 * layout. Il pulsante che cambia solo etichetta (es. «Accendi il PC» → «Invio del segnale…») resta lo stesso.
 */
final class GateStage {
    /** Emblema del collegamento: il nucleo che respira, come nel core web. */
    static final int EMBLEM_CORE = -1;

    static final class Action {
        final String key, label, glyph, description;
        final int iconColor;
        final boolean primary, enabled;
        final Runnable onClick;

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
    }

    static final class Spec {
        int emblem = EMBLEM_CORE;
        long emblemAgoMs;
        String emblemDescription = "";
        /** Chip di stato; null lo nasconde. */
        String chip;
        int chipColor = Color.rgb(150, 178, 180), chipFill = Color.rgb(9, 22, 24), chipStroke = Color.argb(40, 132, 190, 192);
        String title = "";
        String detail = "";
        /** Vista aggiuntiva sotto il dettaglio (le tappe del collegamento); stessa chiave = stessa vista. */
        View accessory;
        String accessoryKey = "";
        final List<Action> actions = new ArrayList<>();
        /** Nota piccola sotto i pulsanti principali; null la nasconde. */
        String note;
        /** Pulsanti dopo la nota (es. «Riprova»), così la nota resta accanto al pulsante che spiega. */
        final List<Action> secondary = new ArrayList<>();
        /** Riga viva aggiornata da chi possiede la scena (conto alla rovescia). */
        boolean pulse;
        String footnote;
        /** Pressione prolungata sull'emblema (per TalkBack: azione con questo nome); null se non serve. */
        Runnable emblemAction;
        String emblemActionLabel;
    }

    private final ConsoleShell shell;
    private final NexusUi ui;
    private final Motion motion;
    private int generation = -1;
    private String owner = "";
    private boolean builtWide;
    private FrameLayout emblemHolder;
    private View emblemView;
    private LinearLayout columnView;
    private int emblemKind = Integer.MIN_VALUE;
    private TextView chip, title, detail, note, pulse, footnote;
    private String chipStyle = "";
    private FrameLayout accessoryHolder;
    private String accessoryKey = "";
    /** Una fila di pulsanti con le chiavi e l'aspetto di ciascuno, per riusarli sul posto. */
    private static final class ActionRow {
        LinearLayout view;
        final List<String> keys = new ArrayList<>();
        final List<String> shapes = new ArrayList<>();
    }
    private final ActionRow actions = new ActionRow(), secondary = new ActionRow();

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

    /**
     * Mostra lo stato richiesto. Se la scena non è a schermo entra con una sola transizione
     * (con particelle se {@code materialize}); se c'è già, cambia sul posto.
     */
    void present(String who, Spec spec, boolean materialize) {
        boolean wide = wide();
        boolean inPlace = onScreen() && wide == builtWide;
        owner = who;
        if (!inPlace) {
            if (materialize && !onScreen()) shell.materializeNext();
            shell.swapContent(() -> build(wide));
            generation = shell.contentGeneration();
        }
        apply(spec, inPlace && motion.enabled());
    }

    /** Solo il dettaglio (le tappe del collegamento), sfumato sul posto. */
    void updateDetail(String text) {
        if (onScreen()) morph(detail, text, motion.enabled());
    }

    void setFootnote(String text) {
        if (onScreen()) setOptional(footnote, text, motion.enabled());
    }

    // #region Costruzione

    private boolean wide() {
        android.content.res.Configuration config = ui.context().getResources().getConfiguration();
        return config.screenWidthDp > config.screenHeightDp && config.screenHeightDp < 560;
    }

    private void build(boolean wide) {
        builtWide = wide;
        emblemKind = Integer.MIN_VALUE;
        emblemView = null;
        accessoryKey = "";
        chipStyle = "";
        for (ActionRow row : new ActionRow[] { actions, secondary }) { row.keys.clear(); row.shapes.clear(); }
        LinearLayout content = shell.content;
        content.setGravity(wide ? Gravity.CENTER : Gravity.TOP);
        // Dalla dashboard scorsa in basso la scena parte comunque dall'alto.
        shell.scroll.scrollTo(0, 0);
        emblemHolder = new FrameLayout(ui.context());
        // In orizzontale lo spazio è poco: margini più stretti, così la scena entra senza scorrere.
        LinearLayout column = new LinearLayout(ui.context());
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER);
        columnView = column;
        if (wide) {
            // In orizzontale emblema a sinistra e colonna a destra: in verticale i pulsanti finivano sotto il bordo.
            android.content.res.Configuration config = ui.context().getResources().getConfiguration();
            LinearLayout row = new LinearLayout(ui.context());
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            content.addView(row, new LinearLayout.LayoutParams(-1, -2));
            row.addView(emblemHolder, new LinearLayout.LayoutParams(0, ui.dp(Math.min(212, config.screenHeightDp - 96)), .9f));
            row.addView(column, new LinearLayout.LayoutParams(0, -2, 1.1f));
        } else {
            // Emblema ancorato a un terzo dello schermo: cambiano testi e pulsanti, il centro della scena resta fermo
            // (centrata, l'intera scena saltava su e giù a ogni stato). Il contenuto sotto cresce verso il basso.
            LinearLayout scene = new LinearLayout(ui.context());
            scene.setOrientation(LinearLayout.VERTICAL);
            scene.setGravity(Gravity.CENTER_HORIZONTAL | Gravity.TOP);
            // I margini del contenuto cambiano con la schermata di provenienza (la dashboard ne ha di più):
            // a layout fatto l'ancora si misura sulla finestra, così l'emblema sta sempre nello stesso punto.
            scene.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> anchor(scene));
            content.addView(scene, new LinearLayout.LayoutParams(-1, -2));
            scene.addView(emblemHolder, new LinearLayout.LayoutParams(-1, ui.dp(216)));
            scene.addView(column, new LinearLayout.LayoutParams(-1, -2));
        }

        chip = ui.chip("", Color.rgb(150, 178, 180), Color.rgb(9, 22, 24), Color.TRANSPARENT);
        chip.setVisibility(View.GONE);
        LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(-2, -2);
        chipParams.gravity = Gravity.CENTER_HORIZONTAL;
        chipParams.bottomMargin = ui.dp(wide ? 6 : 14);
        column.addView(chip, chipParams);

        title = ui.bold(ui.text("", 23, NexusUi.TEXT));
        title.setGravity(Gravity.CENTER);
        title.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        title.setPadding(ui.dp(8), 0, ui.dp(8), ui.dp(wide ? 4 : 10));
        column.addView(title, new LinearLayout.LayoutParams(-1, -2));

        detail = ui.text("", 14, NexusUi.MUTED);
        detail.setGravity(Gravity.CENTER);
        detail.setLineSpacing(ui.dp(2), 1f);
        detail.setPadding(ui.dp(18), 0, ui.dp(18), ui.dp(wide ? 8 : 22));
        column.addView(detail, new LinearLayout.LayoutParams(-1, -2));

        accessoryHolder = new FrameLayout(ui.context());
        accessoryHolder.setVisibility(View.GONE);
        accessoryHolder.setPadding(0, 0, 0, ui.dp(8));
        column.addView(accessoryHolder, new LinearLayout.LayoutParams(-1, -2));

        actions.view = actionColumn();
        column.addView(actions.view, new LinearLayout.LayoutParams(-1, -2));

        note = ui.text("", 12, NexusUi.MUTED);
        note.setGravity(Gravity.CENTER);
        note.setPadding(ui.dp(24), 0, ui.dp(24), ui.dp(wide ? 6 : 14));
        note.setVisibility(View.GONE);
        column.addView(note, new LinearLayout.LayoutParams(-1, -2));

        secondary.view = actionColumn();
        column.addView(secondary.view, new LinearLayout.LayoutParams(-1, -2));

        pulse = ui.text("", 13, NexusUi.MUTED);
        pulse.setGravity(Gravity.CENTER);
        pulse.setPadding(ui.dp(24), ui.dp(wide ? 4 : 14), ui.dp(24), 0);
        // Cambia ogni secondo: TalkBack non deve rileggerla, il titolo resta la regione viva.
        pulse.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_NONE);
        pulse.setVisibility(View.GONE);
        column.addView(pulse, new LinearLayout.LayoutParams(-1, -2));

        footnote = ui.text("", 12, Color.rgb(134, 158, 160));
        footnote.setGravity(Gravity.CENTER);
        footnote.setPadding(ui.dp(24), ui.dp(wide ? 4 : 10), ui.dp(24), 0);
        footnote.setVisibility(View.GONE);
        column.addView(footnote, new LinearLayout.LayoutParams(-1, -2));

        if (motion.enabled()) {
            // Altezze che cambiano (testi più lunghi, pulsanti che arrivano o se ne vanno) scorrono invece di saltare.
            LayoutTransition flow = new LayoutTransition();
            flow.enableTransitionType(LayoutTransition.CHANGING);
            flow.setDuration(motion.duration(NexusMotion.SECTION_SWAP));
            flow.setInterpolator(LayoutTransition.CHANGING, motion.emphasized());
            flow.setInterpolator(LayoutTransition.CHANGE_APPEARING, motion.emphasized());
            flow.setInterpolator(LayoutTransition.CHANGE_DISAPPEARING, motion.emphasized());
            column.setLayoutTransition(flow);
        }
    }

    /** Centro dell'emblema a questa quota della finestra, qualunque sia la schermata di provenienza. */
    private static final float ANCHOR = .385f;

    private void anchor(LinearLayout scene) {
        int window = shell.root.getHeight();
        if (window <= 0) return;
        // Posizione nel layout, senza le traslazioni dell'animazione d'ingresso.
        int top = 0;
        for (View view = scene; view != null && view != shell.root; view = view.getParent() instanceof View ? (View) view.getParent() : null) {
            top += view.getTop() - view.getScrollY();
        }
        int wanted = Math.max(ui.dp(24), Math.round(window * ANCHOR) - ui.dp(108) - top);
        // Con poco spazio (testo grande, schermo piccolo) l'emblema sale quanto basta: la scena sta in una schermata
        // sola e non scorre. Resta scorrevole soltanto se il contenuto non entra comunque.
        int bottom = shell.scroll.getPaddingBottom() + shell.content.getPaddingBottom();
        int used = emblemHolder.getHeight() + columnView.getHeight();
        int padding = Math.max(0, Math.min(wanted, window - top - bottom - used));
        if (Math.abs(padding - scene.getPaddingTop()) <= 2) return;
        scene.post(() -> scene.setPadding(0, padding, 0, 0));
    }

    private LinearLayout actionColumn() {
        LinearLayout row = new LinearLayout(ui.context());
        row.setOrientation(LinearLayout.VERTICAL);
        if (motion.enabled()) {
            LayoutTransition buttons = new LayoutTransition();
            buttons.enableTransitionType(LayoutTransition.CHANGING);
            buttons.setDuration(motion.duration(NexusMotion.SECTION_SWAP));
            row.setLayoutTransition(buttons);
        }
        return row;
    }

    // #endregion

    // #region Aggiornamento sul posto

    private void apply(Spec spec, boolean animate) {
        setEmblem(spec, animate);
        setEmblemAction(spec);
        String style = spec.chipColor + ":" + spec.chipFill + ":" + spec.chipStroke;
        if (spec.chip == null) setOptional(chip, null, animate);
        else if (!style.equals(chipStyle) || !spec.chip.contentEquals(chip.getText()) || chip.getVisibility() != View.VISIBLE) {
            chipStyle = style;
            Runnable restyle = () -> {
                chip.setText(spec.chip);
                chip.setTextColor(spec.chipColor);
                chip.setBackground(ui.rounded(spec.chipFill, 99, spec.chipStroke));
            };
            if (animate && chip.getVisibility() == View.VISIBLE) swapOut(chip, restyle);
            else { restyle.run(); chip.setVisibility(View.VISIBLE); }
        }
        morph(title, spec.title, animate);
        setOptional(detail, spec.detail, animate);
        setAccessory(spec, animate);
        setActions(actions, spec.actions);
        setOptional(note, spec.note, animate);
        setActions(secondary, spec.secondary);
        pulse.setVisibility(spec.pulse ? View.VISIBLE : View.GONE);
        if (!spec.pulse) pulse.setText("");
        setOptional(footnote, spec.footnote, animate);
    }

    private void setEmblem(Spec spec, boolean animate) {
        if (spec.emblem == emblemKind && emblemView != null) {
            emblemView.setContentDescription(spec.emblemDescription);
            return;
        }
        emblemKind = spec.emblem;
        View next;
        if (spec.emblem == EMBLEM_CORE) {
            ControlCoreView core = new ControlCoreView(ui.context(), motion, false);
            // Collegamento in corso: stessa energia dello stato "thinking" del core web.
            core.setEnergy(ControlCoreView.ENERGY_THINKING);
            next = core;
        } else {
            NexusGateView gate = new NexusGateView(ui.context(), motion, spec.emblem);
            if (spec.emblemAgoMs > 0) gate.startedAgo(spec.emblemAgoMs);
            next = gate;
        }
        next.setContentDescription(spec.emblemDescription);
        View previous = emblemView;
        emblemView = next;
        emblemHolder.addView(next, new FrameLayout.LayoutParams(-1, -1));
        if (!animate || previous == null) {
            if (previous != null) emblemHolder.removeView(previous);
            return;
        }
        // L'emblema nuovo nasce dal centro mentre il vecchio si dissolve allargandosi: una trasformazione, non un taglio.
        next.setAlpha(0f);
        next.setScaleX(.9f);
        next.setScaleY(.9f);
        next.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(motion.duration(NexusMotion.MATERIALIZE))
            .setInterpolator(motion.emphasized()).start();
        previous.animate().alpha(0f).scaleX(1.08f).scaleY(1.08f).setDuration(motion.duration(NexusMotion.SECTION_SWAP))
            .setInterpolator(motion.standard())
            .withEndAction(() -> { if (previous.getParent() == emblemHolder) emblemHolder.removeView(previous); }).start();
    }

    private void setEmblemAction(Spec spec) {
        Runnable action = spec.emblemAction;
        emblemHolder.setOnLongClickListener(action == null ? null : view -> {
            view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
            action.run();
            return true;
        });
        emblemHolder.setLongClickable(action != null);
        emblemHolder.setContentDescription(action == null ? null : spec.emblemDescription);
        emblemHolder.setAccessibilityDelegate(action == null ? null : new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View host, AccessibilityNodeInfo info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.addAction(new AccessibilityNodeInfo.AccessibilityAction(AccessibilityNodeInfo.ACTION_LONG_CLICK, spec.emblemActionLabel));
            }
        });
    }

    private void setAccessory(Spec spec, boolean animate) {
        String key = spec.accessory == null ? "" : spec.accessoryKey;
        if (key.equals(accessoryKey)) return;
        boolean refreshing = !accessoryKey.isEmpty();
        accessoryKey = key;
        if (spec.accessory == null) {
            setGone(accessoryHolder, animate, accessoryHolder::removeAllViews);
            return;
        }
        accessoryHolder.removeAllViews();
        if (spec.accessory.getParent() instanceof ViewGroup) ((ViewGroup) spec.accessory.getParent()).removeView(spec.accessory);
        accessoryHolder.addView(spec.accessory, new FrameLayout.LayoutParams(-1, -2));
        accessoryHolder.animate().cancel();
        accessoryHolder.setAlpha(1f);
        accessoryHolder.setVisibility(View.VISIBLE);
        // Stesso tipo di contenuto aggiornato: nessuna nuova entrata.
        if (animate && !refreshing) rise(accessoryHolder);
    }

    /**
     * Pulsanti per chiave: la stessa chiave con lo stesso aspetto riusa il pulsante (cambiano solo
     * etichetta e stato); quelli nuovi entrano dal basso, quelli che non servono più si ritirano.
     */
    private void setActions(ActionRow row, List<Action> wanted) {
        List<String> keys = new ArrayList<>();
        for (Action action : wanted) keys.add(action.key);
        for (int index = row.keys.size() - 1; index >= 0; index--) {
            if (!keys.contains(row.keys.get(index))) removeAction(row, index);
        }
        for (int position = 0; position < wanted.size(); position++) {
            Action action = wanted.get(position);
            String shape = action.glyph + ":" + action.primary + ":" + action.iconColor;
            int existing = row.keys.indexOf(action.key);
            Button button;
            if (existing >= 0 && row.shapes.get(existing).equals(shape)) {
                button = (Button) row.view.getChildAt(existing);
                if (existing != position) {
                    removeAction(row, existing);
                    insertAction(row, button, action, shape, position);
                }
                if (!action.label.contentEquals(button.getText())) morph(button, action.label, motion.enabled());
            } else {
                if (existing >= 0) removeAction(row, existing);
                button = ui.action(action.label, action.glyph, action.iconColor, action.primary, false);
                button.setMinHeight(ui.dp(builtWide ? 48 : action.primary ? 56 : 50));
                insertAction(row, button, action, shape, position);
                if (motion.enabled()) rise(button, action.enabled ? 1f : DISABLED_ALPHA);
            }
            // Un pulsante in attesa («Invio del segnale…») si attenua: si vede che non serve toccarlo.
            float alpha = action.enabled ? 1f : DISABLED_ALPHA;
            if (button.isEnabled() != action.enabled) {
                if (motion.enabled()) button.animate().alpha(alpha).setDuration(motion.duration(NexusMotion.ENTER)).start();
                else button.setAlpha(alpha);
            } else if (!motion.enabled()) button.setAlpha(alpha);
            button.setEnabled(action.enabled);
            button.setContentDescription(action.description);
            button.setOnClickListener(v -> action.onClick.run());
        }
    }

    private void removeAction(ActionRow row, int index) {
        row.view.removeViewAt(index);
        row.keys.remove(index);
        row.shapes.remove(index);
    }

    private void insertAction(ActionRow row, Button button, Action action, String shape, int position) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(ui.dp(26), 0, ui.dp(26), ui.dp(builtWide ? 6 : 10));
        int at = Math.min(position, row.view.getChildCount());
        row.view.addView(button, at, params);
        row.keys.add(at, action.key);
        row.shapes.add(at, shape);
    }
    // #endregion

    // #region Movimento

    private void morph(TextView view, String text, boolean animate) {
        String value = text == null ? "" : text;
        if (value.contentEquals(view.getText())) return;
        if (!animate || view.getText().length() == 0) { view.setText(value); return; }
        swapOut(view, () -> view.setText(value));
    }

    /** Esce sfumando di poco verso l'alto, cambia, rientra dal basso. */
    private void swapOut(View view, Runnable change) {
        view.animate().cancel();
        view.animate().alpha(0f).translationY(-ui.dp(4)).setDuration(motion.duration(NexusMotion.EXIT))
            .setInterpolator(motion.standard())
            .withEndAction(() -> {
                change.run();
                view.setTranslationY(ui.dp(4));
                view.animate().alpha(1f).translationY(0f).setDuration(motion.duration(NexusMotion.ENTER))
                    .setInterpolator(motion.emphasized()).start();
            }).start();
    }

    private void setOptional(TextView view, String text, boolean animate) {
        if (text == null || text.isEmpty()) {
            if (view.getVisibility() == View.VISIBLE) setGone(view, animate, () -> view.setText(""));
            return;
        }
        if (view.getVisibility() != View.VISIBLE) {
            view.animate().cancel();
            view.setText(text);
            view.setVisibility(View.VISIBLE);
            if (animate) rise(view);
            else { view.setAlpha(1f); view.setTranslationY(0f); }
            return;
        }
        morph(view, text, animate);
    }

    private void setGone(View view, boolean animate, Runnable after) {
        view.animate().cancel();
        if (!animate) { view.setVisibility(View.GONE); view.setAlpha(1f); after.run(); return; }
        view.animate().alpha(0f).setDuration(motion.duration(NexusMotion.EXIT)).setInterpolator(motion.standard())
            .withEndAction(() -> { view.setVisibility(View.GONE); view.setAlpha(1f); after.run(); }).start();
    }

    private static final float DISABLED_ALPHA = .6f;

    private void rise(View view) { rise(view, 1f); }

    private void rise(View view, float alpha) {
        view.animate().cancel();
        view.setAlpha(0f);
        view.setTranslationY(ui.dp(8));
        view.animate().alpha(alpha).translationY(0f).setDuration(motion.duration(NexusMotion.WAVE_ENTER))
            .setStartDelay(motion.duration(NexusMotion.PRESS)).setInterpolator(motion.emphasized())
            .withEndAction(() -> view.animate().setStartDelay(0)).start();
    }

    // #endregion
}
