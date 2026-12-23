package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.RouteInfo;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.regex.Pattern;

/**
 * Accensione del PC dal telefono (Wake-on-LAN), solo dalla rete a cui è collegato il PC. Mentre il server è online
 * Control memorizza la scheda cablata (MAC e broadcast) e l'identità della rete: gateway e impronta del
 * certificato del router, misurate dal PC. A PC spento il comando compare solo se la rete Wi-Fi del telefono ha
 * la stessa sottorete, lo stesso gateway e lo stesso router: molte case usano 192.168.1.x, gli indirizzi da soli
 * non bastano. Il pacchetto magico va al broadcast privato, mai a un indirizzo pubblico.
 */
final class WakeOnLan {
    interface Done { void sent(boolean ok); }

    /** Dove si trova il telefono rispetto al PC. */
    static final int NO_LAN = 0, CHECKING = 1, ELSEWHERE = 2, SAME_LAN = 3;
    private static final String PREFS = "nexus-wake";
    private static final Pattern MAC = Pattern.compile("^[0-9a-f]{2}(:[0-9a-f]{2}){5}$");
    private static final Pattern PRIVATE_BROADCAST = Pattern.compile("^(10\\.\\d{1,3}|192\\.168|172\\.(1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}$");

    private static final Pattern FINGERPRINT = Pattern.compile("^[0-9a-f]{64}$");
    private static final long RETRY_MS = 12_000L;

    /** Esito della verifica del router per una connessione: vale finché il telefono non cambia rete. */
    private static String verifiedKey = "";
    private static int verdict = CHECKING;
    private static long verdictAt;
    private static boolean verifying;

    private WakeOnLan() { }

    /** Dalla telemetria live: salva o aggiorna la scheda del PC (solo se valida). */
    static void remember(Context context, JSONObject snapshot) {
        JSONObject wake = snapshot == null ? null : snapshot.optJSONObject("wake");
        if (wake == null) return;
        String mac = wake.optString("mac").toLowerCase(java.util.Locale.ROOT);
        String broadcast = wake.optString("broadcast");
        if (!MAC.matcher(mac).matches() || !PRIVATE_BROADCAST.matcher(broadcast).matches()) return;
        String gateway = wake.optString("gateway"), router = wake.optString("router");
        if (!PRIVATE_BROADCAST.matcher(gateway).matches()) gateway = "";
        if (!FINGERPRINT.matcher(router).matches()) router = "";
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        // Router muto per un momento: l'ultima impronta nota dello stesso gateway resta valida.
        if (router.isEmpty() && gateway.equals(prefs.getString("gateway", ""))) router = prefs.getString("router", "");
        if (mac.equals(prefs.getString("mac", "")) && broadcast.equals(prefs.getString("broadcast", ""))
            && gateway.equals(prefs.getString("gateway", "")) && router.equals(prefs.getString("router", ""))) return;
        prefs.edit().putString("mac", mac).putString("broadcast", broadcast).putString("gateway", gateway).putString("router", router).apply();
    }
    static boolean known(Context context) {
        return MAC.matcher(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("mac", "")).matches();
    }

    /**
     * Il telefono è sulla rete del PC? Sottorete e gateway si leggono subito; l'impronta del router si verifica in
     * background una volta per connessione e {@code onChange} avvisa (thread principale) quando l'esito cambia.
     */
    static synchronized int place(Context context, Runnable onChange) {
        Network network = localNetwork(context);
        if (network == null) return NO_LAN;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String broadcast = prefs.getString("broadcast", ""), gateway = prefs.getString("gateway", ""), router = prefs.getString("router", "");
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        LinkProperties link = manager == null ? null : manager.getLinkProperties(network);
        // Il gateway arriva dal PC: senza, la rete non è identificabile e il comando resta nascosto.
        if (link == null || gateway.isEmpty() || !sameSubnet(link, broadcast) || !sameGateway(link, gateway)) return ELSEWHERE;
        // Router senza pagina HTTPS: restano sottorete e gateway.
        if (router.isEmpty()) return SAME_LAN;
        String key = network + "|" + gateway + "|" + router;
        if (!key.equals(verifiedKey)) { verifiedKey = key; verdict = CHECKING; verdictAt = 0L; }
        if (verdict == SAME_LAN || verifying || (verdictAt > 0L && SystemClock.elapsedRealtime() - verdictAt < RETRY_MS)) return verdict;
        verifying = true;
        new Thread(() -> {
            boolean same = router.equals(routerFingerprint(network, gateway));
            synchronized (WakeOnLan.class) {
                verifying = false;
                if (key.equals(verifiedKey)) { verdict = same ? SAME_LAN : ELSEWHERE; verdictAt = SystemClock.elapsedRealtime(); }
            }
            new Handler(Looper.getMainLooper()).post(onChange);
        }, "nexus-lan-check").start();
        return verdict;
    }

    private static boolean sameSubnet(LinkProperties link, String broadcast) {
        for (LinkAddress entry : link.getLinkAddresses()) {
            if (entry.getAddress() instanceof Inet4Address && broadcast.equals(broadcastOf(entry.getAddress().getAddress(), entry.getPrefixLength()))) return true;
        }
        return false;
    }

    private static boolean sameGateway(LinkProperties link, String gateway) {
        for (RouteInfo route : link.getRoutes()) {
            InetAddress via = route.isDefaultRoute() ? route.getGateway() : null;
            if (via instanceof Inet4Address && gateway.equals(via.getHostAddress())) return true;
        }
        return false;
    }

    static String broadcastOf(byte[] address, int prefix) {
        if (prefix < 1 || prefix > 30) return "";
        int value = ((address[0] & 255) << 24) | ((address[1] & 255) << 16) | ((address[2] & 255) << 8) | (address[3] & 255);
        int all = value | (-1 >>> prefix);
        return ((all >>> 24) & 255) + "." + ((all >>> 16) & 255) + "." + ((all >>> 8) & 255) + "." + (all & 255);
    }

    // #region Impronta del router

    /**
     * SHA-256 del certificato che il router presenta in chiaro nel saluto TLS 1.2. Si legge e si chiude: nessuna
     * sessione cifrata, nessuna fiducia concessa e nessun dato inviato oltre al saluto. Vuota se non risponde.
     */
    private static String routerFingerprint(Network network, String gateway) {
        try (Socket socket = network.getSocketFactory().createSocket()) {
            socket.connect(new InetSocketAddress(gateway, 443), 2_500);
            socket.setSoTimeout(4_000);
            socket.getOutputStream().write(clientHello());
            byte[] certificate = firstCertificate(new DataInputStream(socket.getInputStream()));
            if (certificate == null) return "";
            StringBuilder hex = new StringBuilder();
            for (byte part : MessageDigest.getInstance("SHA-256").digest(certificate)) hex.append(String.format("%02x", part));
            return hex.toString();
        } catch (Exception ignored) { return ""; }
    }

    /** Saluto TLS 1.2 minimo: suite, curve e firme comuni. */
    private static byte[] clientHello() {
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        byte[] suites = hex("c02fc030c02bc02ccca8cca9c013c014009c009d002f0035");
        byte[] extensions = hex("000a00080006001d00170018" + "000b00020100" + "000d00140012040305030603080408050806040105010601");
        ByteBuffer body = ByteBuffer.allocate(2 + 32 + 1 + 2 + suites.length + 2 + 2 + extensions.length);
        body.putShort((short) 0x0303).put(random).put((byte) 0).putShort((short) suites.length).put(suites)
            .put((byte) 1).put((byte) 0).putShort((short) extensions.length).put(extensions);
        ByteBuffer record = ByteBuffer.allocate(9 + body.capacity());
        record.put((byte) 22).putShort((short) 0x0301).putShort((short) (4 + body.capacity()))
            .put((byte) 1).put((byte) 0).putShort((short) body.capacity()).put(body.array());
        return record.array();
    }

    /** Primo certificato del messaggio Certificate (tipo 11); null se il router risponde altro o oltre 64 KB. */
    private static byte[] firstCertificate(DataInputStream input) throws IOException {
        ByteArrayOutputStream handshake = new ByteArrayOutputStream();
        while (handshake.size() < 65_536) {
            int type = input.readUnsignedByte();
            input.readUnsignedShort();
            byte[] chunk = new byte[input.readUnsignedShort()];
            input.readFully(chunk);
            if (type != 22) return null;
            handshake.write(chunk);
            byte[] data = handshake.toByteArray();
            for (int at = 0; at + 4 <= data.length; ) {
                int length = uint24(data, at + 1);
                if (at + 4 + length > data.length) break;
                if (data[at] == 11) {
                    if (length < 6) return null;
                    int size = uint24(data, at + 7);
                    return size > 0 && size <= length - 6 ? Arrays.copyOfRange(data, at + 10, at + 10 + size) : null;
                }
                at += 4 + length;
            }
        }
        return null;
    }

    private static int uint24(byte[] data, int at) { return ((data[at] & 255) << 16) | ((data[at + 1] & 255) << 8) | (data[at + 2] & 255); }

    private static byte[] hex(String value) {
        byte[] result = new byte[value.length() / 2];
        for (int index = 0; index < result.length; index++) result[index] = (byte) Integer.parseInt(value.substring(index * 2, index * 2 + 2), 16);
        return result;
    }

    // #endregion

    /** La rete Wi-Fi/Ethernet attiva: il socket la usa anche quando Android preferisce i dati mobili. */
    private static Network localNetwork(Context context) {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null) return null;
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            if (caps != null && (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) return network;
        }
        return null;
    }

    /**
     * Tre giri di pacchetti magici, in background: broadcast della rete di casa e broadcast locale, porte 9 e 7
     * (le schede di rete ascoltano l'una o l'altra). Il socket è legato al Wi-Fi, così un Wi-Fi senza internet
     * non devia il segnale sui dati mobili. La risposta arriva sul thread principale.
     */
    static void send(Context context, Done done) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String mac = prefs.getString("mac", "");
        String broadcast = prefs.getString("broadcast", "");
        Handler main = new Handler(Looper.getMainLooper());
        if (!MAC.matcher(mac).matches() || !PRIVATE_BROADCAST.matcher(broadcast).matches()) { main.post(() -> done.sent(false)); return; }
        Network network = localNetwork(context);
        // Ultimo controllo al momento dell'invio: cambiata rete, niente segnale.
        if (network == null || place(context, () -> { }) != SAME_LAN) { main.post(() -> done.sent(false)); return; }
        new Thread(() -> {
            int delivered = 0;
            try (DatagramSocket socket = new DatagramSocket()) {
                network.bindSocket(socket);
                socket.setBroadcast(true);
                byte[] packet = magicPacket(mac);
                InetAddress[] targets = { InetAddress.getByName(broadcast), InetAddress.getByName("255.255.255.255") };
                int[] ports = { 9, 7 };
                for (int round = 0; round < 3; round++) {
                    for (InetAddress target : targets) {
                        for (int port : ports) {
                            try { socket.send(new DatagramPacket(packet, packet.length, target, port)); delivered++; }
                            catch (Exception ignored) { /* un bersaglio può essere rifiutato: gli altri bastano */ }
                        }
                    }
                    Thread.sleep(150);
                }
            } catch (Exception ignored) { /* socket non disponibile */ }
            boolean result = delivered > 0;
            main.post(() -> done.sent(result));
        }, "nexus-wake").start();
    }

    /** 6 byte 0xFF seguiti da 16 ripetizioni del MAC. */
    static byte[] magicPacket(String mac) {
        String[] parts = mac.split(":");
        byte[] address = new byte[6];
        for (int index = 0; index < 6; index++) address[index] = (byte) Integer.parseInt(parts[index], 16);
        byte[] packet = new byte[6 + 16 * 6];
        for (int index = 0; index < 6; index++) packet[index] = (byte) 0xff;
        for (int repeat = 0; repeat < 16; repeat++) System.arraycopy(address, 0, packet, 6 + repeat * 6, 6);
        return packet;
    }
}
