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
import java.net.ConnectException;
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
 *
 * Con una VPN attiva (Tailscale) Android elenca anche il tunnel, con i trasporti della rete che lo regge: qui si
 * sceglie sempre la rete vera. Una VPN può anche vietare alle app di legarsi al Wi-Fi: allora il socket resta libero e
 * si controlla che esca davvero dall'indirizzo di casa ({@link #reach}).
 *
 * L'orologio senza Wi-Fi passa dal telefono: il segnale parte dal Wi-Fi del telefono, e solo dopo aver riconosciuto da lì
 * il router del PC. Il ponte in Bluetooth non inoltra il broadcast generale: per questo si usa anche {@link #EVERY_HOST}.
 */
final class WakeOnLan {
    interface Done { void sent(boolean ok); }

    /** Dove si trova il telefono rispetto al PC. */
    static final int NO_LAN = 0, CHECKING = 1, ELSEWHERE = 2, SAME_LAN = 3, VPN_BLOCKS = 4;
    private static final String PREFS = "nexus-wake";
    private static final Pattern MAC = Pattern.compile("^[0-9a-f]{2}(:[0-9a-f]{2}){5}$");
    private static final Pattern PRIVATE_BROADCAST = Pattern.compile("^(10\\.\\d{1,3}|192\\.168|172\\.(1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}$");

    private static final Pattern FINGERPRINT = Pattern.compile("^[0-9a-f]{64}$");
    private static final long RETRY_MS = 5_000L;
    /** Gruppo «tutti i dispositivi di questa rete»: non esce dal router e ogni switch lo consegna, anche a un PC spento. */
    private static final String EVERY_HOST = "224.0.0.1";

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
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String broadcast = prefs.getString("broadcast", ""), gateway = prefs.getString("gateway", ""), router = prefs.getString("router", "");
        Local local = localNetwork(context, broadcast, gateway);
        if (local == null) return NO_LAN;
        // Il gateway arriva dal PC: senza, la rete non è identificabile e il comando resta nascosto.
        if (!local.home) return ELSEWHERE;
        boolean vpn = vpnActive(context);
        // Router senza pagina HTTPS: restano sottorete e gateway.
        if (router.isEmpty() && !vpn) return SAME_LAN;
        // Dal telefono non si leggono sottorete e gateway: fa fede solo il certificato del router.
        if (local.relayed && router.isEmpty()) return ELSEWHERE;
        String key = local.network + "|" + gateway + "|" + router + "|" + vpn;
        if (!key.equals(verifiedKey)) { verifiedKey = key; verdict = CHECKING; verdictAt = 0L; }
        if (verdict == SAME_LAN || verifying || (verdictAt > 0L && SystemClock.elapsedRealtime() - verdictAt < RETRY_MS)) return verdict;
        verifying = true;
        new Thread(() -> {
            int found = local.relayed ? judgeRelayed(local, gateway, router) : judge(local, gateway, router, vpn);
            synchronized (WakeOnLan.class) {
                verifying = false;
                if (key.equals(verifiedKey)) { verdict = found; verdictAt = SystemClock.elapsedRealtime(); }
            }
            new Handler(Looper.getMainLooper()).post(onChange);
        }, "nexus-lan-check").start();
        return verdict;
    }

    /**
     * È il router del PC? Un certificato diverso, o un router che rifiuta la connessione, dice di no. Se tace, con la VPN
     * attiva è lei a chiudere la rete di casa; senza VPN valgono sottorete e gateway, già uguali.
     */
    private static int judge(Local local, String gateway, String router, boolean vpn) {
        try (Socket socket = reach(local, gateway)) {
            if (socket == null) return VPN_BLOCKS;
            if (router.isEmpty()) return SAME_LAN;
            String found = fingerprint(socket);
            return found.isEmpty() || found.equals(router) ? SAME_LAN : ELSEWHERE;
        } catch (ConnectException refused) {
            // Rifiuta subito: risponde, quindi la rete è raggiungibile, ma chi ha una pagina HTTPS non rifiuta.
            boolean answered = refused.getMessage() != null && refused.getMessage().contains("ECONNREFUSED");
            return answered ? router.isEmpty() ? SAME_LAN : ELSEWHERE : vpn ? VPN_BLOCKS : SAME_LAN;
        } catch (IOException silent) {
            return vpn ? VPN_BLOCKS : SAME_LAN;
        }
    }

    /** Visto dall'orologio, il telefono è a casa solo se da lui risponde proprio il router del PC. */
    private static int judgeRelayed(Local local, String gateway, String router) {
        try (Socket socket = local.network.getSocketFactory().createSocket()) {
            socket.connect(new InetSocketAddress(gateway, 443), 5_000);
            return fingerprint(socket).equals(router) ? SAME_LAN : ELSEWHERE;
        } catch (IOException away) { return ELSEWHERE; }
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

    /** Connessione al router dalla rete di casa; null se la VPN la porterebbe nel suo tunnel. */
    private static Socket reach(Local local, String gateway) throws IOException {
        Socket socket = new Socket();
        try {
            boolean bound = true;
            try { local.network.bindSocket(socket); } catch (IOException forbidden) { bound = false; }
            // Il divieto lascia il socket inservibile su alcune versioni: se ne apre uno nuovo.
            if (!bound) { socket.close(); socket = new Socket(); }
            socket.connect(new InetSocketAddress(gateway, 443), 2_500);
            if (bound || local.owns(socket.getLocalAddress())) return socket;
            socket.close();
            return null;
        } catch (IOException error) { socket.close(); throw error; }
    }

    /**
     * SHA-256 del certificato che il router presenta in chiaro nel saluto TLS 1.2. Si legge e si chiude: nessuna
     * sessione cifrata, nessuna fiducia concessa e nessun dato inviato oltre al saluto. Vuota se non risponde.
     */
    private static String fingerprint(Socket socket) {
        try {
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

    static byte[] hex(String value) {
        byte[] result = new byte[value.length() / 2];
        for (int index = 0; index < result.length; index++) result[index] = (byte) Integer.parseInt(value.substring(index * 2, index * 2 + 2), 16);
        return result;
    }

    // #endregion

    /** Una rete Wi-Fi o cablata del dispositivo, e se ha gli indirizzi della rete del PC. */
    private static final class Local {
        final Network network;
        final LinkProperties link;
        /** {@code relayed}: la rete è quella del telefono, vista dall'orologio in Bluetooth. */
        final boolean home, relayed;

        Local(Network network, LinkProperties link, boolean home, boolean relayed) { this.network = network; this.link = link; this.home = home; this.relayed = relayed; }

        boolean owns(InetAddress address) {
            for (LinkAddress entry : link.getLinkAddresses()) if (entry.getAddress().equals(address)) return true;
            return false;
        }
    }

    /**
     * Tra le reti Wi-Fi e cablate (due bande insieme, adattatori USB) quella del PC, altrimenti la prima. Il tunnel di una
     * VPN dichiara gli stessi trasporti ma non è una rete di casa. Sull'orologio, senza Wi-Fi di casa, vale il telefono.
     */
    private static Local localNetwork(Context context, String broadcast, String gateway) {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        Local first = null;
        if (manager == null) return null;
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            LinkProperties link = manager.getLinkProperties(network);
            if (caps == null || link == null || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue;
            if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) continue;
            Local local = new Local(network, link, !gateway.isEmpty() && sameSubnet(link, broadcast) && sameGateway(link, gateway), false);
            if (local.home) return local;
            if (first == null) first = local;
        }
        Network phone = gateway.isEmpty() ? null : LinkRoute.throughPhone(context);
        return phone == null ? first : new Local(phone, manager.getLinkProperties(phone), true, true);
    }

    /** Wi-Fi o cavo di questo dispositivo nella rete del PC; null altrove, o se ci si arriva solo attraverso il telefono. */
    static Network homeNetwork(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Local local = localNetwork(context, prefs.getString("broadcast", ""), prefs.getString("gateway", ""));
        return local != null && local.home && !local.relayed ? local.network : null;
    }

    static String homeBroadcast(Context context) { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("broadcast", ""); }

    static boolean owns(Context context, Network network, InetAddress address) {
        LinkProperties link = context.getSystemService(ConnectivityManager.class).getLinkProperties(network);
        return link != null && new Local(network, link, true, false).owns(address);
    }

    static boolean vpnActive(Context context) {
        ConnectivityManager manager = context.getSystemService(ConnectivityManager.class);
        if (manager == null) return false;
        for (Network network : manager.getAllNetworks()) {
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
        }
        return false;
    }

    /** Dopo l'esito il segnale si ripete per qualche secondo: appena spento il PC, la sua scheda impiega un po' a rimettersi in ascolto. */
    private static final int FIRST_ROUNDS = 3, LATER_ROUNDS = 6;

    /**
     * Pacchetti magici in background: broadcast della rete di casa e broadcast locale, porte 9 e 7 (le schede di rete
     * ascoltano l'una o l'altra). Il socket è legato al Wi-Fi, così un Wi-Fi senza internet non devia il segnale sui dati
     * mobili; se la VPN lo vieta parte dall'indirizzo di casa. La risposta, sul thread principale, arriva dopo i primi giri.
     */
    static void send(Context context, Done done) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String mac = prefs.getString("mac", "");
        String broadcast = prefs.getString("broadcast", "");
        Handler main = new Handler(Looper.getMainLooper());
        if (!MAC.matcher(mac).matches() || !PRIVATE_BROADCAST.matcher(broadcast).matches()) { main.post(() -> done.sent(false)); return; }
        Local local = localNetwork(context, broadcast, prefs.getString("gateway", ""));
        // Ultimo controllo al momento dell'invio: cambiata rete, niente segnale.
        if (local == null || place(context, () -> { }) != SAME_LAN) { main.post(() -> done.sent(false)); return; }
        new Thread(() -> {
            int delivered = 0;
            boolean told = false;
            try (DatagramSocket socket = homeSocket(local)) {
                socket.setBroadcast(true);
                byte[] packet = magicPacket(mac);
                InetAddress[] targets = { InetAddress.getByName(broadcast), InetAddress.getByName("255.255.255.255"), InetAddress.getByName(EVERY_HOST) };
                int[] ports = { 9, 7 };
                for (int round = 0; round < FIRST_ROUNDS + LATER_ROUNDS; round++) {
                    for (InetAddress target : targets) {
                        for (int port : ports) {
                            try { socket.send(new DatagramPacket(packet, packet.length, target, port)); delivered++; }
                            catch (Exception ignored) { /* un bersaglio può essere rifiutato: gli altri bastano */ }
                        }
                    }
                    if (round == FIRST_ROUNDS - 1) {
                        if (delivered == 0) break;
                        told = true;
                        main.post(() -> done.sent(true));
                    }
                    Thread.sleep(round < FIRST_ROUNDS - 1 ? 150L : 2_000L);
                }
            } catch (Exception ignored) { /* socket non disponibile */ }
            if (!told) main.post(() -> done.sent(false));
        }, "nexus-wake").start();
    }

    private static DatagramSocket homeSocket(Local local) throws IOException {
        DatagramSocket socket = new DatagramSocket();
        try { local.network.bindSocket(socket); return socket; }
        catch (IOException forbidden) { socket.close(); }
        for (LinkAddress entry : local.link.getLinkAddresses()) {
            if (entry.getAddress() instanceof Inet4Address) return new DatagramSocket(new InetSocketAddress(entry.getAddress(), 0));
        }
        throw new IOException("Nessun indirizzo sulla rete di casa");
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
