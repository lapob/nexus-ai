package local.nexus.motion;

/**
 * Molla che si può interrompere: verso una meta nuova riparte dal punto e dalla velocità in cui si trova, senza fermarsi.
 *
 * È una formula, non una simulazione: a parità di tempo il punto è lo stesso a 60, 90 e 120 Hz. Il tempo va da 0 a 1.
 */
public final class NexusSpring {
    /** Oltre questa parte della spinta che basta da sola ad arrivare, la molla smette di rimbalzare. */
    private static final double THROWN = .3;

    private double from, goal, a, b, decay, wave;

    /** {@code speed}: velocità di partenza, in unità per durata intera; {@code calm}: mai oltre la meta. */
    public void aim(float start, float speed, float target, boolean calm) {
        double omega = NexusMotion.SPRING_SPEED, away = start - target, push = omega * Math.abs(away);
        // Il dito può correre quanto vuole: ciò che si vede arriva alla meta, non la sfonda.
        double toward = away == 0 ? 0 : -Math.signum(away) * speed;
        double kept = toward >= 0 ? Math.min(toward, push) : Math.max(toward, -push * .5);
        double v = away == 0 ? 0 : -Math.signum(away) * kept;
        double damping = calm || Math.abs(kept) > THROWN * push ? 1 : NexusMotion.SPRING_DAMPING;
        from = start;
        goal = target;
        decay = damping * omega;
        wave = damping < 1 ? omega * Math.sqrt(1 - damping * damping) : 0;
        a = away;
        b = wave > 0 ? (v + decay * away) / wave : v + decay * away;
    }

    public float at(float time) {
        if (time <= 0f) return (float) from;
        if (time >= 1f) return (float) goal;
        double fade = Math.exp(-decay * time);
        return (float) (goal + fade * (wave > 0 ? a * Math.cos(wave * time) + b * Math.sin(wave * time) : a + b * time));
    }

    /** Velocità in quel momento, in unità per durata intera. */
    public float speedAt(float time) {
        if (time >= 1f) return 0f;
        double t = Math.max(0f, time), fade = Math.exp(-decay * t);
        if (wave == 0) return (float) (fade * (b - decay * (a + b * t)));
        double cos = Math.cos(wave * t), sin = Math.sin(wave * t);
        return (float) (fade * ((b * wave - decay * a) * cos - (a * wave + decay * b) * sin));
    }
}