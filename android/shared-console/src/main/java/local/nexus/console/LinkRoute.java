package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

/**
 * Da quale strada si raggiunge il PC. Il telefono usa la rete scelta da Android, con la sua VPN. L'orologio non ha la VPN
 * e, con il Wi-Fi acceso, Android sceglierebbe quello: qui passa sempre dal telefono, attraverso {@link LinkTunnel}.
 */
final class LinkRoute {
    private static final String PREFS = "nexus-link", TAILSCALE_DNS = "100.100.100.100";
    private static final Pattern PRIVATE_NET = Pattern.compile("^100\\.(6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])\\.\\d{1,3}\\.\\d{1,3}$");
    /** Il ponte in Bluetooth si risveglia con calma: il tempo del telefono non basterebbe. */
    private static final int DIRECT_MS = 2_500, TUNNEL_MS = 15_000, THROUGH_PHONE_MS = 6_000;

    private static final Map<Network, Network> networks = new ConcurrentHashMap<>();
    private static LinkTunnel tunnel;

    private LinkRoute() { }

    static HttpURLConnection open(Context context, String url) throws IOException {
        URL target = new URL(url);
        if (HomeLink.owns(context, target)) {
            HttpURLConnection home = HomeLink.open(context, target);
            home.setConnectTimeout(HomeLink.direct(context) ? DIRECT_MS : THROUGH_PHONE_MS);
            return home;
        }
        boolean direct = throughPhone(context) == null;
        HttpURLConnection connection = (HttpURLConnection) (direct ? target.openConnection()
            : target.openConnection(tunnel(context.getApplicationContext()).proxy(target.getHost())));
        connection.setConnectTimeout(direct ? DIRECT_MS : TUNNEL_MS);
        return connection;
    }

    /** Ingressi da provare in ordine: rete privata, eventuali altri configurati, rete di casa; l'ultimo che ha risposto va per primo. */
    static List<String> candidates(Context context, String last) {
        List<String> all = new ArrayList<>();
        for (String entry : new String[] { BuildConfig.NEXUS_URL.replaceAll("/console$", ""), BuildConfig.NEXUS_FALLBACK_URL, BuildConfig.NEXUS_LAN_URL, HomeLink.url(context) }) {
            String candidate = entry.replaceAll("/$", "");
            if (!candidate.isEmpty() && !all.contains(candidate)) all.add(candidate);
        }
        if (all.remove(last)) all.add(0, last);
        return all;
    }

    private static synchronized LinkTunnel tunnel(Context context) {
        if (tunnel == null) tunnel = new LinkTunnel(host -> reach(context, host));
        return tunnel;
    }

    /** Connessione al PC attraverso il telefono; cifratura e certificato restano tra l'orologio e il PC. */
    private static Socket reach(Context context, String host) throws IOException {
        Network phone = throughPhone(context);
        String address = phone == null ? "" : privateAddress(context, phone, host);
        if (address.isEmpty()) throw new IOException("Il telefono non conosce il PC");
        Socket socket = phone.getSocketFactory().createSocket();
        try {
            socket.setTcpNoDelay(true);
            socket.connect(new InetSocketAddress(address, 443), THROUGH_PHONE_MS);
            return socket;
        } catch (IOException error) { socket.close(); throw error; }
    }

    /** Indirizzo del PC nella rete privata: si chiede ogni volta che si può, l'ultimo noto resta di riserva. */
    private static String privateAddress(Context context, Network phone, String host) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String known = prefs.getString("address", "");
        long age = System.currentTimeMillis() - prefs.getLong("at", 0L);
        if (PRIVATE_NET.matcher(known).matches() && host.equals(prefs.getString("host", "")) && age >= 0L && age < 3_600_000L) return known;
        try {
            String found = LinkTunnel.lookup(phone, TAILSCALE_DNS, host);
            if (PRIVATE_NET.matcher(found).matches()) {
                prefs.edit().putString("address", found).putString("host", host).putLong("at", System.currentTimeMillis()).apply();
                return found;
            }
        } catch (IOException silent) { /* Tailscale spento sul telefono, o telefono lontano */ }
        return host.equals(prefs.getString("host", "")) && PRIVATE_NET.matcher(known).matches() ? known : "";
    }

    static boolean isPrivate(String address) { return address != null && PRIVATE_NET.matcher(address).matches(); }

    /** Il telefono conosce adesso l'indirizzo privato del PC. Da non chiamare sul thread principale. */
    static boolean knows(Context context, Network phone) {
        try { return isPrivate(LinkTunnel.lookup(phone, TAILSCALE_DNS, new URL(BuildConfig.NEXUS_URL).getHost())); }
        catch (IOException silent) { return false; }
    }

    /** Orologio accanto al telefono: la rete che passa da lui; null altrove, o se l'orologio ha una VPN propria. */
    static Network throughPhone(Context context) {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null || !context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_WATCH) || WakeOnLan.vpnActive(context)) return null;
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return steady(network);
        }
        return null;
    }

    /** La stessa rete resta lo stesso oggetto: Android tiene lì le connessioni aperte, e ogni domanda gliene darebbe uno vuoto. */
    static Network steady(Network found) {
        if (networks.size() > 8) networks.clear();
        Network known = networks.putIfAbsent(found, found);
        return known == null ? found : known;
    }
}
