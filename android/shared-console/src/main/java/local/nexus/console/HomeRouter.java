package local.nexus.console;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Il segno del router: l'identificativo con cui si presenta agli apparecchi di casa, diverso in ogni esemplare. È la stessa
 * domanda che fa il PC (wake-target.js): non esce dalla rete, non chiede permessi e il router risponde anche a PC spento.
 */
final class HomeRouter {
    private static final byte[] SEARCH = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: upnp:rootdevice\r\n\r\n")
        .getBytes(StandardCharsets.US_ASCII);
    private static final Pattern NAME = Pattern.compile("^USN:\\s*uuid:([0-9a-f-]{32,40})", Pattern.CASE_INSENSITIVE | Pattern.MULTILINE);
    private static final int ROUNDS = 3, ROUND_MS = 700;

    private HomeRouter() { }

    /** Vuoto se il gateway non si presenta. Da non chiamare sul thread principale. */
    static String sign(DatagramSocket socket, String gateway) throws IOException {
        byte[] buffer = new byte[2_048];
        InetAddress everyone = InetAddress.getByName("239.255.255.250");
        for (int round = 0; round < ROUNDS; round++) {
            socket.send(new DatagramPacket(SEARCH, SEARCH.length, everyone, 1900));
            long end = System.nanoTime() + ROUND_MS * 1_000_000L;
            for (long left = ROUND_MS; left > 0L; left = (end - System.nanoTime()) / 1_000_000L) {
                DatagramPacket answer = new DatagramPacket(buffer, buffer.length);
                socket.setSoTimeout((int) left);
                try { socket.receive(answer); } catch (SocketTimeoutException silent) { break; }
                if (!gateway.equals(answer.getAddress().getHostAddress())) continue;
                String found = signIn(new String(buffer, 0, answer.getLength(), StandardCharsets.ISO_8859_1));
                if (!found.isEmpty()) return found;
            }
        }
        return "";
    }

    static String signIn(String answer) {
        Matcher name = NAME.matcher(answer);
        if (!name.find()) return "";
        try {
            StringBuilder hex = new StringBuilder();
            for (byte part : MessageDigest.getInstance("SHA-256").digest(name.group(1).toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII)))
                hex.append(String.format(Locale.ROOT, "%02x", part));
            return hex.toString();
        } catch (java.security.NoSuchAlgorithmException missing) { return ""; }
    }
}
