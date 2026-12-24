package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Sweep;
import local.nexus.console.ui.Notice;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * La giornata del server: gli eventi che Control ha ricevuto oggi (solo tipo e ora, mai contenuti),
 * da vedere nel centro notifiche e da ascoltare con la sintesi vocale del telefono.
 * Solo uscita audio: nessun microfono, come vuole il contratto di Control. I dati restano nelle
 * preferenze private dell'app e valgono per la giornata in corso.
 */
final class ServerDay {
    static final String KIND_OFFLINE = "server-offline";
    static final String KIND_ONLINE = "server-online";
    private static final String PREFS = "nexus_server_day";
    private static final int MAX_EVENTS = 40;
    private static final int VISIBLE = 6;
    /** Sotto il minuto è un riavvio o un aggiornamento: resta scritto, ma non è un problema da segnalare. */
    private static final long BRIEF_MS = 60_000L;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private static WeakReference<LinearLayout> slotRef = new WeakReference<>(null);
    private static WeakReference<NexusUi> uiRef = new WeakReference<>(null);
    private static boolean expanded;
    private static TextToSpeech voice;

    private ServerDay() { }

    private static final class Entry {
        final long at;
        final String kind;
        /** Durata dell'interruzione, quando il server è già tornato; 0 per gli altri eventi. */
        final long outage;
        Entry(long at, String kind) { this(at, kind, 0L); }
        Entry(long at, String kind, long outage) { this.at = at; this.kind = kind; this.outage = outage; }
        String label() { return outage > 0 ? "Interruzione di " + PcPower.span(outage) : ServerDay.label(kind); }
    }

    /** Caduta e ritorno del server sono un fatto solo: una riga con la durata, non due avvisi. */
    private static List<Entry> paired(List<Entry> entries) {
        List<Entry> result = new ArrayList<>();
        for (Entry entry : entries) {
            Entry last = result.isEmpty() ? null : result.get(result.size() - 1);
            if (KIND_ONLINE.equals(entry.kind) && last != null && KIND_OFFLINE.equals(last.kind))
                result.set(result.size() - 1, new Entry(last.at, KIND_ONLINE, Math.max(1000L, entry.at - last.at)));
            else result.add(entry);
        }
        return result;
    }

    private static boolean brief(Entry entry) { return entry.outage > 0 && entry.outage < BRIEF_MS; }

    // #region Diario locale

    /** Registra un evento noto; i tipi sconosciuti sono ignorati. Sicuro da qualsiasi thread. */
    static synchronized void record(Context context, String kind, long at) {
        if (label(kind).isEmpty()) return;
        long now = System.currentTimeMillis();
        long when = at > 0 && at <= now + 60_000L ? Math.min(at, now) : now;
        List<Entry> entries = today(context);
        entries.add(new Entry(when, kind));
        entries.sort((left, right) -> Long.compare(left.at, right.at));
        while (entries.size() > MAX_EVENTS) entries.remove(0);
        StringBuilder value = new StringBuilder();
        for (Entry entry : entries) value.append(entry.at).append('|').append(entry.kind).append('\n');
        SharedPreferences.Editor editor = prefs(context).edit().putString("events", value.toString());
        List<Entry> facts = paired(entries);
        if (KIND_ONLINE.equals(kind) && brief(facts.get(facts.size() - 1))) editor.putInt("unseen", Math.max(0, prefs(context).getInt("unseen", 0) - 1));
        // Il ritorno online chiude l'interruzione: sta nell'elenco, ma non è una cosa nuova da vedere.
        if (!KIND_ONLINE.equals(kind)) editor.putInt("unseen", Math.min(prefs(context).getInt("unseen", 0) + 1, MAX_EVENTS));
        editor.apply();
        MAIN.post(ServerDay::changed);
    }

    /** Eventi di oggi, dal più vecchio al più recente. */
    private static List<Entry> today(Context context) {
        List<Entry> entries = new ArrayList<>();
        for (String line : prefs(context).getString("events", "").split("\n")) {
            int bar = line.indexOf('|');
            if (bar <= 0) continue;
            try {
                long at = Long.parseLong(line.substring(0, bar));
                String kind = line.substring(bar + 1);
                if (DateUtils.isToday(at) && !label(kind).isEmpty()) entries.add(new Entry(at, kind));
            } catch (NumberFormatException ignored) { }
        }
        return entries;
    }

    /**
     * Azzera il diario di oggi e le notifiche di Control già lette nella tendina (e il pallino sull'icona). Resta
     * solo un consenso ancora in attesa: è una richiesta aperta, non uno storico.
     */
    static synchronized void clear(Context context) {
        prefs(context).edit().remove("events").remove("unseen").apply();
        expanded = false;
        ConsoleNotifications.clearHistory(context);
        OperationalAlerts.clearAll(context);
        MAIN.post(ServerDay::changed);
    }

    /** Eventi di oggi arrivati dopo l'ultima apertura del centro notifiche. */
    static int unseen(Context context) {
        int unseen = prefs(context).getInt("unseen", 0);
        return unseen == 0 ? 0 : Math.min(unseen, today(context).size());
    }

    static void markSeen(Context context) { if (prefs(context).getInt("unseen", 0) != 0) prefs(context).edit().remove("unseen").apply(); }

    /** Ultimo evento critico di sicurezza già guardato nel centro notifiche. */
    static long securitySeenAt(Context context) { return prefs(context).getLong("securitySeenAt", 0L); }

    static void sawSecurity(Context context, long at) { prefs(context).edit().putLong("securitySeenAt", at).apply(); }

    private static WeakReference<Runnable> listener = new WeakReference<>(null);

    /** Chi mostra il contatore; riferimento debole, il chiamante tiene vivo il proprio Runnable. */
    static void onChange(Runnable changed) { listener = new WeakReference<>(changed); }

    private static void changed() {
        rerender();
        Runnable target = listener.get();
        if (target != null) target.run();
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    // #endregion

    // #region Testi

    private static String label(String kind) {
        switch (kind == null ? "" : kind) {
            case ConsoleNotifications.KIND_RESPONSE: return "Risposta pronta";
            case ConsoleNotifications.KIND_CONSENT: return "Consenso richiesto";
            case ConsoleNotifications.KIND_DEVICE: return "Nuovo dispositivo collegato";
            case ConsoleNotifications.KIND_RUNTIME_SECURITY: return "Motore AI da aggiornare";
            case ConsoleNotifications.KIND_HIGH_LOAD: return "Server sotto carico";
            case ConsoleNotifications.KIND_CONTROL_UPDATE: return "Aggiornamento di Control pronto";
            case ConsoleNotifications.KIND_BACKUP_FAILED: return "Backup non riuscito";
            case ConsoleNotifications.KIND_BACKUP_RESTORED: return "Backup ripristinato";
            case ConsoleNotifications.KIND_RESTORE_TEST_OK: return "Prova di ripristino riuscita";
            case ConsoleNotifications.KIND_RESTORE_TEST_FAILED: return "Prova di ripristino non riuscita";
            case ConsoleNotifications.KIND_DISK_LOW: return "Disco del PC quasi pieno";
            case ConsoleNotifications.KIND_BLACK_BOX: return "Arresto improvviso";
            case ConsoleNotifications.KIND_MODEL_EXAM: return "Trovato un modello migliore";
            case ConsoleNotifications.KIND_RULE: return "Una regola è scattata";
            case ConsoleNotifications.KIND_ARRIVAL: return "Download pronto sul PC";
            case KIND_OFFLINE: return "Server non raggiungibile";
            case KIND_ONLINE: return "Server di nuovo online";
            default: return "";
        }
    }

    private static int color(String kind) {
        switch (kind) {
            case ConsoleNotifications.KIND_DEVICE:
            case ConsoleNotifications.KIND_RUNTIME_SECURITY:
            case ConsoleNotifications.KIND_CONSENT:
            case ConsoleNotifications.KIND_HIGH_LOAD:
            case ConsoleNotifications.KIND_BLACK_BOX:
            case ConsoleNotifications.KIND_RULE:
            case ConsoleNotifications.KIND_DISK_LOW: return Color.rgb(246, 205, 160);
            case KIND_OFFLINE:
            case ConsoleNotifications.KIND_BACKUP_FAILED:
            case ConsoleNotifications.KIND_RESTORE_TEST_FAILED: return NexusUi.DANGER_TEXT;
            default: return NexusUi.ACCENT;
        }
    }

    private static String glyph(String kind) {
        switch (kind) {
            case ConsoleNotifications.KIND_RESPONSE: return "chat";
            case ConsoleNotifications.KIND_BLACK_BOX:
            case ConsoleNotifications.KIND_CONSENT: return "warning";
            case ConsoleNotifications.KIND_DEVICE: return "phone";
            case ConsoleNotifications.KIND_RUNTIME_SECURITY: return "shield";
            case ConsoleNotifications.KIND_RULE:
            case ConsoleNotifications.KIND_HIGH_LOAD: return "load";
            case ConsoleNotifications.KIND_ARRIVAL:
            case ConsoleNotifications.KIND_CONTROL_UPDATE: return "update";
            case ConsoleNotifications.KIND_DISK_LOW: return "disk";
            case KIND_OFFLINE:
            case KIND_ONLINE: return "network";
            default: return "backup";
        }
    }

    private static String link(String kind) {
        switch (kind) {
            case ConsoleNotifications.KIND_RESPONSE: return ConsoleNotifications.LINK_RESPONSE;
            case ConsoleNotifications.KIND_CONSENT: return ConsoleNotifications.LINK_CONSENT;
            case ConsoleNotifications.KIND_DEVICE: return ConsoleNotifications.LINK_DEVICES;
            case ConsoleNotifications.KIND_RUNTIME_SECURITY:
            case ConsoleNotifications.KIND_DISK_LOW: return ConsoleNotifications.LINK_SYSTEM;
            case ConsoleNotifications.KIND_HIGH_LOAD: return ConsoleNotifications.LINK_LOAD;
            case ConsoleNotifications.KIND_CONTROL_UPDATE: return ConsoleNotifications.LINK_UPDATE;
            case ConsoleNotifications.KIND_ARRIVAL: return ConsoleNotifications.LINK_SECTION_PREFIX + "home";
            // La spiegazione è già in questa pagina, nella scheda Scatola nera.
            case ConsoleNotifications.KIND_BLACK_BOX: return "";
            case ConsoleNotifications.KIND_RULE:
            case ConsoleNotifications.KIND_MODEL_EXAM: return ConsoleNotifications.LINK_SECTION_PREFIX + "services";
            case ConsoleNotifications.KIND_BACKUP_FAILED:
            case ConsoleNotifications.KIND_BACKUP_RESTORED:
            case ConsoleNotifications.KIND_RESTORE_TEST_OK:
            case ConsoleNotifications.KIND_RESTORE_TEST_FAILED: return ConsoleNotifications.LINK_SECTION_PREFIX + "services";
            default: return "";
        }
    }

    /** Frase riassuntiva: «Oggi 4 eventi: 2 risposte pronte, 1 picco di carico e 1 interruzione.» */
    private static String summary(List<Entry> entries) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (Entry entry : entries) if (entry.outage > 0 || !KIND_ONLINE.equals(entry.kind)) counts.merge(entry.outage > 0 ? KIND_OFFLINE : entry.kind, 1, Integer::sum);
        int total = 0;
        List<String> parts = new ArrayList<>();
        for (Map.Entry<String, Integer> count : counts.entrySet()) {
            total += count.getValue();
            parts.add(count.getValue() + " " + noun(count.getKey(), count.getValue() > 1));
        }
        if (total == 0) return entries.isEmpty() ? "Nessun problema oggi: tutto tranquillo." : "Oggi il server è tornato online, nessun altro evento.";
        String list = parts.size() == 1 ? parts.get(0)
            : String.join(", ", parts.subList(0, parts.size() - 1)) + " e " + parts.get(parts.size() - 1);
        // Con un solo tipo di evento il totale ripeterebbe lo stesso numero.
        String back = KIND_ONLINE.equals(entries.get(entries.size() - 1).kind) ? "; il server è di nuovo online." : ".";
        return "Oggi " + (parts.size() == 1 ? "" : total + " eventi: ") + list + back;
    }

    private static String noun(String kind, boolean plural) {
        switch (kind) {
            case ConsoleNotifications.KIND_RESPONSE: return plural ? "risposte pronte" : "risposta pronta";
            case ConsoleNotifications.KIND_CONSENT: return plural ? "consensi richiesti" : "consenso richiesto";
            case ConsoleNotifications.KIND_DEVICE: return plural ? "nuovi dispositivi" : "nuovo dispositivo";
            case ConsoleNotifications.KIND_RUNTIME_SECURITY: return plural ? "avvisi di sicurezza" : "avviso di sicurezza";
            case ConsoleNotifications.KIND_HIGH_LOAD: return plural ? "picchi di carico" : "picco di carico";
            case ConsoleNotifications.KIND_CONTROL_UPDATE: return plural ? "aggiornamenti di Control" : "aggiornamento di Control";
            case ConsoleNotifications.KIND_BACKUP_FAILED: return plural ? "backup non riusciti" : "backup non riuscito";
            case ConsoleNotifications.KIND_BACKUP_RESTORED: return plural ? "ripristini" : "ripristino";
            case ConsoleNotifications.KIND_RESTORE_TEST_OK:
            case ConsoleNotifications.KIND_RESTORE_TEST_FAILED: return plural ? "prove di ripristino" : "prova di ripristino";
            case ConsoleNotifications.KIND_ARRIVAL: return plural ? "download pronti" : "download pronto";
            case ConsoleNotifications.KIND_RULE: return plural ? "regole scattate" : "regola scattata";
            case ConsoleNotifications.KIND_MODEL_EXAM: return plural ? "modelli migliori" : "modello migliore";
            case ConsoleNotifications.KIND_BLACK_BOX: return plural ? "arresti improvvisi" : "arresto improvviso";
            case ConsoleNotifications.KIND_DISK_LOW: return plural ? "avvisi di disco pieno" : "avviso di disco pieno";
            default: return plural ? "interruzioni" : "interruzione";
        }
    }

    // #endregion

    // #region Scheda del centro notifiche

    /** Collega lo spazio nel centro notifiche: la scheda si ridisegna da sola quando arriva un evento. */
    static void attach(LinearLayout slot, NexusUi ui) {
        slotRef = new WeakReference<>(slot);
        uiRef = new WeakReference<>(ui);
        render(slot, ui);
    }

    private static boolean justCleared;

    private static void rerender() {
        LinearLayout slot = slotRef.get();
        NexusUi ui = uiRef.get();
        if (slot != null && ui != null && slot.isAttachedToWindow()) render(slot, ui);
    }

    private static void render(LinearLayout slot, NexusUi ui) {
        Context context = ui.context();
        List<Entry> entries = today(context);
        slot.removeAllViews();
        LinearLayout card = ui.group(slot, "Oggi sul server");
        card.setTag("server-day");
        entries = paired(entries);
        int quick = entries.size();
        entries.removeIf(ServerDay::brief);
        quick -= entries.size();
        String sentence = summary(entries);
        TextView title = ui.bold(ui.text(sentence, 15, NexusUi.TEXT));
        title.setPadding(0, ui.dp(2), 0, entries.isEmpty() ? 0 : ui.dp(6));
        card.addView(title);
        if (justCleared) { justCleared = false; Sweep.settle(ui, title); title.announceForAccessibility("Notifiche azzerate."); }

        int shown = Math.min(VISIBLE, entries.size());
        for (int index = entries.size() - 1; index >= entries.size() - shown; index--) card.addView(row(ui, entries.get(index)));
        FoldView older = entries.size() > VISIBLE ? new FoldView(ui, expanded) : null;
        if (older != null) {
            for (int index = entries.size() - shown - 1; index >= 0; index--) older.body().addView(row(ui, entries.get(index)));
            card.addView(older, new LinearLayout.LayoutParams(-1, -2));
        }
        if (quick > 0) {
            TextView note = ui.text(quick == 1 ? "Una pausa sotto il minuto: riavvio o aggiornamento." : quick + " pause sotto il minuto: riavvii o aggiornamenti.", 13, NexusUi.MUTED);
            note.setPadding(0, ui.dp(8), 0, ui.dp(2));
            card.addView(note);
        }
        if (older != null) card.addView(ui.moreRow(older, entries.size(), open -> expanded = open), ui.foldRow());
        if (!entries.isEmpty()) {
            Entry last = entries.get(entries.size() - 1);
            String spoken = sentence + " L'ultimo: " + last.label().toLowerCase(Locale.ITALIAN)
                + " alle " + Formats.clock(last.at) + ".";
            boolean speaking = voice != null;
            Button listen = ui.action(speaking ? "Ferma" : "Ascolta", "volume", NexusUi.ACCENT, false, false);
            listen.setContentDescription(speaking ? "Ferma la lettura del riepilogo" : "Ascolta il riepilogo della giornata");
            listen.setOnClickListener(view -> toggleVoice(context, spoken));
            Button reset = ui.action("Azzera", "close-app", NexusUi.ACCENT, false, false);
            reset.setTag("server-day:clear");
            reset.setContentDescription("Azzera gli eventi di oggi e le notifiche di Control nella tendina");
            reset.setOnClickListener(view -> {
                stopVoice();
                reset.setEnabled(false);
                listen.setEnabled(false);
                // Le righe se ne vanno una dopo l'altra, dalla più recente; i pulsanti per ultimi, poi la scheda si richiude.
                List<View> leaving = new ArrayList<>();
                for (int index = 1; index < card.getChildCount(); index++) if (card.getChildAt(index).getHeight() > 0) leaving.add(card.getChildAt(index));
                Sweep.out(ui, leaving, () -> {
                    justCleared = true;
                    clear(context);
                });
            });
            LinearLayout actions = ui.buttons(listen, reset);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
            params.topMargin = ui.dp(12);
            card.addView(actions, params);
        }
    }

    private static View row(NexusUi ui, Entry entry) {
        Context context = ui.context();
        LinearLayout row = new LinearLayout(context);
        row.setGravity(Gravity.CENTER_VERTICAL);
        InboxSection.edgeToEdge(ui, row, 7);
        String time = Formats.clock(entry.at);
        TextView clock = ui.text(time, 12, NexusUi.MUTED);
        clock.setPadding(ui.dp(10), 0, 0, 0);
        TextView text = ui.text(entry.label(), 14, NexusUi.TEXT);
        row.addView(InboxSection.icon(ui, glyph(entry.kind), color(entry.kind)));
        row.addView(text, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(clock);
        String target = link(entry.kind);
        if (!target.isEmpty()) {
            // Come toccare la notifica: apre la sezione che spiega l'evento.
            row.setBackground(ui.pressable(ui.rounded(Color.TRANSPARENT, 14, Color.TRANSPARENT), Color.rgb(9, 30, 32), 14, false));
            row.setFocusable(true);
            row.setClickable(true);
            row.setContentDescription(entry.label() + " alle " + time + ". Tocca per aprire.");
            row.setOnClickListener(view -> context.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(target))
                .setClass(context, NativeMainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)));
        } else {
            row.setContentDescription(entry.label() + " alle " + time);
        }
        return row;
    }

    // #endregion

    // #region Lettura ad alta voce (solo uscita)

    private static void toggleVoice(Context context, String text) {
        if (voice != null) { stopVoice(); rerender(); return; }
        Context app = context.getApplicationContext();
        voice = new TextToSpeech(app, status -> {
            if (voice == null) return;
            if (status != TextToSpeech.SUCCESS) {
                stopVoice();
                rerender();
                Notice.show(app, "Sintesi vocale non disponibile su questo telefono.");
                return;
            }
            voice.setLanguage(Locale.ITALIAN);
            voice.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { }
                @Override public void onDone(String id) { MAIN.post(() -> { stopVoice(); rerender(); }); }
                @Override public void onError(String id) { MAIN.post(() -> { stopVoice(); rerender(); }); }
            });
            voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, "server-day");
        });
        rerender();
    }

    /** Ferma e rilascia la sintesi vocale: a fine lettura, su richiesta o alla chiusura dell'app. */
    static void stopVoice() {
        if (voice == null) return;
        TextToSpeech current = voice;
        voice = null;
        current.stop();
        current.shutdown();
    }

    // #endregion
}
