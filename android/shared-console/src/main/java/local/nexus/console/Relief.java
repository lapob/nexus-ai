package local.nexus.console;

/** Riconosce il momento in cui il PC smette di faticare: serve uno sforzo durato qualche lettura, non un picco solo. */
final class Relief {
    private static final float STRAINED = .7f, CALM = .5f;
    private static final int LASTING = 4;
    private int strained;

    boolean eased(float load) {
        if (load >= STRAINED) { strained = Math.min(LASTING, strained + 1); return false; }
        if (strained < LASTING) { strained = 0; return false; }
        if (load > CALM) return false;
        strained = 0;
        return true;
    }
}
