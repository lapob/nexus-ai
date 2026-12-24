package local.nexus.console;

import local.nexus.console.ui.AppPlateDrawable;
import local.nexus.console.ui.GlideSlot;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.TileGrid;

import android.content.res.Configuration;
import android.graphics.Color;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Le app che si aprono più spesso, in fila nella Panoramica: un tocco le apre o le porta davanti sul PC, il bordo acceso
 * dice quali sono già aperte. Tenendole premute diventano un'icona sulla Home del telefono.
 */
final class AppShelf {
    interface Host {
        List<String> favourites(int most);
        AppRow.Look look(String id, String label);
        void choose(String id);
        boolean pin(String id);
        void prepare(View view);
        /** Revisione della raccolta: quando cambia possono essere arrivate le icone vere. */
        String revision();
    }

    private final NexusUi ui;
    private final Host host;
    private final Map<String, Plate> plates = new HashMap<>();
    private LinearLayout block;
    private TileGrid row;
    private List<String> shown = new ArrayList<>();

    AppShelf(NexusUi ui, Host host) {
        this.ui = ui;
        this.host = host;
    }

    /** Blocco nuovo per una Panoramica appena costruita. */
    View view() {
        plates.clear();
        shown = new ArrayList<>();
        block = new LinearLayout(ui.context());
        block.setOrientation(LinearLayout.VERTICAL);
        block.setTag("app-shelf");
        TextView heading = ui.eyebrow("App del PC");
        heading.setPadding(0, ui.dp(10), 0, ui.dp(6));
        if (android.os.Build.VERSION.SDK_INT >= 28) heading.setAccessibilityHeading(true);
        block.addView(heading);
        row = new TileGrid(ui, 0, ui.dp(4), false);
        LinearLayout card = ui.card();
        card.setPadding(ui.dp(6), ui.dp(8), ui.dp(6), ui.dp(8));
        card.addView(row, new LinearLayout.LayoutParams(-1, -2));
        block.addView(card, new LinearLayout.LayoutParams(-1, -2));
        block.setVisibility(View.GONE);
        LinearLayout.LayoutParams params = ui.wrapBlock();
        block.setLayoutParams(params);
        return block;
    }

    private int places() {
        Configuration window = ui.context().getResources().getConfiguration();
        if (window.screenWidthDp >= 600) return 8;
        return window.screenWidthDp < 360 || window.fontScale >= 1.25f ? 4 : 5;
    }

    void update(Map<String, String> names) {
        if (block == null) return;
        int places = places();
        List<String> next = host.favourites(places);
        // Mentre si guarda nessuna icona cambia posto: l'ordine per abitudine si rifà alla visita dopo.
        boolean seen = row.isShown();
        if (seen) next = TileGrid.steady(shown, next);
        shown = next;
        List<View> views = new ArrayList<>();
        for (String id : next) {
            Plate plate = plates.computeIfAbsent(id, Plate::new);
            plate.dress(host.look(id, names.getOrDefault(id, id)));
            views.add(plate);
        }
        plates.keySet().retainAll(next);
        int visible = next.isEmpty() ? View.GONE : View.VISIBLE;
        if (block.getVisibility() != visible) {
            block.setVisibility(visible);
            if (block.getParent() instanceof GlideSlot) ((GlideSlot) block.getParent()).follow();
        }
        row.show(views, places, seen);
    }

    private final class Plate extends LinearLayout {
        private final ImageView icon = new ImageView(ui.context());
        private final TextView name = ui.text("", 12, Color.rgb(176, 202, 203));

        Plate(String id) {
            super(ui.context());
            setTag("app-shelf:" + id);
            setOrientation(VERTICAL);
            setGravity(Gravity.CENTER_HORIZONTAL);
            setPadding(ui.dp(2), ui.dp(8), ui.dp(2), ui.dp(8));
            setBackground(ui.pressable(new android.graphics.drawable.ColorDrawable(Color.TRANSPARENT), Color.rgb(13, 38, 40), 16, false));
            addView(icon, new LayoutParams(ui.dp(AppPlateDrawable.SIZE_DP), ui.dp(AppPlateDrawable.SIZE_DP)));
            name.setGravity(Gravity.CENTER);
            name.setMaxLines(1);
            name.setEllipsize(TextUtils.TruncateAt.END);
            name.setPadding(0, ui.dp(6), 0, 0);
            addView(name, new LayoutParams(-1, -2));
            icon.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            name.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            host.prepare(this);
            setFocusable(true);
            setOnClickListener(view -> { view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK); host.choose(id); });
            setOnLongClickListener(view -> host.pin(id));
        }

        void dress(AppRow.Look look) {
            AppRow.plate(icon, ui, look.glyph, look.icon, look.pending ? AppPlateDrawable.WAITING : look.open ? AppPlateDrawable.OPEN : AppPlateDrawable.CLOSED);
            if (!look.label.contentEquals(name.getText())) name.setText(look.label);
            name.setTextColor(look.open || look.pending ? NexusUi.TEXT : Color.rgb(150, 176, 177));
            setEnabled(!look.pending && !look.unavailable);
            TileGrid.rest(this, look.unavailable ? .5f : 1f);
            setContentDescription(look.label + ", " + (look.unavailable ? "PC non accessibile" : look.pending || look.open ? look.status.toLowerCase(Locale.ROOT) : "chiusa")
                + (!isEnabled() ? "" : look.open ? ", tocca per portarla davanti" : ", tocca per aprirla sul PC"));
        }
    }
}
