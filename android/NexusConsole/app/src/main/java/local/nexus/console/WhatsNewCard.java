package local.nexus.console;

import local.nexus.console.ui.NexusUi;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Novità della versione: una scheda in cima alla Panoramica, solo alla prima apertura dopo un
 * aggiornamento. Si chiude con «Ho capito» e non torna finché non arriva una versione con note nuove.
 * Le note sono testo fisso nel codice: nessun dato dal server, nessuna rete.
 */
final class WhatsNewCard {
    static final String SEEN_KEY = "whatsnew.seen";

    /** Note della versione corrente (2-3 righe brevi, al massimo). */
    static final String[] NOTES = {
        "Vodka e gli altri programmi portatili che usi compaiono da soli tra le app.",
        "«Che cosa lavora adesso»: i programmi che pesano di più, in Sistema.",
        "PC offline: tocca l'emblema e la scena si riordina per mostrarti i dettagli.",
        "Avvisi riscritti: dicono quale programma e che cosa fare."
    };

    private WhatsNewCard() {}

    /** Versione delle note: cambia solo quando cambiano le note, non a ogni build. */
    static String notesVersion() { return BuildConfig.VERSION_NAME.replaceFirst("-nexus-control$", ""); }

    static boolean pending(SharedPreferences preferences) {
        return NOTES.length > 0 && !notesVersion().equals(preferences.getString(SEEN_KEY, ""));
    }

    static View build(NexusUi ui, SharedPreferences preferences) {
        LinearLayout card = ui.card();
        card.setBackground(ui.withEdgeLight(ui.rounded(Color.rgb(9, 33, 35), 24, Color.argb(90, 101, 221, 218)), 24, true));
        card.setContentDescription("Novità di Control " + notesVersion());
        card.addView(ui.eyebrow("Novità " + notesVersion()));
        for (String note : NOTES) {
            // Punto e testo in colonne separate: le righe lunghe restano allineate al testo, non al punto.
            LinearLayout row = new LinearLayout(ui.context());
            row.setPadding(0, ui.dp(10), 0, 0);
            android.view.View dot = ui.dot(6, NexusUi.ACCENT);
            ((LinearLayout.LayoutParams) dot.getLayoutParams()).setMargins(0, ui.dp(7), ui.dp(12), 0);
            TextView line = ui.text(note, 14, NexusUi.TEXT);
            line.setLineSpacing(ui.dp(2), 1f);
            row.addView(dot);
            row.addView(line, new LinearLayout.LayoutParams(0, -2, 1));
            card.addView(row);
        }
        Button done = ui.button("Ho capito", false, false);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(14);
        card.addView(done, params);
        done.setOnClickListener(v -> {
            preferences.edit().putString(SEEN_KEY, notesVersion()).apply();
            ViewGroup parent = (ViewGroup) card.getParent();
            if (parent == null) return;
            if (!ui.motion().enabled()) { parent.removeView(card); return; }
            card.animate().alpha(0f).translationY(-ui.dp(10)).setDuration(220)
                .withEndAction(() -> parent.removeView(card)).start();
        });
        return card;
    }
}
