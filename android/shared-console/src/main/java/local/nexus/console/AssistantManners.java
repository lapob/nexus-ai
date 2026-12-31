package local.nexus.console;

import java.util.regex.Pattern;

/** Le buone maniere di chi parla e ascolta insieme: quando l'altro ha finito, quando annuisce e quando vuole la parola. */
final class AssistantManners {
    /** Detto sopra la sua voce: basta parlare, non basta l’assistente. */
    private static final Pattern HUSH = Pattern.compile("^(?:(?:ok(?:ay)?|no|nexus(?: ?nxs)?)[\\s,]+)?(?:basta(?: così)?|stop|ferm(?:o|ati)|aspetta|zitto|silenzio|un attimo|ho capito)[\\s.!]*$");
    /** Chi ascolta annuisce: l’assistente non si ferma. */
    private static final Pattern NODS = Pattern.compile("^(?:(?:m+h*m*|u+h+|a+h+|e+h+|o+h+|ok(?:ay)?|s[iì]|certo|capito|esatto|giusto|vero|davvero|bello|bene|va bene|perfetto|wow|interessante|chiaro)[\\s,.!…]*)+$");
    /** Una frase che finisce così continua: «ricordami di…». */
    private static final Pattern HANGS = Pattern.compile("(?:^|.*[\\s'’])(?:e|ed|o|oppure|ma|però|che|di|a|ad|da|in|con|su|per|tra|fra|il|lo|gli|un|uno|una|i|la|le|del|dello|della|dei|degli|delle|al|allo|alla|ai|agli|alle|dal|dallo|dalla|dai|dagli|dalle|nel|nello|nella|nei|negli|nelle|sul|sullo|sulla|sui|sugli|sulle|mi|ti|ci|si|se|non|più|molto|questo|questa|quello|quella|vorrei|voglio|volevo|puoi|potresti|devo|dovrei|sto|quindi|allora|cioè|tipo|ehm|poi|perché|mentre|quando|anche|apri|chiudi|avvia|metti|cerca|ricordami|spiegami|dimmi)[\\s,.…]*$");

    /** Un pensiero appena aperto aspetta la sua conclusione: «se domani piove…». */
    private static final Pattern OPENS = Pattern.compile("^(?:e |ma |allora )?(?:se|siccome|visto che|dato che|mentre|appena|ogni volta che)\\s[^,?]*$");
    /** Risposte che sono già tutto. */
    private static final Pattern WHOLE = Pattern.compile("^(?:s[iì]|no|ok(?:ay)?|certo|grazie|va bene|esatto|perfetto|basta(?: così)?|stop|annulla|conferma|procedi|vai)(?:[\\s,]+(?:grazie|pure|dai|così|va bene|certo))?[\\s.!]*$");
    private static final int WHOLE_MS = 420, ENDS_MS = 540, HANGS_MS = 1_800, THINKS_MS = 2_400;

    private AssistantManners() { }

    static boolean hushes(String plain) { return HUSH.matcher(plain).matches(); }

    static boolean nods(String plain) { return NODS.matcher(plain).matches(); }

    /** Quanto silenzio basta per rispondere, come fa una persona: subito a un sì, con calma a chi sta ancora pensando. */
    static int patience(String heard) {
        String plain = heard.trim().toLowerCase(java.util.Locale.ITALIAN);
        if (plain.endsWith("?") || WHOLE.matcher(plain).matches()) return WHOLE_MS;
        if (plain.endsWith("…") || plain.endsWith("...") || plain.matches(".*\\b(?:ehm+|eh|uhm+|mah|allora|dunque|cioè)[\\s,.]*$")) return THINKS_MS;
        if (plain.isEmpty() || plain.endsWith(",") || plain.endsWith("'") || plain.endsWith("’")) return HANGS_MS;
        return HANGS.matcher(plain).matches() || OPENS.matcher(plain).matches() ? HANGS_MS : ENDS_MS;
    }
}