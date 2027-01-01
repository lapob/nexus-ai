package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;

import org.json.JSONObject;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.URL;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Il PC dalla rete di casa, senza passare dalla rete privata: serve al telefono con la VPN spenta e all'orologio, dal suo
 * Wi-Fi o attraverso il telefono che è in casa. Indirizzo e impronta del certificato arrivano dal PC stesso su un collegamento già autenticato; si parla
 * solo con chi mostra proprio quella chiave, quindi la credenziale non esce mai verso un altro dispositivo della rete.
 */
final class HomeLink {
    private static final String PREFS = "nexus-home";
    private static final Pattern TARGET = Pattern.compile("^https://((?:10\\.\\d{1,3}|192\\.168|172\\.(?:1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}):\\d{4,5}$");
    private static final Pattern PIN = Pattern.compile("^[0-9a-f]{64}$");

    /** Il telefono visto dal PC: nella rete privata, o in quella di casa. */
    private static final Pattern PHONE = Pattern.compile("^(?:100\\.(?:6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])|10\\.\\d{1,3}|192\\.168|172\\.(?:1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}$");

    private static String factoryPin = "";
    private static SSLSocketFactory factory;
    /** Sempre lo stesso: con uno nuovo a ogni richiesta Android non riconoscerebbe la connessione già aperta e la rifarebbe da capo. */
    private static HostnameVerifier verifier;

    private HomeLink() { }

    /** Dalla telemetria: salva indirizzo e impronta, solo se validi. */
    static void remember(Context context, JSONObject snapshot) {
        JSONObject home = snapshot == null ? null : snapshot.optJSONObject("home");
        if (home == null) return;
        meet(context, home.optString("from"));
        String url = home.optString("url"), pin = home.optString("pin"), echo = home.optString("echo");
        if (!TARGET.matcher(url).matches() || !PIN.matcher(pin).matches()) return;
        SharedPreferences prefs = prefs(context);
        if (url.equals(prefs.getString("url", "")) && pin.equals(prefs.getString("pin", "")) && echo.equals(prefs.getString("echo", ""))) return;
        prefs.edit().putString("url", url).putString("pin", pin).putString("echo", PIN.matcher(echo).matches() ? echo : "").apply();
    }

    /**
     * L'orologio arriva al PC attraverso il telefono, quindi il mittente che il PC vede è lui: è lì che si chiede di
     * un'accensione in corso ({@link WakeEcho}). Dal proprio Wi-Fi l'indirizzo di casa sarebbe quello dell'orologio.
     */
    private static void meet(Context context, String from) {
        boolean home = !from.startsWith("100."), his = PHONE.matcher(from).matches() && LinkRoute.throughPhone(context) != null && !(home && direct(context));
        String key = home ? "phoneHome" : "phonePrivate";
        if (his && !from.equals(prefs(context).getString(key, ""))) prefs(context).edit().putString(key, from).apply();
    }

    /** Dove trovare il telefono a PC spento; vuoto se non lo si è mai saputo. */
    static java.util.List<String> phones(Context context) {
        java.util.List<String> known = new java.util.ArrayList<>();
        for (String key : new String[] { "phoneHome", "phonePrivate" }) {
            String address = prefs(context).getString(key, "");
            if (!address.isEmpty()) known.add(address);
        }
        return known;
    }

    /** Segreto con cui telefono, orologio e PC si riconoscono in casa ({@link WakeEcho}); null se il PC non l'ha ancora detto. */
    static byte[] echo(Context context) {
        String echo = prefs(context).getString("echo", "");
        return PIN.matcher(echo).matches() ? bytes(echo) : null;
    }

    static boolean known(Context context) { return !prefs(context).getString("url", "").isEmpty(); }

    /** Indirizzo da provare, vuoto se da qui la rete del PC non si può raggiungere. */
    static String url(Context context) {
        String url = prefs(context).getString("url", "");
        return url.isEmpty() || network(context, url) == null && LinkRoute.throughPhone(context) == null ? "" : url;
    }

    /** Questo dispositivo è lui stesso nella rete del PC, senza passare dal telefono. */
    static boolean direct(Context context) { return network(context, prefs(context).getString("url", "")) != null; }

    /** Il PC accetta o rifiuta una connessione: in ogni caso è acceso, anche se è troppo occupato per rispondere. Da non chiamare sul thread principale. */
    static boolean stirs(Context context, int waitMs) {
        String url = prefs(context).getString("url", "");
        Network network = network(context, url);
        boolean answered = false;
        if (network == null) return answered;
        try (java.net.Socket socket = WakeOnLan.vpnActive(context) ? new java.net.Socket() : network.getSocketFactory().createSocket()) {
            URL target = new URL(url);
            socket.connect(new java.net.InetSocketAddress(target.getHost(), target.getPort()), waitMs);
            answered = socket.isConnected();
        } catch (IOException silent) { answered = silent.getMessage() != null && silent.getMessage().contains("ECONNREFUSED"); }
        return answered;
    }

    static boolean owns(Context context, URL target) {
        String url = prefs(context).getString("url", "");
        return !url.isEmpty() && (target.getProtocol() + "://" + target.getAuthority()).equals(url);
    }

    static HttpURLConnection open(Context context, URL target) throws IOException {
        String pin = prefs(context).getString("pin", "");
        Network network = network(context, prefs(context).getString("url", ""));
        // L'orologio senza Wi-Fi chiede al telefono: se lui è in casa il PC risponde, altrove nessuno ha la sua chiave.
        Network phone = network == null ? LinkRoute.throughPhone(context) : null;
        if (network == null && phone == null || !PIN.matcher(pin).matches()) throw new IOException("Fuori dalla rete di casa");
        // Con una VPN attiva Android può vietare di scegliere il Wi-Fi: la rotta locale resta comunque quella di casa.
        HttpsURLConnection connection = (HttpsURLConnection) (phone != null ? phone.openConnection(target, java.net.Proxy.NO_PROXY)
            : WakeOnLan.vpnActive(context) ? target.openConnection() : network.openConnection(target));
        synchronized (HomeLink.class) {
            connection.setSSLSocketFactory(factory(pin));
            connection.setHostnameVerifier(verifier);
        }
        return connection;
    }

    private static SharedPreferences prefs(Context context) { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /** Wi-Fi o cavo nella stessa sottorete del PC. */
    private static Network network(Context context, String url) {
        Matcher target = TARGET.matcher(url);
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null || !target.matches()) return null;
        byte[] host = new byte[4];
        String[] parts = target.group(1).split("\\.");
        for (int index = 0; index < 4; index++) host[index] = (byte) Integer.parseInt(parts[index]);
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            LinkProperties link = manager.getLinkProperties(network);
            if (caps == null || link == null || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue;
            if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) continue;
            for (LinkAddress entry : link.getLinkAddresses()) if (contains(entry.getAddress(), entry.getPrefixLength(), host)) return LinkRoute.steady(network);
        }
        return null;
    }

    private static boolean contains(InetAddress own, int prefix, byte[] host) {
        if (!(own instanceof Inet4Address) || prefix < 16 || prefix > 30) return false;
        int mask = -1 << (32 - prefix);
        return (number(own.getAddress()) & mask) == (number(host) & mask);
    }

    private static int number(byte[] address) { return java.nio.ByteBuffer.wrap(address).getInt(); }

    private static String pinOf(X509Certificate certificate) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(certificate.getPublicKey().getEncoded());
        StringBuilder hex = new StringBuilder();
        for (byte value : digest) hex.append(String.format(java.util.Locale.ROOT, "%02x", value));
        return hex.toString();
    }

    private static byte[] bytes(String hex) {
        byte[] result = new byte[hex.length() / 2];
        for (int index = 0; index < result.length; index++) result[index] = (byte) Integer.parseInt(hex.substring(index * 2, index * 2 + 2), 16);
        return result;
    }

    private static synchronized SSLSocketFactory factory(String pin) throws IOException {
        if (factory != null && pin.equals(factoryPin)) return factory;
        try {
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, new TrustManager[] { new PinnedKey(pin) }, null);
            factory = context.getSocketFactory();
            verifier = (host, session) -> {
                try { return pin.equals(pinOf((X509Certificate) session.getPeerCertificates()[0])); }
                catch (Exception unknown) { return false; }
            };
            factoryPin = pin;
            return factory;
        } catch (java.security.GeneralSecurityException error) { throw new IOException(error); }
    }

    /** Vale solo la chiave del PC: nessuna autorità esterna, nessuna eccezione. */
    private static final class PinnedKey implements X509TrustManager {
        private final String pin;

        PinnedKey(String pin) { this.pin = pin; }

        @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
            try { if (chain != null && chain.length > 0 && pin.equals(pinOf(chain[0]))) return; }
            catch (Exception error) { throw new CertificateException(error); }
            throw new CertificateException("Non è il PC di casa");
        }

        @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
            throw new CertificateException("Non previsto");
        }

        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }
}
