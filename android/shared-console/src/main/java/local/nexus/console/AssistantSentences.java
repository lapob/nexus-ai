package local.nexus.console;

import java.util.function.Consumer;

/** Taglia la risposta in frasi mentre arriva: la prima si dice subito, codice e tabelle si saltano. */
final class AssistantSentences {
    private static final int SHORTEST = 14, LONGEST = 260, ENOUGH = 1_600;

    private final Consumer<String> say;
    private final StringBuilder line = new StringBuilder();
    private boolean code;
    private int said;

    AssistantSentences(Consumer<String> say) { this.say = say; }

    void feed(String token) {
        for (int index = 0; index < token.length(); index++) {
            char next = token.charAt(index);
            if (next == '\n') { flush(); continue; }
            boolean ends = next == ' ' && line.length() >= SHORTEST && stops(line.charAt(line.length() - 1));
            if (ends || line.length() > LONGEST && next == ' ') flush();
            line.append(next);
        }
    }

    void flush() {
        String piece = line.toString().trim();
        line.setLength(0);
        if (piece.startsWith("```")) { code = !code; return; }
        if (code || piece.startsWith("|") || said > ENOUGH) return;
        piece = piece.replaceAll("^(?:#{1,6}|[-*+>])\\s+", "").replaceAll("!?\\[([^\\]]*)\\]\\([^)]*\\)", "$1").replaceAll("\\s*\\[\\d+(?:\\s*,\\s*\\d+)*\\]", "").replaceAll("[*_`#~]+", "").replaceAll("https?://\\S+", "").trim();
        // Solo segni: non c'è nulla da dire.
        if (piece.codePoints().noneMatch(Character::isLetterOrDigit)) return;
        said += piece.length();
        say.accept(piece);
    }

    /** Un punto dopo un numero o una sola lettera non chiude la frase («1.», «p.»). */
    private boolean stops(char last) {
        if (last == '!' || last == '?' || last == '…' || last == ':' || last == ';') return true;
        if (last != '.' || line.length() < 3) return false;
        return Character.isLetter(line.charAt(line.length() - 2)) && Character.isLetter(line.charAt(line.length() - 3)) || line.charAt(line.length() - 2) == ')';
    }
}