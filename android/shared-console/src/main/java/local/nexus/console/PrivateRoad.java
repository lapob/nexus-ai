package local.nexus.console;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

/**
 * La strada privata verso il PC, da fuori casa. Quando è aperta e il PC tace, è il PC a essere spento; quando è chiusa
 * non si può sapere. Una VPN qualunque non basta: conta solo quella che porta a lui. L'orologio lo chiede al telefono.
 */
final class PrivateRoad {
    static final int ASKING = 0, CLOSED = 1, OPEN = 2;

    private static final long FRESH_MS = 6_000L;
    private static int phoneSays = ASKING;
    private static long saidAt;
    private static boolean asking;

    private PrivateRoad() { }

    /** {@code onChange} avvisa, sul thread principale, quando la risposta del telefono cambia. */
    static int state(Context context, Runnable onChange) {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null) return CLOSED;
        boolean tunnel = false, internet = false;
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            LinkProperties link = manager.getLinkProperties(network);
            if (caps == null || link == null) continue;
            if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) internet |= caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
            else for (LinkAddress entry : link.getLinkAddresses()) tunnel |= LinkRoute.isPrivate(entry.getAddress().getHostAddress());
        }
        if (tunnel) return internet ? OPEN : CLOSED;
        Network phone = LinkRoute.throughPhone(context);
        return phone == null ? CLOSED : byPhone(context.getApplicationContext(), phone, onChange);
    }

    /** I nomi della rete privata li sa solo chi ne fa parte: se il telefono risponde, la strada è aperta. */
    private static synchronized int byPhone(Context context, Network phone, Runnable onChange) {
        if (asking || saidAt > 0L && SystemClock.elapsedRealtime() - saidAt < FRESH_MS) return phoneSays;
        // Dopo una lunga assenza la risposta di prima non vale più.
        if (SystemClock.elapsedRealtime() - saidAt > 5 * FRESH_MS) phoneSays = ASKING;
        asking = true;
        new Thread(() -> {
            int found = LinkRoute.knows(context, phone) ? OPEN : CLOSED;
            boolean changed;
            synchronized (PrivateRoad.class) {
                asking = false;
                changed = found != phoneSays;
                phoneSays = found;
                saidAt = SystemClock.elapsedRealtime();
            }
            if (changed) new Handler(Looper.getMainLooper()).post(onChange);
        }, "nexus-road").start();
        return phoneSays;
    }
}
