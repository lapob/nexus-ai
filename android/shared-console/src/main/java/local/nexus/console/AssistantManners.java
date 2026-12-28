package local.nexus.console;

import java.util.regex.Pattern;

/** Le buone maniere di chi parla e ascolta insieme: quando l'altro ha finito, quando annuisce e quando vuole la parola. */
final class AssistantManners {
    /** Detto sopra la sua voce: basta parlare, non basta l’assistente. */
    private static final Pattern HUSH = Pattern.compile("^(?:(?:ok(?:ay)?|no|assistant)[\\s,]+)?(?:basta(?: così)?|stop|ferm(?:o|ati)|aspetta|zitto|silenzio|un attimo|ho capito)[\\s.!]*$");
    /** Chi ascolta annuisce: l’assistente non si ferma. */
    private static final Pattern NODS = Pattern.compile("^(?:(?:m+h*m*|u+h+|a+h+|e+h+|o+h+|ok(?:ay)?|s[iì]|certo|capito|esatto|giusto|vero|davvero|bello|bene|va bene|perfetto|wow|interessante|chiaro)[\\s,.!…]*)+$");
    /** Una frase che finisce così continua: «ricordami di…». */
    private static final Pattern HANGS = Pattern.compile("(?:^|.*[\\s'’])(?:e|ed|o|oppure|ma|però|che|di|a|ad|da|in|con|su|per|tra|fra|il|lo|gli|un|uno|una|del|dello|della|dei|degli|delle|al|allo|alla|ai|agli|alle|dal|dalla|nel|nella|sul|sulla|mi|se|quindi|allora|cioè|tipo|ehm|poi|perché|mentre|quando|anche|apri|chiudi|avvia|metti|cerca|ricordami|spiegami|dimmi)[\\s,.…]*$");

    private AssistantManners() { }

    static boolean hushes(String plain) { return HUSH.matcher(plain).matches(); }

    static boolean nods(String plain) { return NODS.matcher(plain).matches(); }

    /** La frase sta in piedi da sola: non serve aspettare oltre. */
    static boolean complete(String heard) {
        String plain = heard.trim().toLowerCase(java.util.Locale.ITALIAN);
        if (plain.isEmpty() || plain.endsWith(",") || plain.endsWith("…") || plain.endsWith("...")) return false;
        return plain.endsWith("?") || !HANGS.matcher(plain).matches();
    }
}