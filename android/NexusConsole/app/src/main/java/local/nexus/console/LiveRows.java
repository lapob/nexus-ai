package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;

import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Righe che si aggiornano da sole: ogni riga dichiara una volta sola come si legge dalla telemetria, e lo stesso
 * testo vale per la prima costruzione e per ogni secondo dopo. Un dato assente nasconde la riga: mai «0» finti.
 */
final class LiveRows {
    /** Letture mancate di fila prima di togliere la riga. */
    private static final int ABSENT_AFTER = 5;

    interface Value { String of(JSONObject snapshot); }
    interface Refresh { void with(JSONObject snapshot); }

    // Dettagli aperti: restano tali quando la dashboard si ricostruisce (rotazione, nuovo collegamento).
    private static final Set<String> OPEN = new HashSet<>();

    private final NexusUi ui;
    private final List<Refresh> refreshes = new ArrayList<>();

    LiveRows(NexusUi ui) { this.ui = ui; }

    void clear() { refreshes.clear(); open = null; }
    private java.util.function.BooleanSupplier open;
    private JSONObject last;
    /** Da qui in poi le righe appartengono a una scheda che si apre: chiusa, non si riscrivono. Null: sempre vive. */
    void within(java.util.function.BooleanSupplier value) { open = value; }
    /** La scheda si è appena aperta: i valori di adesso, senza aspettare la prossima lettura. */
    void again() { if (last != null) refresh(last); }
    private void keep(Refresh refresh) {
        java.util.function.BooleanSupplier shown = open;
        boolean[] written = { shown == null };
        refreshes.add(snapshot -> { if (written[0] && shown != null && !shown.getAsBoolean()) return; written[0] = true; refresh.with(snapshot); });
    }
    void refresh(JSONObject snapshot) { last = snapshot; for (Refresh refresh : refreshes) refresh.with(snapshot); }

    /** Aggiunge un aggiornamento libero (barre, colori) e lo esegue a ogni telemetria. */
    void onRefresh(Refresh refresh) { keep(refresh); }

    LinearLayout add(LinearLayout card, String label, Value value) {
        LinearLayout row = ui.infoRow(label, "");
        TextView text = row.findViewWithTag("value:" + label);
        int[] missing = { ABSENT_AFTER };
        keep(snapshot -> {
            String next = value.of(snapshot);
            boolean present = next != null && !next.isEmpty();
            // Un sensore che salta una lettura non fa sparire e tornare la riga: la pagina andrebbe su e giù.
            missing[0] = present ? 0 : missing[0] + 1;
            if (!present && missing[0] < ABSENT_AFTER) return;
            int visibility = present ? View.VISIBLE : View.GONE;
            if (row.getVisibility() != visibility) row.setVisibility(visibility);
            if (present && !next.contentEquals(text.getText())) text.setText(next);
        });
        card.addView(row);
        return row;
    }

    /** Dati meno usati dietro «Dettagli»: il comando resta fermo sotto il dito, le righe si aprono sotto di lui. */
    LinearLayout details(LinearLayout card, String key) {
        FoldView fold = new FoldView(ui, OPEN.contains(key));
        fold.setTag("details:" + key);
        Button toggle = ui.fold("Dettagli", fold);
        toggle.setTag("details-toggle:" + key);
        Runnable describe = () -> {
            toggle.setContentDescription((fold.isOpen() ? "Nascondi i dettagli: " : "Mostra i dettagli: ") + key);
            if (android.os.Build.VERSION.SDK_INT >= 30) toggle.setStateDescription(fold.isOpen() ? "aperti" : "chiusi");
        };
        toggle.setOnClickListener(view -> {
            boolean open = !fold.isOpen();
            if (open) OPEN.add(key); else OPEN.remove(key);
            fold.setOpen(open, true);
            describe.run();
        });
        describe.run();
        card.addView(toggle, ui.foldRow());
        card.addView(fold, new LinearLayout.LayoutParams(-1, -2));
        return fold.body();
    }
}
