package local.nexus.console;

import local.nexus.console.ui.FoldView;
import local.nexus.console.ui.HoloCard;
import local.nexus.console.ui.NexusUi;
import local.nexus.console.ui.Notice;
import local.nexus.console.ui.ProgressBeam;
import local.nexus.console.ui.UpdateRadarView;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * Aggiornamenti di Control senza ADB né store: il server offre l'ultima APK taggata sullo stesso
 * ingresso autenticato (Tailscale o tunnel). Prima dell'installazione Control verifica l'impronta
 * SHA-256 annunciata; Android accetta il pacchetto solo se firmato con la stessa chiave dell'app.
 * Quando Control è l'installatore di sé stesso (Android 12+) fa tutto da solo: scarica e verifica mentre lo usi,
 * installa pochi secondi dopo che esci dalla dashboard, mai durante una conferma o uno sblocco.
 */
final class ControlUpdater {
    static final String ACTION_INSTALL_STATUS = "local.nexus.console.CONTROL_INSTALL_STATUS";
    private static final String PREFS = "nexus_control_update";
    private static final String PREF_SESSION = "session";
    private static final String PREF_AUTO = "auto";
    private static final String PREF_AUTO_REFUSED = "auto_refused";
    private static final long CHECK_INTERVAL_MS = 30 * 60_000L;
    private static final long QUIET_MS = 4_000L;

    private final Activity activity;
    private final NexusUi ui;
    private final ConsoleSession session;
    private final Handler main;
    private String availableVersion = "";
    private String availableSha256 = "";
    private long availableBytes;
    private int versionsBehind;
    private JSONArray history;
    private String desktopVersion = "";
    private final List<String> availableNotes = new ArrayList<>();
    private long lastCheckAt;
    private boolean checking;
    private boolean installing;
    private boolean installWhenReady;
    private boolean staging;
    /** Installazione partita da sola: se Android chiede una conferma non è un errore da mostrare. */
    private boolean silent;
    /** Che cosa sta succedendo, in parole; vuoto a riposo. {@link #failure}: perché l'ultimo tentativo si è fermato. */
    private String step = "", failure = "";
    private float progress;
    /** Perché l'ultima ricerca non ha avuto risposta; vuoto se è andata bene. */
    private String checkOutcome = "";
    /** Il server risponde in un lampo: la ricerca resta visibile abbastanza da capire che è avvenuta. */
    private static final long SEARCH_MS = 1_500L;
    private static final String UNREACHABLE = "Server non raggiungibile";
    private long searchFrom, searchVisibleUntil;
    /** Ricerca chiesta a mano: solo questa si racconta, quelle automatiche non disturbano. */
    private boolean byHand;
    private UpdateRadarView radar;
    private LinearLayout versionsRow, publishedRow;
    private TextView searchTitle;
    private final Runnable settleSearch = this::reflectSearch;
    private HoloCard updateCard;
    private String cardVersion = "";
    private TextView statusLine;
    private FoldView beamFold;
    private ProgressBeam beam;
    private Button installButton;
    private Button searchButton;
    private TextView searchLine;
    private boolean notesOpen;
    /** La scheda viva, a cui il ricevitore riporta un'installazione annullata o fallita. */
    private static WeakReference<ControlUpdater> live = new WeakReference<>(null);
    /** Pacchetto già scaricato e verificato, in attesa che Control esca dallo schermo. */
    private byte[] staged;
    private final Runnable installStaged = this::installStaged;
    private LinearLayout slot;
    /** Scheda delle versioni: in fondo alla Panoramica, separata dalla scheda d'aggiornamento che sta in alto. */
    private LinearLayout historySlot;

    ControlUpdater(Activity activity, NexusUi ui, ConsoleSession session, Handler main) {
        this.activity = activity;
        this.ui = ui;
        this.session = session;
        this.main = main;
        live = new WeakReference<>(this);
    }

    /** Collega lo spazio della Panoramica e controlla il server al massimo ogni mezz'ora. */
    void attach(LinearLayout target, LinearLayout historyTarget) {
        slot = target;
        historySlot = historyTarget;
        updateCard = null;
        buildVersions();
        render();
        check(false);
    }

    /**
     * «Aggiorna ora» dalla notifica: ricontrolla il server e, se la versione è confermata, installa subito
     * con le stesse verifiche della scheda (impronta SHA-256, firma di Android, permesso d'installazione).
     */
    void checkAndInstall() {
        installWhenReady = true;
        if (checking) return;
        check(true);
    }

    void check(boolean force) {
        if (checking || installing || (!force && System.currentTimeMillis() - lastCheckAt < CHECK_INTERVAL_MS)) return;
        checking = true;
        reflectSearch();
        String path = "/api/console/control-update?current=" + Uri.encode(BuildConfig.VERSION_NAME);
        session.request("GET", path, null, true, result -> {
            checking = false;
            lastCheckAt = System.currentTimeMillis();
            boolean available = result.optBoolean("available");
            String sha = result.optString("sha256").toLowerCase(Locale.ROOT);
            availableVersion = available && sha.matches("[a-f0-9]{64}") ? result.optString("latestVersion") : "";
            if (!sha.equals(availableSha256)) staged = null;
            availableSha256 = availableVersion.isEmpty() ? "" : sha;
            availableBytes = result.optLong("sizeBytes");
            versionsBehind = availableVersion.isEmpty() ? 0 : Math.max(0, result.optInt("versionsBehind"));
            history = result.optJSONArray("history");
            desktopVersion = result.optString("desktopVersion").replaceAll("[^0-9A-Za-z.+-]", "");
            availableNotes.clear();
            JSONArray notes = availableVersion.isEmpty() ? null : result.optJSONArray("notes");
            // Al massimo cinque righe brevi: testo già pubblico nel codice di Control, mai HTML.
            for (int index = 0; notes != null && index < notes.length() && availableNotes.size() < 5; index++) {
                String note = notes.optString(index, "").trim();
                if (!note.isEmpty()) availableNotes.add(note.length() > 160 ? note.substring(0, 160) : note);
            }
            checkOutcome = "";
            render();
            boolean installNow = installWhenReady;
            installWhenReady = false;
            if (installNow) {
                if (availableVersion.isEmpty()) toast("Control è già aggiornato.");
                else install();
            } else if (!availableVersion.isEmpty() && automatic()) stage();
        }, true, () -> { checking = false; checkOutcome = UNREACHABLE; reflectSearch(); if (installWhenReady) { installWhenReady = false; toast("Server non raggiungibile: riprova più tardi."); } });
    }

    // #region Schede

    private void render() {
        if (slot == null) return;
        if (availableVersion.isEmpty()) dropUpdate();
        else if (updateCard != null && cardVersion.equals(availableVersion)) reflect();
        else {
            // Prima apparizione mentre si guarda la pagina: la scheda si apre; a pagina appena costruita c'è già.
            boolean arriving = slot.isLaidOut() && slot.isShown();
            slot.removeAllViews();
            updateCard = buildUpdate(!arriving);
            slot.addView(updateCard, new LinearLayout.LayoutParams(-1, -2));
            reflect();
            if (arriving) updateCard.post(updateCard::open);
        }
        renderVersions();
    }

    private void dropUpdate() {
        HoloCard leaving = updateCard;
        updateCard = null;
        cardVersion = "";
        if (leaving != null) leaving.leave(() -> { if (leaving.getParent() == slot) slot.removeView(leaving); });
    }

    private HoloCard buildUpdate(boolean shown) {
        cardVersion = availableVersion;
        LinearLayout card = ui.card();
        card.setTag("control-update");
        card.addView(ui.eyebrow("Aggiornamento"));
        TextView title = ui.bold(ui.text("Control " + availableVersion + " è pronta", 16, NexusUi.TEXT));
        title.setPadding(0, ui.dp(4), 0, ui.dp(2));
        card.addView(title);
        statusLine = ui.text("", 13, NexusUi.MUTED);
        statusLine.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        card.addView(statusLine);
        beam = new ProgressBeam(ui);
        beamFold = new FoldView(ui, installing);
        LinearLayout.LayoutParams beamParams = new LinearLayout.LayoutParams(-1, ui.dp(4));
        beamParams.setMargins(0, ui.dp(12), 0, ui.dp(4));
        beamFold.body().addView(beam, beamParams);
        card.addView(beamFold);
        if (!availableNotes.isEmpty()) {
            LinearLayout notes = WhatsNewCard.list(ui, availableNotes, 13);
            notes.setTag("control-update-notes");
            notes.setContentDescription("Novità di Control " + availableVersion);
            notes.setPadding(0, ui.dp(4), 0, 0);
            card.addView(notes);
        }
        installButton = ui.action("Installa", "restart", Color.rgb(150, 220, 218), true, false);
        installButton.setOnClickListener(view -> install());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(12);
        card.addView(installButton, params);
        return new HoloCard(ui, card, shown);
    }

    /** Stato nuovo sulla stessa scheda: cambiano parole e avanzamento, nulla si ricostruisce sotto il dito. */
    private void reflect() {
        if (updateCard == null) return;
        String status = installing ? step : !failure.isEmpty() ? failure
            : staged != null ? automatic() ? "Già verificata: si installa da sola quando esci da Control" : "Già scaricata e verificata"
            : "Dal tuo server, " + Formats.formatBytes(availableBytes) + " · firma verificata da Android"
                + (versionsBehind > 1 ? " · include le novità di " + versionsBehind + " versioni" : "");
        if (!status.contentEquals(statusLine.getText())) statusLine.setText(status);
        statusLine.setTextColor(!installing && !failure.isEmpty() ? NexusUi.DANGER_TEXT : NexusUi.MUTED);
        beam.set(progress, installing);
        beamFold.setOpen(installing);
        String label = installing ? "Aggiornamento in corso" : failure.isEmpty() ? "Installa" : "Riprova";
        if (!label.contentEquals(installButton.getText())) installButton.setText(label);
        installButton.setEnabled(!installing);
        installButton.setContentDescription(installing ? label : label + ": Control " + availableVersion + " dal server");
    }

    private void advance(String words, float share) {
        step = words;
        progress = share;
        reflect();
    }

    private void stopped(String reason) {
        installing = false;
        silent = false;
        failure = reason;
        progress = 0f;
        reflect();
    }

    /** Android ha rinunciato: la scheda torna subito utilizzabile. Vero se c'era una scheda a mostrarlo. */
    static boolean installationStopped() {
        ControlUpdater updater = live.get();
        if (updater == null || !updater.installing) return false;
        updater.giveBack();
        return true;
    }

    private void giveBack() {
        // Dopo un rifiuto non si riprova da soli: il pacchetto resta pronto e decide chi usa Control.
        prefs(activity).edit().putString(PREF_AUTO_REFUSED, availableVersion).apply();
        stopped(silent ? "" : "Non installata: il pacchetto è già pronto.");
    }

    /**
     * Versioni, in fondo alla Panoramica: ricerca a mano con il suo esito, installata e server, novità da rileggere.
     * La scheda si costruisce una volta sola; ogni controllo cambia parole e radar sul posto.
     */
    private void buildVersions() {
        String installed = BuildConfig.VERSION_NAME.replaceAll("-.*$", "");
        LinearLayout card = ui.card();
        card.setTag("control-history");
        LinearLayout header = new LinearLayout(ui.context());
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(0, ui.dp(2), 0, ui.dp(8));
        radar = new UpdateRadarView(ui, ui.dp(56));
        LinearLayout.LayoutParams radarParams = new LinearLayout.LayoutParams(-2, -2);
        radarParams.setMargins(-ui.dp(6), 0, ui.dp(10), 0);
        header.addView(radar, radarParams);
        LinearLayout words = new LinearLayout(ui.context());
        words.setOrientation(LinearLayout.VERTICAL);
        searchTitle = ui.bold(ui.text("Control " + installed, 16, NexusUi.TEXT));
        searchTitle.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        words.addView(searchTitle);
        searchLine = ui.text(IDLE_WORDS, 12, NexusUi.MUTED);
        searchLine.setPadding(0, ui.dp(3), 0, 0);
        words.addView(searchLine);
        header.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        card.addView(header);
        versionsRow = ui.infoRow("Versioni", "Control " + installed);
        card.addView(versionsRow);
        publishedRow = ui.infoRow("Ultima pubblicazione", "");
        publishedRow.setVisibility(View.GONE);
        card.addView(publishedRow);
        FoldView notes = new FoldView(ui, notesOpen);
        notes.body().addView(WhatsNewCard.list(ui, Arrays.asList(WhatsNewCard.NOTES), 13));
        notes.body().setPadding(0, 0, 0, ui.dp(10));
        Button toggle = ui.fold("Novità della " + installed, notes);
        toggle.setOnClickListener(view -> { notesOpen = !notes.isOpen(); notes.setOpen(notesOpen, true); });
        card.addView(toggle, ui.foldRow());
        card.addView(notes);
        searchButton = ui.action("Cerca aggiornamenti", "search", Color.rgb(150, 220, 218), false, false);
        searchButton.setOnClickListener(view -> searchOrShow());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = ui.dp(10);
        card.addView(searchButton, params);
        historySlot.removeAllViews();
        historySlot.addView(card, ui.wrapBlock());
    }

    /** Senza una versione nuova cerca; se c'è già, porta alla sua scheda in cima. */
    private void searchOrShow() {
        if (updateCard != null && !availableVersion.isEmpty()) {
            updateCard.requestRectangleOnScreen(new android.graphics.Rect(0, -ui.dp(24), updateCard.getWidth(), updateCard.getHeight()));
            return;
        }
        searchFrom = SystemClock.uptimeMillis();
        searchVisibleUntil = searchFrom + SEARCH_MS;
        byHand = true;
        checkOutcome = "";
        check(true);
        reflectSearch();
    }

    private void renderVersions() {
        if (historySlot == null) return;
        String installed = BuildConfig.VERSION_NAME.replaceAll("-.*$", "");
        JSONObject latest = history == null ? null : history.optJSONObject(0);
        long at = latest == null ? 0L : latest.optLong("publishedAt");
        // L'impronta resta nella descrizione per l'accessibilità.
        String sha = latest == null ? "" : latest.optString("sha256").replaceAll("[^a-f0-9]", "");
        setValue(versionsRow, "Versioni", "Control " + installed + (desktopVersion.isEmpty() ? "" : " · server " + desktopVersion));
        versionsRow.setContentDescription("Control " + installed + " installata" + (desktopVersion.isEmpty() ? "" : ", server " + desktopVersion)
            + (sha.isEmpty() ? "" : ", impronta " + sha));
        if (at > 0) setValue(publishedRow, "Ultima pubblicazione", Formats.day(at) + " alle " + Formats.clock(at));
        publishedRow.setVisibility(at > 0 ? View.VISIBLE : View.GONE);
        reflectSearch();
    }

    private void setValue(LinearLayout row, String label, String value) { ui.motion().reword(row.findViewWithTag("value:" + label), value); }

    private static final String IDLE_WORDS = "Il controllo parte anche da solo, ogni mezz'ora";

    /** Il racconto della ricerca: due passi, poi l'esito che resta scritto con la sua ora. */
    private void reflectSearch() {
        if (searchButton == null) return;
        long now = SystemClock.uptimeMillis(), left = searchVisibleUntil - now;
        boolean searching = checking && byHand || left > 0, found = !availableVersion.isEmpty();
        main.removeCallbacks(settleSearch);
        long half = searchFrom + SEARCH_MS / 2 - now;
        if (left > 0) main.postDelayed(settleSearch, half > 0 ? half : left);
        searchButton.setEnabled(!searching && !installing);
        String label = searching ? "Controllo…" : found ? "Vedi la " + availableVersion : "Cerca aggiornamenti";
        ui.motion().reword(searchButton, label);
        boolean failed = checkOutcome.equals(UNREACHABLE);
        int state = searching ? UpdateRadarView.SEARCHING : failed ? UpdateRadarView.FAILED : found ? UpdateRadarView.FOUND : lastCheckAt > 0L ? UpdateRadarView.FRESH : UpdateRadarView.IDLE;
        if (byHand && !searching) {
            byHand = false;
            searchButton.performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? failed ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CONTEXT_CLICK);
        }
        radar.show(state);
        ui.motion().reword(searchTitle, searching ? "Cerco aggiornamenti" : failed ? UNREACHABLE : found ? "È pronta la " + availableVersion
            : lastCheckAt > 0L ? "Control è aggiornata" : "Control " + BuildConfig.VERSION_NAME.replaceAll("-.*$", ""));
        ui.motion().reword(searchLine, searching ? half > 0 || checking ? "Chiedo al tuo server" : "Confronto le versioni" : failed ? "Riprova quando il PC è acceso e collegato"
            : lastCheckAt == 0L ? IDLE_WORDS : (found ? "La trovi in cima alla pagina, vista alle " : "Ultimo controllo alle ") + Formats.clock(lastCheckAt));
    }

    // #endregion

    // #region Scaricamento e installazione

    /** Android accetta l'aggiornamento senza chiedere nulla solo se è stato Control a installare sé stesso. */
    private boolean automatic() {
        if (Build.VERSION.SDK_INT < 31 || !activity.getPackageManager().canRequestPackageInstalls()) return false;
        if (availableVersion.equals(prefs(activity).getString(PREF_AUTO_REFUSED, ""))) return false;
        try {
            return activity.getPackageName().equals(activity.getPackageManager().getInstallSourceInfo(activity.getPackageName()).getInstallingPackageName());
        } catch (Exception error) { return false; }
    }

    private interface Package { void ready(byte[] bytes); }

    /** Scarica e confronta l'impronta fuori dal filo dell'interfaccia: arriva a {@code done} solo un pacchetto giusto. */
    private void fetch(String version, String expected, ConsoleSession.Progress track, Package done, ConsoleSession.Failure failed) {
        // Il pacchetto viaggia in base64: quattro byte ogni tre.
        session.download("/api/console/control-update/package?version=" + Uri.encode(version), availableBytes * 4 / 3, track, result -> new Thread(() -> {
            byte[] good = null;
            try {
                byte[] bytes = Base64.decode(result.optString("data"), Base64.DEFAULT);
                if (version.equals(result.optString("versionName")) && expected.equals(sha256(bytes))) good = bytes;
            } catch (Exception ignored) { }
            final byte[] verified = good;
            main.post(() -> { if (verified == null) failed.because("il pacchetto non corrisponde all'impronta"); else done.ready(verified); });
        }, "nexus-control-verify").start(), failed);
    }

    /** Pronto prima che serva: scarica e verifica in silenzio, poi aspetta che Control esca dallo schermo. */
    private void stage() {
        if (staged != null || staging || installing) return;
        final String expected = availableSha256;
        staging = true;
        fetch(availableVersion, expected, percent -> { }, bytes -> {
            staging = false;
            if (!expected.equals(availableSha256) || installing) return;
            staged = bytes;
            reflect();
        }, reason -> staging = false);
    }

    /** Control non è più visibile: se è fermo sulla dashboard, l'aggiornamento pronto parte dopo un attimo. */
    void leftScreen(boolean idle) {
        if (staged != null && idle && !installing && automatic()) main.postDelayed(installStaged, QUIET_MS);
    }

    void backOnScreen() { main.removeCallbacks(installStaged); }

    private void installStaged() {
        byte[] bytes = staged;
        if (bytes == null || installing) return;
        silent = true;
        prefs(activity).edit().putString(PREF_AUTO, availableVersion).apply();
        handOver(bytes);
    }

    /** Il pacchetto verificato passa ad Android. Resta in memoria: se la conferma viene annullata non si riscarica. */
    private void handOver(byte[] bytes) {
        installing = true;
        failure = "";
        staged = bytes;
        advance(silent ? "Installo…" : "Verificata. Conferma ad Android se te lo chiede", 1f);
        new Thread(() -> {
            try { commit(bytes); } catch (Exception error) { main.post(() -> stopped("Installazione non riuscita. Puoi riprovare.")); }
        }, "nexus-control-update").start();
    }

    private void install() {
        if (installing || availableVersion.isEmpty()) return;
        if (!activity.getPackageManager().canRequestPackageInstalls()) {
            toast("Consenti a Control di installare i propri aggiornamenti, poi tocca di nuovo Installa.");
            try {
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.getPackageName())));
            } catch (Exception ignored) { }
            return;
        }
        prefs(activity).edit().remove(PREF_AUTO).remove(PREF_AUTO_REFUSED).apply();
        silent = false;
        failure = "";
        if (staged != null) { handOver(staged); return; }
        installing = true;
        advance("Scarico dal tuo server…", .02f);
        fetch(availableVersion, availableSha256, percent -> {
            if (!installing) return;
            if (percent < 100) advance("Scarico dal tuo server… " + percent + "%", .02f + percent * .0088f);
            else advance("Verifico l'impronta…", .94f);
        }, this::handOver, reason -> stopped("Aggiornamento fermo: " + reason + "."));
    }

    private void commit(byte[] bytes) throws Exception {
        PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(activity.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = installer.createSession(params);
        prefs(activity).edit().putInt(PREF_SESSION, id).apply();
        try (PackageInstaller.Session installSession = installer.openSession(id)) {
            try (OutputStream out = installSession.openWrite("control.apk", 0, bytes.length)) {
                out.write(bytes);
                installSession.fsync(out);
            }
            // Ricevitore interno non esportato: nessuna app esterna può fingere un esito d'installazione.
            Intent status = new Intent(activity, ControlUpdateReceiver.class).setAction(ACTION_INSTALL_STATUS);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            installSession.commit(PendingIntent.getBroadcast(activity, id, status, flags).getIntentSender());
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Sessione d'installazione avviata da Control: l'unica di cui il ricevitore accetta l'esito. */
    static int pendingSession(Context context) { return prefs(context).getInt(PREF_SESSION, -1); }

    /** Vero se l'installazione in corso è partita da sola; un rifiuto non si ripropone per quella versione. */
    static boolean refusedAutomatic(Context context) {
        String version = prefs(context).getString(PREF_AUTO, "");
        if (version.isEmpty()) return false;
        prefs(context).edit().remove(PREF_AUTO).putString(PREF_AUTO_REFUSED, version).apply();
        return true;
    }

    /** Vero se l'installazione appena riuscita era partita da sola: in quel caso Control non era sullo schermo. */
    static boolean finishedAlone(Context context) {
        boolean alone = !prefs(context).getString(PREF_AUTO, "").isEmpty();
        prefs(context).edit().remove(PREF_AUTO).apply();
        return alone;
    }

    static void clearPending(Context context) { prefs(context).edit().remove(PREF_SESSION).apply(); }

    static String sha256(byte[] bytes) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder value = new StringBuilder(digest.length * 2);
        for (byte item : digest) value.append(String.format(Locale.ROOT, "%02x", item));
        return value.toString();
    }

    private void toast(String message) { Notice.show(activity, message); }

    // #endregion
}
