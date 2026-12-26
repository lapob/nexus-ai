package local.nexus.console;

import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Handler;
import android.os.Looper;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.wear.watchface.complications.data.ComplicationData;
import androidx.wear.watchface.complications.data.ComplicationType;
import androidx.wear.watchface.complications.data.LongTextComplicationData;
import androidx.wear.watchface.complications.data.MonochromaticImage;
import androidx.wear.watchface.complications.data.PlainComplicationText;
import androidx.wear.watchface.complications.data.ShortTextComplicationData;
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceService;
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester;
import androidx.wear.watchface.complications.datasource.ComplicationRequest;

import org.json.JSONObject;

/**
 * PC e AI sul quadrante. L'orologio la rilegge ogni mezz'ora e subito quando l'app vede un cambiamento. Sola
 * lettura: non associa l'orologio, non rinnova l'accesso e non invia comandi. Un tocco apre Control.
 */
public final class FaceStatusService extends ComplicationDataSourceService {
    private static final int OFF = 0, AWAY = 1, AI_OFF = 2, AI_ON = 3;
    private static int shown = -1;
    /** Ciò che l'app sa da meno di un minuto vale anche qui: niente seconda lettura, né due risposte che si rincorrono. */
    private static final long KNOWN_MS = 60_000L;
    private static long toldAt;

    @Override public void onComplicationRequest(@NonNull ComplicationRequest request, @NonNull ComplicationRequestListener listener) {
        if (toldAt > 0L && android.os.SystemClock.elapsedRealtime() - toldAt < KNOWN_MS) { reply(listener, request.getComplicationType(), shown); return; }
        Reader reader = new Reader();
        ConsoleSession session = new ConsoleSession(this, getSharedPreferences(WatchActivity.PREFERENCES, MODE_PRIVATE), reader);
        if (!session.signedIn()) { session.shutdown(); reply(listener, request.getComplicationType(), AWAY); return; }
        session.race("/api/system/service", (status, value) -> {
            session.shutdown();
            if (value != null) settle(listener, request, value.optBoolean("aiPaused") || !value.optBoolean("aiReady") ? AI_OFF : AI_ON);
            else silent(listener, request);
        });
    }

    /** Nessuna risposta: spento se lo ha spento Control, o se il router di casa risponde e il PC no. */
    private void silent(ComplicationRequestListener listener, ComplicationRequest request) {
        if (PcPower.recent(this) && PcPower.shutdown(this)) { settle(listener, request, OFF); return; }
        boolean judged = WakeOnLan.known(this) && HomeLink.known(this);
        boolean[] told = new boolean[1];
        int place = judged ? WakeOnLan.place(this, () -> {
            if (told[0]) return;
            told[0] = true;
            settle(listener, request, WakeOnLan.place(this, () -> { }) == WakeOnLan.SAME_LAN ? OFF : AWAY);
        }) : WakeOnLan.NO_LAN;
        if (place == WakeOnLan.CHECKING) return;
        told[0] = true;
        settle(listener, request, place == WakeOnLan.SAME_LAN ? OFF : AWAY);
    }

    private void settle(ComplicationRequestListener listener, ComplicationRequest request, int state) {
        shown = state;
        reply(listener, request.getComplicationType(), state);
    }

    @Nullable @Override public ComplicationData getPreviewData(@NonNull ComplicationType type) { return data(type, AI_ON, null); }

    private void reply(ComplicationRequestListener listener, ComplicationType type, int state) {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, WatchActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try { listener.onComplicationData(data(type, state, open)); } catch (android.os.RemoteException ignored) { /* quadrante già cambiato */ }
    }

    private ComplicationData data(ComplicationType type, int state, PendingIntent open) {
        // Acceso o spento lo dice la luce del segno; la frase intera resta ai lettori di schermo.
        String about = state < AI_OFF ? "PC" : "AI";
        String sentence = state == OFF ? "PC spento" : state == AWAY ? "PC non raggiungibile" : state == AI_ON ? "PC acceso, AI accesa" : "PC acceso, AI spenta";
        MonochromaticImage icon = new MonochromaticImage.Builder(Icon.createWithResource(this, state == AI_ON ? R.drawable.ic_control_monochrome : R.drawable.ic_face_off)).build();
        if (type == ComplicationType.SHORT_TEXT) return new ShortTextComplicationData.Builder(text(about), text(sentence)).setMonochromaticImage(icon).setTapAction(open).build();
        if (type == ComplicationType.LONG_TEXT) return new LongTextComplicationData.Builder(text(sentence), text(sentence)).setMonochromaticImage(icon).setTapAction(open).build();
        return null;
    }

    private static PlainComplicationText text(String value) { return new PlainComplicationText.Builder(value).build(); }

    /** L'app ha appena visto lo stato vero: se il quadrante ne mostra un altro, si rilegge subito. */
    static void seen(Context context, JSONObject snapshot) {
        JSONObject service = snapshot == null ? null : snapshot.optJSONObject("nexusService");
        show(context, service != null && service.optBoolean("aiReady") && !service.optBoolean("aiPaused") ? AI_ON : AI_OFF);
    }

    static void gone(Context context, boolean off) { show(context, off ? OFF : AWAY); }

    private static void show(Context context, int state) {
        toldAt = android.os.SystemClock.elapsedRealtime();
        if (state == shown) return;
        shown = state;
        ComplicationDataSourceUpdateRequester.create(context, new ComponentName(context, FaceStatusService.class)).requestUpdateAll();
    }

    /** Ospite senza schermata: nessuna associazione e nessun avviso, solo la risposta. */
    private static final class Reader implements ConsoleSession.Host {
        private final Handler main = new Handler(Looper.getMainLooper());
        @Override public boolean isForeground() { return false; }
        @Override public boolean isClosed() { return false; }
        @Override public void runOnUi(Runnable action) { main.post(action); }
        @Override public void onConnectionLost() { }
        @Override public void onSignedIn() { }
        @Override public void onUserDisconnected() { }
    }
}
