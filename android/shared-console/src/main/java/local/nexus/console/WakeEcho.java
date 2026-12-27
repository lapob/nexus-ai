package local.nexus.console;

import android.content.Context;
import android.net.Network;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.SystemClock;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.util.Arrays;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Telefono e orologio si accendono insieme. A PC spento non c'è nessuno a fare da tramite: chi manda il segnale lo dice
 * nella rete di casa, chi ha Control davanti mostra la stessa accensione dallo stesso istante, e chi apre dopo lo chiede.
 * Il PC, appena pronto, risponde allo stesso modo e si entra senza aspettare il controllo successivo.
 *
 * Il messaggio è firmato con un segreto ricevuto dal PC su un collegamento già autenticato e scade da solo. Non dà alcun
 * potere: decide solo che cosa mostrare e quando guardare. Si ascolta soltanto con la schermata d'attesa davanti.
 */
final class WakeEcho {
    interface Heard {
        /** Un altro Control sta accendendo il PC da {@code since} (elapsedRealtime). */
        void kindled(long since);
        /** Il PC dice di essere pronto. */
        void awake();
        /** Quando è partita l'accensione da qui (elapsedRealtime), 0 se nessuna. */
        long since();
    }

    static final int PORT = 32_149;
    private static final byte ASK = 0, WAKING = 1, AWAKE = 2;
    private static final byte[] MAGIC = { 'N', 'X', 'E', '1' };
    private static final int BODY = 17, SIZE = 33;
    /** Gli orologi dei due dispositivi possono non coincidere al secondo. */
    private static final long FRESH_MS = 120_000L, REPEAT_MS = 1_800L, AGAIN_MS = 900L;

    private final Context context;
    private final Handler main;
    private final Heard heard;
    private final Runnable repeat = this::repeat;
    private Ear ear;

    WakeEcho(Context context, Handler main, Heard heard) {
        this.context = context;
        this.main = main;
        this.heard = heard;
    }

    /** Un ascolto aperto: rete, porta e l'altro dispositivo, se ha già parlato. */
    private static final class Ear {
        final Network network;
        final DatagramSocket socket;
        final WifiManager.MulticastLock lock;
        final byte[] secret;
        final InetAddress everyone;
        volatile InetAddress peer;

        Ear(Network network, DatagramSocket socket, WifiManager.MulticastLock lock, byte[] secret, InetAddress everyone) {
            this.network = network;
            this.socket = socket;
            this.lock = lock;
            this.secret = secret;
            this.everyone = everyone;
        }

        void close() {
            socket.close();
            if (lock != null && lock.isHeld()) lock.release();
        }
    }

    /** Ascolta sulla rete di casa; se la rete è cambiata si sposta, se non c'è smette. Si può chiamare a ogni disegno. */
    void open() {
        byte[] secret = HomeLink.echo(context);
        Network network = secret == null ? null : WakeOnLan.homeNetwork(context);
        if (network == null) { close(); return; }
        if (ear != null && network.equals(ear.network) && !ear.socket.isClosed()) return;
        close();
        try {
            DatagramSocket socket = new DatagramSocket(null);
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(PORT));
            socket.setBroadcast(true);
            // Con una VPN attiva il sistema può vietarlo: la rotta di casa resta comunque quella giusta.
            try { network.bindSocket(socket); } catch (IOException forbidden) { /* si prosegue senza legarsi */ }
            WifiManager wifi = context.getApplicationContext().getSystemService(WifiManager.class);
            WifiManager.MulticastLock lock = wifi == null ? null : wifi.createMulticastLock("nexus-echo");
            if (lock != null) { lock.setReferenceCounted(false); lock.acquire(); }
            Ear next = ear = new Ear(network, socket, lock, secret, InetAddress.getByName(WakeOnLan.homeBroadcast(context)));
            Thread listener = new Thread(() -> listen(next), "nexus-echo");
            listener.setDaemon(true);
            listener.start();
        } catch (IOException busy) { ear = null; return; }
        ask();
        main.postDelayed(this::ask, AGAIN_MS);
        tell();
    }

    void close() {
        main.removeCallbacks(repeat);
        if (ear != null) ear.close();
        ear = null;
    }

    private void ask() { if (ear != null && heard.since() == 0L) say(ear, ASK, 0L, null); }

    /** L'accensione è partita da qui: lo si ripete finché dura, perché l'altro può arrivare in qualsiasi momento. */
    void tell() {
        main.removeCallbacks(repeat);
        repeat();
    }

    private void repeat() {
        long since = heard.since();
        if (ear == null || since == 0L) return;
        say(ear, WAKING, SystemClock.elapsedRealtime() - since, null);
        main.postDelayed(repeat, REPEAT_MS);
    }

    /** A tutta la casa e, se si conosce, direttamente all'altro: il Wi-Fi consegna meglio ciò che ha un destinatario. */
    private static void say(Ear ear, byte kind, long age, InetAddress only) {
        new Thread(() -> {
            byte[] packet = seal(ear.secret, kind, System.currentTimeMillis(), age);
            for (InetAddress target : only != null ? new InetAddress[] { only } : new InetAddress[] { ear.everyone, ear.peer }) {
                if (target == null || packet == null) continue;
                try { ear.socket.send(new DatagramPacket(packet, packet.length, target, PORT)); } catch (IOException | RuntimeException unreachable) { /* si ripete */ }
            }
        }, "nexus-echo-say").start();
    }

    private void listen(Ear mine) {
        byte[] buffer = new byte[SIZE + 1];
        while (!mine.socket.isClosed()) {
            DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
            try { mine.socket.receive(packet); } catch (IOException closed) { return; }
            byte[] data = Arrays.copyOf(packet.getData(), packet.getLength());
            byte[] known = data.length == SIZE && Arrays.equals(Arrays.copyOf(data, MAGIC.length), MAGIC) ? sign(mine.secret, data) : null;
            if (known == null || !MessageDigest.isEqual(known, Arrays.copyOfRange(data, BODY, SIZE))) continue;
            ByteBuffer body = ByteBuffer.wrap(data, MAGIC.length, BODY - MAGIC.length);
            byte kind = body.get();
            long at = body.getLong(), age = body.getInt() & 0xffffffffL, now = SystemClock.elapsedRealtime();
            if (Math.abs(System.currentTimeMillis() - at) > FRESH_MS) continue;
            InetAddress from = packet.getAddress();
            main.post(() -> receive(mine, kind, now - age, from));
        }
    }

    private void receive(Ear mine, byte kind, long since, InetAddress from) {
        if (mine != ear) return;
        if (kind == AWAKE) { heard.awake(); return; }
        // Il proprio messaggio torna indietro: non è l'altro dispositivo.
        if (WakeOnLan.owns(context, mine.network, from)) return;
        mine.peer = from;
        if (kind == WAKING) { if (heard.since() == 0L) heard.kindled(since); }
        else if (kind == ASK && heard.since() > 0L) say(mine, WAKING, SystemClock.elapsedRealtime() - heard.since(), from);
    }

    private static byte[] seal(byte[] secret, byte kind, long at, long age) {
        ByteBuffer packet = ByteBuffer.allocate(SIZE).put(MAGIC).put(kind).putLong(at).putInt((int) Math.max(0L, age));
        byte[] signature = sign(secret, packet.array());
        return signature == null ? null : packet.put(signature).array();
    }

    private static byte[] sign(byte[] secret, byte[] packet) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            mac.update(packet, 0, BODY);
            return Arrays.copyOf(mac.doFinal(), SIZE - BODY);
        } catch (java.security.GeneralSecurityException missing) { return null; }
    }
}
