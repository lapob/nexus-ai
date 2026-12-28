package local.nexus.console;

import java.util.ArrayList;
import java.util.List;

/** Le parole sotto al nucleo: una frase lunga passa a pezzi, al ritmo della voce. */
final class AssistantWords {
    private AssistantWords() { }

    /** Pezzi di lunghezza simile, mai a metà di una parola. */
    static List<String> pieces(String text, int room) {
        List<String> pieces = new ArrayList<>();
        String rest = text.trim().replaceAll("\\s+", " ");
        int count = Math.max(1, (rest.length() + room - 1) / room);
        while (!rest.isEmpty()) {
            int goal = count <= 1 ? rest.length() : Math.min(room, rest.length() / count + 6);
            if (rest.length() <= Math.min(room, goal + 4) || count <= 1 && rest.length() <= room) { pieces.add(rest); break; }
            int cut = rest.lastIndexOf(' ', Math.min(goal, room));
            if (cut <= 0) cut = Math.min(room, rest.length());
            pieces.add(rest.substring(0, cut).trim());
            rest = rest.substring(cut).trim();
            count--;
        }
        return pieces;
    }

    /** Il pezzo che si sta dicendo quando la voce è arrivata a {@code progress}, tra 0 e 1. */
    static String at(List<String> pieces, float progress) {
        int total = 0;
        for (String piece : pieces) total += piece.length() + 1;
        float reached = Math.max(0f, Math.min(.999f, progress)) * total;
        for (String piece : pieces) { reached -= piece.length() + 1; if (reached < 0f) return piece; }
        return pieces.isEmpty() ? "" : pieces.get(pieces.size() - 1);
    }

    /** L'inizio di ciò che si è detto, se non ci sta tutto. */
    static String start(String text, int room) {
        List<String> pieces = pieces(text, room);
        return pieces.size() <= 1 ? text.trim() : pieces.get(0) + "…";
    }
}