package local.nexus.console;

/**
 * Mentre lavora non lascia nel silenzio: se la cosa è breve tace, se si allunga dice che cosa sta facendo, e se è lunga davvero
 * si fa risentire ogni tanto. Dice sempre il lavoro vero, quando lo conosce.
 */
final class AssistantCompany {
    /** Silenzio dopo il quale si dice un lavoro nuovo, si ammette che serve tempo, si torna a farsi vivi. */
    static final long NEWS_MS = 1_400L, THINKS_MS = 3_200L, STILL_MS = 8_000L, LONG_MS = 14_000L;
    private static final String[] STILL = { "Ci sto ancora lavorando.", "Ci vuole un po’, sono sempre qui.", "Non ho finito, continuo." };

    private String doing = "", said = "";
    private int lines;

    void begin() { doing = said = ""; lines = 0; }

    void doing(String work) { doing = work; }

    /** Che cosa dire dopo questo silenzio; vuoto se va bene tacere. */
    String line(long quiet) {
        boolean news = !doing.isEmpty() && !doing.equals(said);
        if (quiet < (news ? NEWS_MS : lines == 0 ? THINKS_MS : lines < 3 ? STILL_MS : LONG_MS)) return "";
        String line = news ? doing : lines == 0 ? "Ci sto pensando." : STILL[(lines - 1) % STILL.length];
        if (news) said = doing;
        lines++;
        return line;
    }
}