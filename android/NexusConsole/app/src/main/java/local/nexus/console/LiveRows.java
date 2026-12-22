package local.nexus.console;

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
    interface Value { String of(JSONObject snapshot); }
    interface Refresh { void with(JSONObject snapshot); }

    // Dettagli aperti: restano tali quando la dashboard si ricostruisce (rotazione, nuovo collegamento).
    private static final Set<String> OPEN = new HashSet<>();

    private final NexusUi ui;
    private final List<Refresh> refreshes = new ArrayList<>();

    LiveRows(NexusUi ui) { this.ui = ui; }

    void clear() { refreshes.clear(); }

    void refresh(JSONObject snapshot) { for (Refresh refresh : refreshes) refresh.with(snapshot); }

    /** Aggiunge un aggiornamento libero (barre, colori) e lo esegue a ogni telemetria. */
    void onRefresh(Refresh refresh) { refreshes.add(refresh); }

    LinearLayout add(LinearLayout card, String label, Value value) {
        LinearLayout row = ui.infoRow(label, "");
        TextView text = row.findViewWithTag("value:" + label);
        refreshes.add(snapshot -> {
            String next = value.of(snapshot);
            boolean present = next != null && !next.isEmpty();
            int visibility = present ? View.VISIBLE : View.GONE;
            if (row.getVisibility() != visibility) row.setVisibility(visibility);
            if (present && !next.contentEquals(text.getText())) text.setText(next);
        });
        card.addView(row);
        return row;
    }

    /** Dati meno usati dietro «Dettagli»: la scheda resta corta, un tocco mostra tutto. */
    LinearLayout details(LinearLayout card, String key) {
        LinearLayout body = new LinearLayout(ui.context());
        body.setOrientation(LinearLayout.VERTICAL);
        body.setTag("details:" + key);
        Button toggle = ui.button("", false, false);
        toggle.setTag("details-toggle:" + key);
        // Comando secondario: solo testo sul vetro della scheda, area di tocco piena.
        toggle.setTextSize(13);
        toggle.setTextColor(NexusUi.ACCENT);
        toggle.setBackground(ui.pressable(new android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT), NexusUi.RIPPLE, 16, false));
        Runnable render = () -> {
            boolean open = OPEN.contains(key);
            body.setVisibility(open ? View.VISIBLE : View.GONE);
            toggle.setText(open ? "Nascondi dettagli" : "Dettagli");
            toggle.setContentDescription((open ? "Nascondi i dettagli: " : "Mostra i dettagli: ") + key);
        };
        toggle.setOnClickListener(view -> {
            boolean open = OPEN.add(key);
            if (!open) OPEN.remove(key);
            render.run();
            if (!open || !ui.motion().enabled()) return;
            body.setAlpha(0f);
            body.animate().alpha(1f).setDuration(ui.motion().duration(local.nexus.motion.NexusMotion.SECTION_SWAP)).start();
        });
        render.run();
        card.addView(body, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(4);
        params.bottomMargin = -ui.dp(6);
        card.addView(toggle, params);
        return body;
    }
}