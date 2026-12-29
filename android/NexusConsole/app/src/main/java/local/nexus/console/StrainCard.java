package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.LevelRingView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Surge;
import local.nexus.console.ui.WeightLightDrawable;

import local.nexus.motion.NexusMotion;

import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.List;

/**
 * Quanto è sotto sforzo il PC, in un segno: l'anello si riempie, cambia tinta e batte solo quando il carico è alto. Accanto chi
 * pesa di più; un tocco fa uscire «Chiudi» e i due che lo seguono.
 */
final class StrainCard {
    private static final int ROWS = 3;
    private static final long REST_MS = 4_000L, CONFIRM_MS = 3_000L;
    private static final float BUSY = .7f;
    private final NexusUi ui;
    private final DesktopApps apps;
    private final LinearLayout box;
    private final LevelRingView sign;
    private final FoldView fold;
    private final WeightLightDrawable[] weights = new WeightLightDrawable[ROWS];
    private final View[] rows = new View[ROWS];
    private final TextView[] names = new TextView[ROWS], values = new TextView[ROWS];
    private final Button[] closes = new Button[ROWS];
    private final String[] ids = new String[ROWS];
    private String asking = "";
    /** Quante righe sono già uscite: finché è aperta non si riabbassa sotto il dito. */
    private int most;
    private float strain;
    private long namedAt;
    private JSONObject last;
    private final Runnable forget = () -> { asking = ""; draw(); };

    StrainCard(NexusUi ui, DesktopApps apps) {
        this.ui = ui;
        this.apps = apps;
        box = ui.card();
        box.setPadding(ui.dp(14), ui.dp(5), ui.dp(14), ui.dp(5));
        box.setBackground(ui.pressable(box.getBackground(), NexusUi.lighten(NexusUi.SURFACE, 6), 22, false));
        box.setTag("strain");
        box.setFocusable(true);
        LinearLayout head = new LinearLayout(ui.context());
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setMinimumHeight(ui.dp(52));
        sign = new LevelRingView(ui, "pulse");
        sign.keepCrest();
        head.addView(sign, new LinearLayout.LayoutParams(ui.dp(38), ui.dp(38)));
        fill(head, 0);
        FoldView.Chevron turn = new FoldView.Chevron(ui.dp(18), ui.dp(2) * .8f, NexusUi.ACCENT);
        ImageView arrow = new ImageView(ui.context());
        arrow.setImageDrawable(turn);
        arrow.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams side = new LinearLayout.LayoutParams(ui.dp(18), ui.dp(18));
        side.leftMargin = ui.dp(8);
        head.addView(arrow, side);
        box.addView(head, new LinearLayout.LayoutParams(-1, -2));
        fold = new FoldView(ui, false);
        fold.follow(turn);
        for (int index = 1; index < ROWS; index++) {
            LinearLayout row = new LinearLayout(ui.context());
            row.setGravity(Gravity.CENTER_VERTICAL);
            // Incolonnate sotto il primo nome e il primo valore.
            row.setPadding(ui.dp(38), 0, ui.dp(26), 0);
            fill(row, index);
            fold.body().addView(rows[index] = row, new LinearLayout.LayoutParams(-1, ui.dp(54)));
        }
        box.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        box.setOnClickListener(view -> { fold.setOpen(!fold.isOpen(), true); if (!fold.isOpen()) { most = 0; asking = ""; } draw(); });
    }

    private TextView line(int size, int color) {
        TextView text = ui.text("", size, color);
        text.setMaxLines(1);
        text.setEllipsize(TextUtils.TruncateAt.END);
        return text;
    }

    private void fill(LinearLayout row, int index) {
        row.setBackground(weights[index] = new WeightLightDrawable(ui.motion(), ui.dp(48), ui.dp(34)));
        row.addView(names[index] = line(index == 0 ? 15 : 14, NexusUi.TEXT), new LinearLayout.LayoutParams(0, -2, 1));
        if (index == 0) ui.bold(names[index]);
        names[index].setPadding(ui.dp(12), 0, ui.dp(10), 0);
        values[index] = line(13, NexusUi.MUTED);
        values[index].setFontFeatureSettings("tnum");
        row.addView(values[index], new LinearLayout.LayoutParams(-2, -2));
        Button close = closes[index] = ui.button("Chiudi", false, false);
        close.setTag("strain-close:" + index);
        close.setPadding(ui.dp(14), ui.dp(6), ui.dp(14), ui.dp(6));
        close.setOnClickListener(view -> close(index));
        row.addView(close, ui.spaced(-2, -2, 0, 10));
    }

    View view() { return box; }

    /** Potrebbe esserci lavoro non salvato: il primo tocco chiede, il secondo chiude. */
    private void close(int index) {
        String id = ids[index];
        box.removeCallbacks(forget);
        if (id == null || id.isEmpty()) return;
        if (!id.equals(asking)) { asking = id; box.postDelayed(forget, CONFIRM_MS); draw(); return; }
        asking = "";
        apps.shut(id);
        draw();
    }

    void update(JSONObject snapshot) {
        last = snapshot;
        float now = LoadTone.of(snapshot);
        strain = strain == 0f ? now : strain + (now - strain) * .4f;
        sign.setLevel(Math.round(strain * 100), LoadTone.color(strain));
        if (strain >= BUSY) Surge.throb(ui.motion(), sign);
        // Mentre si conferma l'elenco sta fermo: si chiude solo ciò che si è letto.
        if (!asking.isEmpty()) return;
        long at = SystemClock.uptimeMillis();
        if (namedAt != 0L && strain < BUSY && at - namedAt < REST_MS) return;
        namedAt = at;
        draw();
    }

    private List<HeavyPrograms.Program> shown = List.of();

    private void draw() {
        if (last == null) return;
        if (asking.isEmpty()) shown = HeavyPrograms.of(last, ROWS, fold.isOpen());
        box.setVisibility(shown.isEmpty() ? View.GONE : View.VISIBLE);
        if (shown.isEmpty()) return;
        if (fold.isOpen()) most = Math.max(most, shown.size());
        // Dove non c'è posto per tutto, accanto a «Chiudi» conta il nome.
        boolean tight = box.getWidth() > 0 && box.getWidth() < ui.dp(340) * ui.context().getResources().getConfiguration().fontScale;
        for (int index = 0; index < ROWS; index++) {
            HeavyPrograms.Program program = index < shown.size() ? shown.get(index) : null;
            if (index > 0) rows[index].setVisibility(program != null ? View.VISIBLE : index < most ? View.INVISIBLE : View.GONE);
            // Le luci si confrontano tra loro: con l'elenco chiuso basta l'anello.
            weights[index].setWeight(program != null && fold.isOpen() ? program.percent : 0, box.isShown());
            if (program == null) { ids[index] = ""; continue; }
            if (index == 0) ui.motion().say(names[index], program.name); else set(names[index], program.name);
            set(values[index], program.value);
            String id = ids[index] = apps.closable(program);
            boolean leaving = !id.isEmpty() && apps.leaving(id);
            values[index].setVisibility(tight && !id.isEmpty() && fold.isOpen() ? View.GONE : View.VISIBLE);
            offer(closes[index], !id.isEmpty() && (index > 0 || fold.isOpen()));
            closes[index].setEnabled(!leaving);
            closes[index].setSelected(id.equals(asking) && !id.isEmpty());
            String label = !id.isEmpty() && id.equals(asking) ? "Conferma" : "Chiudi";
            if (!label.contentEquals(closes[index].getText())) ui.motion().reword(closes[index], label);
            closes[index].setContentDescription(label + " " + program.name + " sul PC");
        }
        box.setContentDescription("Carico del PC " + LoadTone.words(strain) + ". Pesa di più " + shown.get(0).name + ", " + shown.get(0).value + (fold.isOpen() ? ". Tocca per chiudere l'elenco" : ". Tocca per vedere gli altri"));
    }

    /** «Chiudi» esce insieme alle righe, non di colpo. */
    private void offer(View close, boolean wanted) {
        if (wanted == (close.getVisibility() == View.VISIBLE)) return;
        close.setVisibility(wanted ? View.VISIBLE : View.GONE);
        close.setAlpha(1f);
        if (!wanted || !ui.motion().enabled() || !box.isShown()) return;
        close.setAlpha(0f);
        close.animate().alpha(1f).setDuration(ui.motion().duration(NexusMotion.CONTENT_SWAP)).setInterpolator(ui.motion().standard()).start();
    }

    private static void set(TextView view, String text) { if (!text.contentEquals(view.getText())) view.setText(text); }
}
