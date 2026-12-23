package local.nexus.console;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Handler;
import android.os.SystemClock;

/**
 * Accensione del PC dal polso, con le stesse verifiche del telefono ({@link WakeOnLan}). Il segnale può partire dal Wi-Fi
 * del telefono, attraverso il Bluetooth, o da quello dell'orologio: quest'ultimo resta spento accanto al telefono, quindi
 * lo si chiede al sistema solo a PC irraggiungibile e si lascia subito dopo.
 */
final class WatchWake {
    static final long EXPECTED_MS = 90_000L;
    private static final long WINDOW_MS = 180_000L;

    private final Context context;
    private final Handler main;
    private final Runnable changed;
    private ConnectivityManager.NetworkCallback wifi;
    private long sentAt;
    private boolean sending, unanswered;

    WatchWake(Context context, Handler main, Runnable changed) {
        this.context = context;
        this.main = main;
        this.changed = changed;
    }

    void look() {
        if (wifi != null || !WakeOnLan.known(context)) return;
        ConnectivityManager.NetworkCallback next = new ConnectivityManager.NetworkCallback() {
            @Override public void onLinkPropertiesChanged(Network network, LinkProperties link) { changed.run(); }
            @Override public void onLost(Network network) { changed.run(); }
        };
        try {
            context.getSystemService(ConnectivityManager.class).requestNetwork(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), next, main);
            wifi = next;
        } catch (RuntimeException ignored) { /* il sistema non concede la rete: il comando resta nascosto */ }
    }

    /** Fuori dalla schermata il Wi-Fi torna al sistema: tenerlo consumerebbe la batteria. */
    void release() {
        if (wifi == null) return;
        context.getSystemService(ConnectivityManager.class).unregisterNetworkCallback(wifi);
        wifi = null;
    }

    void answered() { sentAt = 0L; unanswered = false; release(); }

    boolean ready() { return !sending && WakeOnLan.known(context) && WakeOnLan.place(context, changed) == WakeOnLan.SAME_LAN; }

    /** La VPN dell'orologio non lascia raggiungere la rete di casa. */
    boolean blocked() { return WakeOnLan.known(context) && WakeOnLan.place(context, changed) == WakeOnLan.VPN_BLOCKS; }

    boolean waking() {
        if (sentAt <= 0L) return false;
        if (SystemClock.elapsedRealtime() - sentAt < WINDOW_MS) return true;
        sentAt = 0L;
        unanswered = true;
        return false;
    }

    boolean unanswered() { return unanswered; }

    long sentAt() { return sentAt; }

    void send() {
        if (sending || waking()) return;
        sending = true;
        WakeOnLan.send(context, ok -> {
            sending = false;
            unanswered = !ok;
            sentAt = ok ? SystemClock.elapsedRealtime() : 0L;
            changed.run();
        });
    }
}
