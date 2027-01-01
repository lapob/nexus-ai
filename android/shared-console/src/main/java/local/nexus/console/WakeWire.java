package local.nexus.console;

import java.io.DataInputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.function.Function;
import java.util.function.LongSupplier;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Il messaggio con cui i dispositivi di casa si accendono insieme ({@link WakeEcho}): tipo, ora ed età, firmati. È lo stesso
 * del PC (home-echo.js). Nella rete di casa si dice a tutti; dall'orologio in Bluetooth si chiede al telefono, che risponde.
 */
final class WakeWire {
    static final int PORT = 32_149;
    static final byte ASK = 0, WAKING = 1, AWAKE = 2, HOME = 3;
    static final int SIZE = 33;
    private static final byte[] MAGIC = { 'N', 'X', 'E', '1' };
    private static final int BODY = 17, CONNECT_MS = 2_200, ANSWER_MS = 2_000, GUESTS = 4;
    /** Gli orologi dei due dispositivi possono non coincidere al secondo. */
    private static final long FRESH_MS = 120_000L;

    private WakeWire() { }

    /** Un messaggio capito: che cosa dice e da quando, sull'orologio di chi ascolta. */
    static final class Word {
        final byte kind;
        final long since;

        Word(byte kind, long since) { this.kind = kind; this.since = since; }
    }

    static byte[] seal(byte[] secret, byte kind, long age) throws IOException {
        ByteBuffer packet = ByteBuffer.allocate(SIZE).put(MAGIC).put(kind).putLong(System.currentTimeMillis()).putInt((int) Math.max(0L, age));
        return packet.put(sign(secret, packet.array())).array();
    }

    /** Null se non è firmato da chi conosce il segreto, o se è vecchio. */
    static Word read(byte[] secret, byte[] data, int length, long now) throws IOException {
        if (length != SIZE || !Arrays.equals(Arrays.copyOf(data, MAGIC.length), MAGIC)) return null;
        if (!MessageDigest.isEqual(sign(secret, data), Arrays.copyOfRange(data, BODY, SIZE))) return null;
        ByteBuffer body = ByteBuffer.wrap(data, MAGIC.length, BODY - MAGIC.length);
        byte kind = body.get();
        long at = body.getLong(), age = body.getInt() & 0xffffffffL;
        return Math.abs(System.currentTimeMillis() - at) > FRESH_MS ? null : new Word(kind, now - age);
    }

    /**
     * Il telefono risponde a chi bussa: {@code answer} dà l'inizio dell'accensione in corso, 0 se non ce n'è una, negativo se
     * non ce n'è una ma lui è nella rete del PC. Chi non firma non ottiene nulla.
     */
    static void attend(ServerSocket door, byte[] secret, LongSupplier clock, Function<Word, Long> answer) {
        // Pochi alla volta, ognuno per conto suo: chi bussa e poi tace non fa aspettare l'orologio.
        ExecutorService guests = Executors.newFixedThreadPool(GUESTS);
        Semaphore room = new Semaphore(GUESTS);
        try {
            while (!door.isClosed()) {
                Socket guest = door.accept();
                if (!room.tryAcquire()) { guest.close(); continue; }
                guests.execute(() -> {
                    try (Socket mine = guest) { reply(mine, secret, clock, answer); }
                    catch (IOException gone) { /* se ne è andato */ }
                    finally { room.release(); }
                });
            }
        } catch (IOException closed) { /* si chiude */ }
        finally { guests.shutdownNow(); }
    }

    private static void reply(Socket guest, byte[] secret, LongSupplier clock, Function<Word, Long> answer) throws IOException {
        guest.setSoTimeout(ANSWER_MS);
        Word heard = receive(guest, secret, clock);
        if (heard == null) return;
        long since = answer.apply(heard);
        guest.getOutputStream().write(seal(secret, since > 0L ? WAKING : since < 0L ? HOME : ASK, since > 0L ? clock.getAsLong() - since : 0L));
    }

    /** L'orologio lo dice al telefono e sente che cosa sa lui. */
    static Word call(Socket socket, InetSocketAddress phone, byte[] secret, long since, LongSupplier clock) throws IOException {
        socket.connect(phone, CONNECT_MS);
        socket.setSoTimeout(ANSWER_MS);
        socket.getOutputStream().write(seal(secret, since > 0L ? WAKING : ASK, since > 0L ? clock.getAsLong() - since : 0L));
        return receive(socket, secret, clock);
    }

    private static Word receive(Socket socket, byte[] secret, LongSupplier clock) throws IOException {
        byte[] data = new byte[SIZE];
        new DataInputStream(socket.getInputStream()).readFully(data);
        return read(secret, data, SIZE, clock.getAsLong());
    }

    private static byte[] sign(byte[] secret, byte[] packet) throws IOException {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            mac.update(packet, 0, BODY);
            return Arrays.copyOf(mac.doFinal(), SIZE - BODY);
        } catch (java.security.GeneralSecurityException missing) { throw new IOException(missing); }
    }
}