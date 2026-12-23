package local.nexus.console;

import android.net.Network;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Passaggio interno all'app verso il PC, quando la rete scelta da Android non ci arriva o non ne conosce il nome. Le
 * richieste HTTPS restano quelle di sempre: qui passano solo byte già cifrati, il certificato del PC si controlla per
 * intero dall'altra parte e nessun'altra destinazione è ammessa.
 */
final class LinkTunnel {
    interface Road { Socket to(String host) throws IOException; }

    private final Road road;
    private final ExecutorService workers = Executors.newCachedThreadPool(task -> {
        Thread thread = new Thread(task, "nexus-tunnel");
        thread.setDaemon(true);
        return thread;
    });
    private ServerSocket door;
    private volatile String host = "";

    LinkTunnel(Road road) { this.road = road; }

    /** Il passaggio per {@code wanted}, aperto al primo uso: solo sul dispositivo stesso. */
    synchronized Proxy proxy(String wanted) throws IOException {
        host = wanted;
        if (door == null || door.isClosed()) {
            ServerSocket next = new ServerSocket(0, 16, InetAddress.getLoopbackAddress());
            door = next;
            workers.execute(() -> { while (!next.isClosed()) { try { Socket client = next.accept(); workers.execute(() -> serve(client)); } catch (IOException ended) { return; } } });
        }
        return new Proxy(Proxy.Type.HTTP, new InetSocketAddress(InetAddress.getLoopbackAddress(), door.getLocalPort()));
    }

    private void serve(Socket client) {
        try (Socket inside = client) {
            inside.setSoTimeout(5_000);
            inside.setTcpNoDelay(true);
            String request = head(inside.getInputStream());
            String target = host;
            if (target.isEmpty() || !request.startsWith("CONNECT " + target + ":443 ")) { answer(inside, "403 Forbidden"); return; }
            Socket outside;
            try { outside = road.to(target); } catch (IOException unreachable) { answer(inside, "502 Bad Gateway"); return; }
            try (Socket upstream = outside) {
                answer(inside, "200 OK");
                inside.setSoTimeout(0);
                workers.execute(() -> pump(inside, upstream));
                pump(upstream, inside);
            }
        } catch (IOException | java.util.concurrent.RejectedExecutionException closed) { /* la richiesta riprova da sé */ }
    }

    private static void pump(Socket from, Socket to) {
        byte[] block = new byte[16_384];
        try {
            InputStream input = from.getInputStream();
            OutputStream output = to.getOutputStream();
            for (int size; (size = input.read(block)) > 0; ) output.write(block, 0, size);
        } catch (IOException ended) { /* una delle due parti ha chiuso */ }
        try { from.close(); } catch (IOException ignored) { }
        try { to.close(); } catch (IOException ignored) { }
    }

    private static String head(InputStream input) throws IOException {
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        int tail = 0;
        while (text.size() < 4_096) {
            int next = input.read();
            if (next < 0) break;
            text.write(next);
            tail = (tail << 8) | next;
            if (tail == 0x0d0a0d0a) break;
        }
        return text.toString("ISO-8859-1");
    }

    private static void answer(Socket client, String status) throws IOException {
        client.getOutputStream().write(("HTTP/1.1 " + status + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        client.getOutputStream().flush();
    }

    // #region Nome del PC

    /**
     * Indirizzo IPv4 di {@code name} chiesto a un DNS preciso, da una rete precisa. I nomi della rete privata li conosce
     * solo il DNS di Tailscale: l'orologio ci arriva attraverso il telefono, ma Android non lo interroga da sé.
     */
    static String lookup(Network network, String server, String name) throws IOException {
        ByteArrayOutputStream question = new ByteArrayOutputStream();
        DataOutputStream out = new DataOutputStream(question);
        int id = new java.security.SecureRandom().nextInt(0x10000);
        out.writeShort(id);
        out.writeShort(0x0100);
        out.writeShort(1);
        out.writeShort(0);
        out.writeInt(0);
        for (String label : name.split("\\.")) {
            byte[] text = label.getBytes(StandardCharsets.US_ASCII);
            out.writeByte(text.length);
            out.write(text);
        }
        out.writeByte(0);
        out.writeShort(1);
        out.writeShort(1);
        try (Socket socket = network.getSocketFactory().createSocket()) {
            socket.connect(new InetSocketAddress(server, 53), 4_000);
            socket.setSoTimeout(4_000);
            DataOutputStream send = new DataOutputStream(socket.getOutputStream());
            send.writeShort(question.size());
            question.writeTo(send);
            send.flush();
            DataInputStream input = new DataInputStream(socket.getInputStream());
            byte[] reply = new byte[Math.min(4_096, input.readUnsignedShort())];
            input.readFully(reply);
            return firstAddress(reply, id);
        }
    }

    /** Primo record A di una risposta DNS; vuoto se non c'è o se la risposta non è a questa domanda. */
    static String firstAddress(byte[] reply, int id) {
        if (reply.length < 12 || word(reply, 0) != id || (reply[3] & 15) != 0) return "";
        int at = 12;
        for (int left = word(reply, 4); left > 0; left--) at = skipName(reply, at) + 4;
        for (int left = word(reply, 6); left > 0; left--) {
            at = skipName(reply, at);
            if (at + 10 > reply.length) return "";
            int type = word(reply, at), size = word(reply, at + 8);
            at += 10;
            if (at + size > reply.length) return "";
            if (type == 1 && size == 4) return (reply[at] & 255) + "." + (reply[at + 1] & 255) + "." + (reply[at + 2] & 255) + "." + (reply[at + 3] & 255);
            at += size;
        }
        return "";
    }

    private static int skipName(byte[] data, int at) {
        while (at < data.length) {
            int size = data[at] & 255;
            if (size >= 0xc0) return at + 2;
            at += 1 + size;
            if (size == 0) return at;
        }
        return data.length;
    }

    private static int word(byte[] data, int at) { return at + 1 < data.length ? ((data[at] & 255) << 8) | (data[at + 1] & 255) : 0; }

    // #endregion
}
