package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;

import android.graphics.Color;
import android.os.Handler;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.BooleanSupplier;

/**
 * Percorsi in cima alla sezione App: «Registra», si aprono e si spostano le app come sempre, «Fine». Da lì un tocco
 * sulla riga ripete tutto; tenendola premuta compare il comando per toglierla.
 */
final class RoutinesPanel implements Routines.Host {
    private final NexusUi ui;
    private final AppLibrary library;
    private final Routines routines;
    private final BooleanSupplier onDashboard;
    private final Map<String, Row> rows = new LinkedHashMap<>();
    private LinearLayout block, list;
    private FoldView recorder;
    private Button record, save;
    private TextView heading, taught;

    RoutinesPanel(NexusUi ui, ConsoleSession session, Handler main, AppLibrary library, BooleanSupplier onDashboard) {
        this.ui = ui;
        this.library = library;
        this.onDashboard = onDashboard;
        routines = new Routines(session, main, this);
    }

    void addTo(LinearLayout parent) {
        rows.clear();
        block = new LinearLayout(ui.context());
        block.setOrientation(LinearLayout.VERTICAL);
        block.setTag("routines");
        heading = ui.eyebrow("Percorsi");
        heading.setPadding(0, ui.dp(20), 0, ui.dp(9));
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        block.addView(heading);
        LinearLayout card = ui.card();
        block.addView(card, new LinearLayout.LayoutParams(-1, -2));
        list = new LinearLayout(ui.context());
        list.setOrientation(LinearLayout.VERTICAL);
        card.addView(list, new LinearLayout.LayoutParams(-1, -2));
        recorder = new FoldView(ui, false);
        LinearLayout live = recorder.body();
        LinearLayout line = new LinearLayout(ui.context());
        line.setGravity(Gravity.CENTER_VERTICAL);
        line.setMinimumHeight(ui.dp(52));
        View dot = ui.dot(9, NexusUi.DANGER);
        LinearLayout.LayoutParams at = (LinearLayout.LayoutParams) dot.getLayoutParams();
        if (at == null) at = new LinearLayout.LayoutParams(ui.dp(9), ui.dp(9));
        at.setMargins(ui.dp(2), 0, ui.dp(12), 0);
        line.addView(dot, at);
        taught = ui.text("", 14, NexusUi.TEXT);
        taught.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        line.addView(taught, new LinearLayout.LayoutParams(0, -2, 1));
        live.addView(line, new LinearLayout.LayoutParams(-1, -2));
        Button cancel = ui.button("Annulla", false, false);
        cancel.setOnClickListener(view -> routines.cancel());
        save = ui.button("Fine", true, false);
        save.setTag("routine-save");
        save.setOnClickListener(view -> { routines.save(); Notice.show(ui.context(), "Tocca il percorso per ripeterlo, tienilo premuto per toglierlo."); });
        live.addView(ui.buttons(cancel, save), ui.wrapBlock());
        card.addView(recorder, new LinearLayout.LayoutParams(-1, -2));
        record = ui.action("Registra un percorso", "pulse", NexusUi.MUTED, false, false);
        record.setTag("routine-record");
        record.setOnClickListener(view -> routines.record());
        card.addView(record, ui.wrapBlock());
        block.setVisibility(View.GONE);
        ui.slot(parent).addView(block, new LinearLayout.LayoutParams(-1, -2));
        changed();
        routines.resume();
    }

    void resume() { if (block != null) routines.resume(); }

    /** Le icone vere sono arrivate: le righe si rivestono. */
    void refreshIcons() { for (Row row : rows.values()) row.dress(); }

    // #region Stato

    @Override public boolean watching() { return onDashboard.getAsBoolean() && block != null && (block.isShown() || !routines.available()); }

    @Override public void changed() {
        if (block == null) return;
        ui.reveal(block, routines.available());
        Set<String> alive = new HashSet<>();
        for (Routines.Routine routine : routines.list()) {
            alive.add(routine.id);
            Row row = rows.get(routine.id);
            if (row == null) {
                row = new Row();
                rows.put(routine.id, row);
                list.addView(row.shell, new LinearLayout.LayoutParams(-1, -2));
                row.routine = routine;
                row.shell.setOpen(true);
            }
            row.routine = routine;
            row.dress();
        }
        for (String id : new ArrayList<>(rows.keySet())) if (!alive.contains(id)) rows.remove(id).leave();
        Routines.Routine live = routines.recording();
        recorder.setOpen(live != null);
        ui.reveal(record, live == null);
        if (live == null) return;
        String words = live.steps == 0 ? "Fai quello che vuoi ripetere: apri, sposta o chiudi le app, regola l’audio." : live.name;
        if (!words.contentEquals(taught.getText())) ui.motion().reword(taught, words);
        save.setEnabled(live.steps > 0);
    }

    @Override public void finished(Routines.Routine routine, String trouble) {
        Notice.show(ui.context(), trouble.isEmpty() ? "Fatto: " + routine.name : "Non riuscito: " + trouble);
    }

    @Override public void refused(String message) { Notice.show(ui.context(), message); }

    // #endregion

    private final class Row {
        final FoldView shell = new FoldView(ui, false);
        private final FoldView more = new FoldView(ui, false);
        private final LinearLayout line = new LinearLayout(ui.context());
        private final ImageView icon = new ImageView(ui.context());
        private final TextView name = ui.bold(ui.text("", 15, NexusUi.TEXT)), status = ui.text("", 12, NexusUi.ACCENT);
        private Routines.Routine routine;
        private String look = "";

        Row() {
            line.setGravity(Gravity.CENTER_VERTICAL);
            line.setMinimumHeight(ui.dp(60));
            line.setPadding(ui.dp(8), ui.dp(6), ui.dp(8), ui.dp(6));
            line.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 16, Color.TRANSPARENT), Color.rgb(9, 30, 32), 16, false));
            icon.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
            LinearLayout.LayoutParams plate = new LinearLayout.LayoutParams(ui.dp(46), ui.dp(46));
            plate.rightMargin = ui.dp(12);
            line.addView(icon, plate);
            LinearLayout words = new LinearLayout(ui.context());
            words.setOrientation(LinearLayout.VERTICAL);
            name.setMaxLines(2);
            name.setEllipsize(TextUtils.TruncateAt.END);
            words.addView(name, new LinearLayout.LayoutParams(-1, -2));
            status.setPadding(0, ui.dp(2), 0, 0);
            words.addView(status, new LinearLayout.LayoutParams(-1, -2));
            words.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
            line.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
            line.setFocusable(true);
            line.setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); if (more.isOpen()) more.setOpen(false); else routines.run(routine.id); });
            line.setOnLongClickListener(view -> { more.setOpen(!more.isOpen()); return true; });
            LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(-1, -2);
            wide.setMargins(-ui.dp(8), 0, -ui.dp(8), 0);
            shell.body().addView(line, wide);
            Button remove = ui.button("Togli il percorso", false, true);
            remove.setOnClickListener(view -> routines.remove(routine.id));
            more.body().addView(remove, ui.wrapBlock());
            shell.body().addView(more, new LinearLayout.LayoutParams(-1, -2));
        }

        void dress() {
            boolean moving = routines.running(routine.id);
            List<Boolean> ready = new ArrayList<>();
            for (String app : routine.apps) ready.add(library.icon(app) != null);
            String next = library.revision() + routine.apps + ready + moving;
            if (!next.equals(look)) { look = next; icon.setImageDrawable(Routines.plate(ui, routine, library, RoutinesPanel.this::refreshIcons, moving)); }
            if (!routine.name.contentEquals(name.getText())) name.setText(routine.name);
            status.setVisibility(moving ? View.VISIBLE : View.GONE);
            if (moving) ui.motion().reword(status, routines.progress());
            line.setEnabled(!routines.busy());
            line.setTag("routine:" + routine.id);
            line.setContentDescription("Percorso " + routine.name + (moving ? ", in corso" : ". Tocca per ripeterlo, tieni premuto per toglierlo"));
        }

        void leave() {
            LinearLayout from = list;
            shell.whenClosed(() -> from.removeView(shell));
            shell.setOpen(false);
        }
    }
}
