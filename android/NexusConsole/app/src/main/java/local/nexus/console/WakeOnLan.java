package local.nexus.console;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.util.regex.Pattern;

/**
 * Accensione del PC dal telefono (Wake-on-LAN). Mentre il server è online Control memorizza la scheda cablata
 * del PC (MAC e broadcast della rete di casa, solo scope console); a PC spento invia il pacchetto magico in
 * broadcast sulla rete Wi-Fi. Funziona solo dalla stessa rete di casa e solo se scheda e BIOS lo consentono.
 * Nessun dato esce dalla rete locale: il pacchetto va al broadcast privato, mai a un indirizzo pubblico.
 */
final class WakeOnLan {
    interface Done { void sent(boolean ok); }

    private static final String PREFS = "nexus-wake";
    private static final Pattern MAC = Pattern.compile("^[0-9a-f]{2}(:[0-9a-f]{2}){5}$");
    private static final Pattern PRIVATE_BROADCAST = Pattern.compile("^(10\\.\\d{1,3}|192\\.168|172\\.(1[6-9]|2\\d|3[01]))\\.\\d{1,3}\\.\\d{1,3}$");

    private WakeOnLan() { }

    /** Dalla telemetria live: salva o aggiorna la scheda del PC (solo se valida). */
    static void remember(Context context, JSONObject snapshot) {
        JSONObject wake = snapshot == null ? null : snapshot.optJSONObject("wake");
        if (wake == null) return;
        String mac = wake.optString("mac").toLowerCase(java.util.Locale.ROOT);
        String broadcast = wake.optString("broadcast");
        if (!MAC.matcher(mac).matches() || !PRIVATE_BROADCAST.matcher(broadcast).matches()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (mac.equals(prefs.getString("mac", "")) && broadcast.equals(prefs.getString("broadcast", ""))) return;
        prefs.edit().putString("mac", mac).putString("broadcast", broadcast).apply();
    }

    static boolean known(Context context) {
        return MAC.matcher(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("mac", "")).matches();
    }

    /** Il telefono è su una rete Wi-Fi (o Ethernet): l'unico caso in cui il broadcast può raggiungere il PC. */
    static boolean onLocalNetwork(Context context) {
        return localNetwork(context) != null;
    }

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
        new Thread(() -> {
            int delivered = 0;
            try (DatagramSocket socket = new DatagramSocket()) {
                if (network != null) {
                    try { network.bindSocket(socket); } catch (Exception ignored) { /* resta il routing predefinito */ }
                }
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
