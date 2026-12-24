package local.nexus.console;

import local.nexus.console.ui.HoloCard;
import local.nexus.console.ui.NexusUi;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.Arrays;

/**
 * Novità della versione: una scheda in cima alla Panoramica, solo alla prima apertura dopo un
 * aggiornamento. Si chiude con «Ho capito»; poi le note si rileggono dalla scheda Versioni, in fondo alla Panoramica.
 * Le note sono testo fisso nel codice: nessun dato dal server, nessuna rete.
 */
final class WhatsNewCard {
    static final String SEEN_KEY = "whatsnew.seen";

    /** Note della versione corrente (2-3 righe brevi, al massimo). */
    static final String[] NOTES = {
        "Le app si aprono senza ricaricare la pagina: l'icona vola tra quelle aperte.",
        "Le app più usate sono in Panoramica; tienine premuta una per metterla sulla Home.",
        "Nuovi riquadri rapidi «Motore AI» e «App del PC», e un radar per gli aggiornamenti."
    };

    private WhatsNewCard() {}

    /** Versione delle note: cambia solo quando cambiano le note, non a ogni build. */
    static String notesVersion() { return BuildConfig.VERSION_NAME.replaceFirst("-nexus-control$", ""); }

    static boolean pending(SharedPreferences preferences) {
        return NOTES.length > 0 && !notesVersion().equals(preferences.getString(SEEN_KEY, ""));
    }

    /** Punto e testo in colonne separate: le righe lunghe restano allineate al testo, non al punto. */
    static LinearLayout list(NexusUi ui, Iterable<String> notes, int size) {
        LinearLayout list = new LinearLayout(ui.context());
        list.setOrientation(LinearLayout.VERTICAL);
        for (String note : notes) {
            LinearLayout row = new LinearLayout(ui.context());
            row.setPadding(0, ui.dp(8), 0, 0);
            View dot = ui.dot(5, NexusUi.ACCENT);
            TextView line = ui.text(note, size, NexusUi.TEXT);
            line.setLineSpacing(ui.dp(2), 1f);
            // Al centro della prima riga con qualunque grandezza del testo.
            ((LinearLayout.LayoutParams) dot.getLayoutParams()).setMargins(0, Math.max(0, (line.getLineHeight() - ui.dp(2) - ui.dp(5)) / 2), ui.dp(12), 0);
            row.addView(dot);
            row.addView(line, new LinearLayout.LayoutParams(0, -2, 1));
            list.addView(row);
        }
        return list;
    }

    static View build(NexusUi ui, SharedPreferences preferences) {
        LinearLayout card = ui.card();
        card.setBackground(ui.withEdgeLight(ui.rounded(Color.rgb(9, 33, 35), 24, Color.argb(90, 101, 221, 218)), 24, true));
        card.setContentDescription("Novità di Control " + notesVersion());
        card.addView(ui.eyebrow("Novità " + notesVersion()));
        card.addView(list(ui, Arrays.asList(NOTES), 14));
        Button done = ui.button("Ho capito", false, false);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(14);
        card.addView(done, params);
        HoloCard holo = new HoloCard(ui, card, true);
        done.setOnClickListener(view -> {
            preferences.edit().putString(SEEN_KEY, notesVersion()).apply();
            holo.leave(() -> { if (holo.getParent() instanceof ViewGroup) ((ViewGroup) holo.getParent()).removeView(holo); });
        });
        return holo;
    }
}
