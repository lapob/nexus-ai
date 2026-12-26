package local.nexus.console;

import local.nexus.console.ui.BeforeAfterView;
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
        "Gli anelli hanno una tacca: dov'era il PC ieri a quest'ora, su telefono e orologio.",
        "Al polso il menu è un'orbita e ogni pagina segue la cornice, con numeri più grandi.",
        "La freccia per tornare in cima compare solo nelle pagine lunghe davvero."
    };

    /**
     * Versione ritratta in `novita_prima` e `novita_dopo`: la stessa schermata senza e con la novità. Se non è quella
     * installata le immagini racconterebbero altro, e la scheda torna alle righe scritte.
     */
    static final String PICTURED = "1.104.0";
    /** Punto delle immagini, da sinistra, dove comincia ciò che è cambiato. */
    private static final float CHANGE_AT = .5f;

    private WhatsNewCard() {}

    /** Le due immagini da scorrere col dito, oppure niente se non sono di questa versione. */
    static View pictures(NexusUi ui) {
        return PICTURED.equals(notesVersion()) ? new BeforeAfterView(ui, R.drawable.novita_prima, R.drawable.novita_dopo, CHANGE_AT, "Prima e dopo. " + String.join(" ", NOTES)) : null;
    }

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
        View pictures = pictures(ui);
        LinearLayout.LayoutParams story = new LinearLayout.LayoutParams(-1, -2);
        if (pictures != null) story.topMargin = ui.dp(12);
        card.addView(pictures == null ? list(ui, Arrays.asList(NOTES), 14) : pictures, story);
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
