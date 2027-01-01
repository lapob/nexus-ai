package local.nexus.console;

import android.content.Context;
import android.content.pm.PackageManager;
import android.net.Network;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.SystemClock;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;

/**
 * Telefono e orologio si accendono insieme. A PC spento non c'è nessuno a fare da tramite: chi manda il segnale lo dice
 * nella rete di casa, chi ha Control davanti mostra la stessa accensione dallo stesso istante, e chi apre dopo lo chiede.
 * L'orologio accanto al telefono non è nella rete di casa: lo chiede direttamente a lui, attraverso il Bluetooth.
 * Il PC, appena pronto, risponde allo stesso modo e si entra senza aspettare il controllo successivo.
 *
 * Il messaggio ({@link WakeWire}) è firmato con un segreto ricevuto dal PC su un collegamento già autenticato e scade da
 * solo. Non dà alcun potere: decide solo che cosa mostrare e quando guardare. Si ascolta soltanto con la schermata d'attesa
 * davanti, o per i pochi minuti di un'accensione ({@link WakeJob}).
 */
final class WakeEcho {
    interface Heard {
        /** Un altro Control sta accendendo il PC da {@code since} (elapsedRealtime). */
        void kindled(long since);
        /** Il PC dice di essere pronto. */
        void awake();
        /** Si è chiesto agli altri: da adesso il silenzio vuol dire che nessuno lo sta accendendo. */
        default void settled() { }
        /** Anche l'altro sa dell'accensione in corso. */
        default void shared() { }
    }

    private static final long REPEAT_MS = 1_800L, AGAIN_MS = 900L, KNOCK_MS = 2_500L;
    /** Quanto si aspetta la prima risposta, nella rete di casa e attraverso il telefono. */
    private static final long HOME_WAIT_MS = 600L, RELAYED_WAIT_MS = 2_600L;
    /** Due accensioni quasi insieme sono la stessa: vale la prima. */
    private static final long SAME_MS = 1_500L;
    /** Uno solo alla volta: la schermata aperta prende il posto dell'ascolto lasciato in sottofondo. */
    private static WakeEcho active;

    private final Context context;
    private final Handler main;
    private final Heard heard;
    private final Runnable repeat = this::repeat, again = this::ask, settle = this::settle;
    private Ear ear;
    private Knock knock;
    private boolean opened, settled;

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
        /** Solo sul telefono: qui bussa l'orologio che passa da lui. */
        ServerSocket door;

        Ear(Network network, DatagramSocket socket, WifiManager.MulticastLock lock, byte[] secret, InetAddress everyone) {
            this.network = network;
            this.socket = socket;
            this.lock = lock;
            this.secret = secret;
            this.everyone = everyone;
        }

        void close() {
            socket.close();
            if (door != null) try { door.close(); } catch (IOException closed) { /* già chiusa */ }
            if (lock != null && lock.isHeld()) lock.release();
        }
    }

    /** Ascolta sulla rete di casa e attraverso il telefono; se la rete è cambiata si sposta. Si può chiamare a ogni disegno. */
    void open() {
        byte[] secret = HomeLink.echo(context);
        if (secret == null) { close(); settled = true; return; }
        if (active != this) {
            if (active != null) active.close();
            active = this;
        }
        boolean first = !opened;
        opened = true;
        listenAtHome(secret);
        boolean relayed = !HomeLink.phones(context).isEmpty() && LinkRoute.throughPhone(context) != null;
        if (relayed && knock == null) { knock = new Knock(secret); knock.start(); }
        else if (!relayed && knock != null) { knock.leave(); knock = null; }
        if (!first) return;
        settled = ear == null && knock == null;
        if (!settled) main.postDelayed(settle, knock != null ? RELAYED_WAIT_MS : HOME_WAIT_MS);
    }

    private void listenAtHome(byte[] secret) {
        Network network = WakeOnLan.homeNetwork(context);
        if (ear != null && ear.network.equals(network) && !ear.socket.isClosed()) return;
        if (ear != null) ear.close();
        ear = null;
        if (network == null) return;
        try {
            DatagramSocket socket = new DatagramSocket(null);
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(WakeWire.PORT));
            socket.setBroadcast(true);
            // Con una VPN attiva il sistema può vietarlo: la rotta di casa resta comunque quella giusta.
            try { network.bindSocket(socket); } catch (IOException forbidden) { /* si prosegue senza legarsi */ }
            WifiManager wifi = context.getApplicationContext().getSystemService(WifiManager.class);
            WifiManager.MulticastLock lock = wifi == null ? null : wifi.createMulticastLock("nexus-echo");
            if (lock != null) { lock.setReferenceCounted(false); lock.acquire(); }
            Ear next = ear = new Ear(network, socket, lock, secret, InetAddress.getByName(WakeOnLan.homeBroadcast(context)));
            start("nexus-echo", () -> listen(next));
            if (!context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_WATCH)) attend(next);
        } catch (IOException busy) { return; }
        ask();
        main.postDelayed(again, AGAIN_MS);
        tell();
    }

    void close() {
        main.removeCallbacks(repeat);
        main.removeCallbacks(again);
        main.removeCallbacks(settle);
        if (ear != null) ear.close();
        if (knock != null) knock.leave();
        ear = null;
        knock = null;
        opened = settled = false;
        if (active == this) active = null;
    }

    /** Vero quando si è già chiesto: prima non si propone di accendere, perché forse qualcuno lo sta già facendo. */
    boolean settled() { return settled; }

    private void settle() {
        main.removeCallbacks(settle);
        if (settled || !opened) return;
        settled = true;
        heard.settled();
    }

    private void ask() { if (ear != null && WakeMemory.since(context) == 0L) say(ear, WakeWire.ASK, 0L, null); }

    /** L'accensione è partita da qui: lo si ripete finché dura, perché l'altro può arrivare in qualsiasi momento. */
    void tell() {
        main.removeCallbacks(repeat);
        if (knock != null) knock.interrupt();
        repeat();
    }

    private void repeat() {
        long since = WakeMemory.since(context);
        if (ear == null || since == 0L) return;
        say(ear, WakeWire.WAKING, SystemClock.elapsedRealtime() - since, null);
        main.postDelayed(repeat, REPEAT_MS);
    }

    private static void start(String name, Runnable work) {
        Thread thread = new Thread(work, name);
        thread.setDaemon(true);
        thread.start();
    }

    /** A tutta la casa e, se si conosce, direttamente all'altro: il Wi-Fi consegna meglio ciò che ha un destinatario. */
    private static void say(Ear ear, byte kind, long age, InetAddress only) {
        start("nexus-echo-say", () -> {
            for (InetAddress target : only != null ? new InetAddress[] { only } : new InetAddress[] { ear.everyone, ear.peer }) {
                if (target == null) continue;
                try {
                    byte[] packet = WakeWire.seal(ear.secret, kind, age);
                    ear.socket.send(new DatagramPacket(packet, packet.length, target, WakeWire.PORT));
                } catch (IOException | RuntimeException unreachable) { /* si ripete */ }
            }
        });
    }

    private void listen(Ear mine) {
        byte[] buffer = new byte[WakeWire.SIZE + 1];
        while (!mine.socket.isClosed()) {
            DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
            try {
                mine.socket.receive(packet);
                WakeWire.Word word = WakeWire.read(mine.secret, buffer, packet.getLength(), SystemClock.elapsedRealtime());
                InetAddress from = packet.getAddress();
                if (word != null) main.post(() -> receive(mine, word, from));
            } catch (IOException closed) { /* chiuso, o un pacchetto rovinato */ }
        }
    }

    private void receive(Ear mine, WakeWire.Word word, InetAddress from) {
        if (mine != ear) return;
        if (word.kind == WakeWire.AWAKE) { heard.awake(); return; }
        // Il proprio messaggio torna indietro, anche da un'altra scheda o dalla VPN: non è l'altro dispositivo.
        if (own(from)) return;
        mine.peer = from;
        long since = WakeMemory.since(context);
        if (word.kind == WakeWire.WAKING) learn(word.since);
        else if (word.kind == WakeWire.ASK && since > 0L) say(mine, WakeWire.WAKING, SystemClock.elapsedRealtime() - since, from);
    }

    private static boolean own(InetAddress address) {
        try { return NetworkInterface.getByInetAddress(address) != null; } catch (IOException unknown) { return false; }
    }

    /** Un'accensione detta da un altro: vale quella partita prima, così i due anelli coincidono. */
    private void learn(long since) {
        if (SystemClock.elapsedRealtime() - since >= WakeMemory.WINDOW_MS) return;
        long own = WakeMemory.since(context);
        if (own != 0L && since >= own - SAME_MS) { heard.shared(); return; }
        WakeMemory.begin(context, since);
        settled = true;
        heard.kindled(since);
    }

    // #region L'orologio attraverso il telefono

    private void attend(Ear mine) {
        try {
            ServerSocket door = new ServerSocket();
            door.setReuseAddress(true);
            door.bind(new InetSocketAddress(WakeWire.PORT), 4);
            mine.door = door;
            start("nexus-echo-door", () -> WakeWire.attend(door, mine.secret, SystemClock::elapsedRealtime, word -> {
                if (word.kind == WakeWire.WAKING) main.post(() -> { if (mine == ear) learn(word.since); });
                long own = WakeMemory.since(context);
                if (own > 0L) return own;
                return word.kind == WakeWire.WAKING ? word.since : WakeOnLan.place(context, () -> { }) == WakeOnLan.SAME_LAN ? -1L : 0L;
            }));
        } catch (IOException busy) { /* resta la rete di casa */ }
    }

    /** Bussa al telefono finché la schermata è davanti: dice la propria accensione, o chiede se ce n'è una. */
    private final class Knock extends Thread {
        private final byte[] secret;
        private volatile boolean over;
        private String last = "";

        Knock(byte[] secret) {
            super("nexus-echo-knock");
            this.secret = secret;
            setDaemon(true);
        }

        void leave() { over = true; interrupt(); }

        @Override public void run() {
            while (!over) {
                WakeWire.Word word = call();
                main.post(() -> {
                    if (over) return;
                    if (word != null && word.kind == WakeWire.WAKING) learn(word.since);
                    if (word != null && word.kind != WakeWire.ASK) WakeOnLan.vouched();
                    settle();
                });
                try { sleep(KNOCK_MS); } catch (InterruptedException sooner) { /* c'è qualcosa da dire adesso, o si chiude */ }
            }
        }

        private WakeWire.Word call() {
            Network phone = LinkRoute.throughPhone(context);
            java.util.List<String> addresses = HomeLink.phones(context);
            if (addresses.remove(last)) addresses.add(0, last);
            for (String address : addresses) {
                if (phone == null || over) return null;
                try (Socket socket = phone.getSocketFactory().createSocket()) {
                    WakeWire.Word word = WakeWire.call(socket, new InetSocketAddress(address, WakeWire.PORT), secret, WakeMemory.since(context), SystemClock::elapsedRealtime);
                    last = address;
                    return word;
                } catch (IOException silent) { /* Control sul telefono non sta aspettando il PC */ }
            }
            return null;
        }
    }

    // #endregion
}