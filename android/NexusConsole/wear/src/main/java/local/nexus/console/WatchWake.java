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
 * lo si chiede al sistema solo a PC irraggiungibile e si lascia appena c'è un'altra strada.
 */
final class WatchWake {
    private final Context context;
    private final Handler main;
    private final Runnable changed, arrived;
    private ConnectivityManager.NetworkCallback wifi, all;
    /** Reti già annunciate con i loro indirizzi: la stessa notizia non fa ripartire la ricerca. */
    private final java.util.Set<String> announced = new java.util.HashSet<>();
    /** Appena ci si mette in ascolto Android elenca le reti che ci sono già: non è una novità. */
    private static final long ROLL_CALL_MS = 700L;
    private long followedAt;
    private long sentAt;
    private boolean sending, unanswered, told;
    /** Da fuori casa: la strada privata, del telefono o propria, e quante ricerche sono cadute da quando è così. */
    private int road = PrivateRoad.ASKING, silences;
    private static final int SURE_SILENCES = 2;

    /** Il telefono accende e il polso mostra la stessa accensione, e viceversa; il PC pronto fa ripartire la ricerca. */
    private final WakeEcho echo;

    WatchWake(Context context, Handler main, Runnable changed, Runnable arrived) {
        this.context = context;
        this.main = main;
        this.changed = changed;
        this.arrived = arrived;
        echo = new WakeEcho(context, main, new WakeEcho.Heard() {
            @Override public void kindled(long since) {
                begin(since);
                WatchTouch.feel(WatchTouch.STEP);
                changed.run();
            }
            @Override public void awake() { arrived.run(); }
            @Override public void settled() { changed.run(); }
        });
        sentAt = WakeMemory.since(context);
    }

    private void begin(long since) {
        sentAt = since;
        unanswered = false;
        WakeMemory.begin(context, since);
        echo.tell();
    }

    /** Con la schermata d'attesa davanti si sente chi altro accende il PC. */
    void hear() {
        WakeJob.stop(context);
        if (sentAt == 0L) sentAt = WakeMemory.since(context);
        echo.open();
        HomeSign.feel(context, changed);
    }

    /** Con l'app davanti: il telefono torna vicino, o si accende il Wi-Fi, e la ricerca riparte in quel momento. */
    void follow() {
        if (all != null) return;
        followedAt = SystemClock.elapsedRealtime();
        ConnectivityManager.NetworkCallback next = new ConnectivityManager.NetworkCallback() {
            @Override public void onLinkPropertiesChanged(Network network, LinkProperties link) {
                if (announced.add(network + "|" + link.getLinkAddresses()) && SystemClock.elapsedRealtime() - followedAt > ROLL_CALL_MS) arrived.run();
            }
            @Override public void onLost(Network network) { announced.removeIf(news -> news.startsWith(network + "|")); }
        };
        try {
            context.getSystemService(ConnectivityManager.class).registerNetworkCallback(new NetworkRequest.Builder().build(), next, main);
            all = next;
        } catch (RuntimeException ignored) { /* restano i tentativi a tempo */ }
    }

    void pause() {
        echo.close();
        release();
        // Abbassato il polso, il telefono deve poterlo sapere lo stesso.
        if (waking()) WakeJob.keep(context);
        if (all != null) context.getSystemService(ConnectivityManager.class).unregisterNetworkCallback(all);
        all = null;
        announced.clear();
    }

    void look() {
        if (wifi != null || !WakeOnLan.known(context) && !HomeLink.known(context)) return;
        ConnectivityManager.NetworkCallback next = new ConnectivityManager.NetworkCallback() {
            @Override public void onLinkPropertiesChanged(Network network, LinkProperties link) { changed.run(); }
            @Override public void onLost(Network network) { changed.run(); }
        };
        try {
            context.getSystemService(ConnectivityManager.class).requestNetwork(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(), next, main);
            wifi = next;
        } catch (RuntimeException ignored) { /* il sistema non concede la rete: il comando resta nascosto */ }
    }

    /** Il Wi-Fi torna al sistema: tenerlo consumerebbe la batteria. */
    void release() {
        if (wifi == null) return;
        context.getSystemService(ConnectivityManager.class).unregisterNetworkCallback(wifi);
        wifi = null;
    }

    /** {@code byWifi}: il PC risponde proprio da questo Wi-Fi, e lasciarlo ora farebbe cadere il collegamento. */
    void answered(boolean byWifi) { echo.close(); WakeJob.stop(context); WakeMemory.clear(context); sentAt = 0L; told = unanswered = false; silences = 0; if (!byWifi) release(); }

    /** Rete del PC ({@link WakeOnLan#place}). */
    int place() { return WakeOnLan.known(context) ? WakeOnLan.place(context, changed) : WakeOnLan.NO_LAN; }

    boolean ready() { return !sending && (told || echo.settled()) && !HomeSign.up() && WakeOnLan.known(context) && WakeOnLan.place(context, changed) == WakeOnLan.SAME_LAN; }

    /**
     * Non si può ancora dire com'è il PC: la rete non è riconosciuta, la macchina non ha finito di tacere o forse il
     * telefono la sta già accendendo. Una volta detto, resta detto finché un fatto nuovo non lo smentisce.
     */
    boolean unsure() {
        int place = place(), now = PrivateRoad.state(context, changed);
        // Il silenzio già sentito vale anche se la strada si conosce solo adesso; se invece cambia, si riparte.
        if (now != road) { if (road != PrivateRoad.ASKING) silences = 0; road = now; told = false; }
        boolean home = place == WakeOnLan.SAME_LAN;
        if (place == WakeOnLan.CHECKING || home && HomeSign.up()) told = false;
        else if (home ? echo.settled() && HomeSign.silent() : road == PrivateRoad.CLOSED || road == PrivateRoad.OPEN && silences >= SURE_SILENCES) told = true;
        return !told && !unanswered;
    }

    /** Si ricomincia a cercare: ciò che si era detto non vale più. */
    void forget() { told = unanswered = false; silences = 0; HomeSign.forget(); }

    /** Manca solo la controprova: la ricerca riparte subito. */
    boolean doubtful() { return road == PrivateRoad.OPEN && !told && silences < SURE_SILENCES; }

    /** Una ricerca è caduta. */
    void silence() { silences++; }

    /** Lontano da casa, con la strada privata aperta: se il PC tace è spento. */
    boolean dark() { return road == PrivateRoad.OPEN && !atHome() && !blocked(); }

    boolean atHome() { return place() == WakeOnLan.SAME_LAN; }

    /** Né il telefono accanto né un Wi-Fi: l'orologio è solo. */
    boolean alone() { return LinkRoute.throughPhone(context) == null && place() == WakeOnLan.NO_LAN; }

    /** La VPN dell'orologio non lascia raggiungere la rete di casa. */
    boolean blocked() { return WakeOnLan.known(context) && WakeOnLan.place(context, changed) == WakeOnLan.VPN_BLOCKS; }

    boolean waking() {
        if (sentAt <= 0L) return false;
        if (SystemClock.elapsedRealtime() - sentAt < WakeMemory.WINDOW_MS) return true;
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
            if (ok) begin(SystemClock.elapsedRealtime());
            else { sentAt = 0L; unanswered = true; }
            changed.run();
        });
    }
}
