package local.nexus.console;

import android.content.Context;
import android.os.Handler;

/**
 * Capire in fretta che il PC è spento. In casa un PC acceso risponde in pochi centesimi: se il router è proprio il suo e
 * lui tace, è spento, senza aspettare che scadano le strade più lente. Un silenzio solo può essere del Wi-Fi che si
 * sveglia: ne servono due di fila, così non si dice «spento» di un PC che risponde un attimo dopo.
 */
final class HomeDusk {
    /** Dal Wi-Fi di casa; attraverso il telefono il ponte in Bluetooth si sveglia con calma. */
    private static final long DIRECT_MS = 1_000L, RELAYED_MS = 3_200L, LOOK_MS = 250L;
    private static final int LOOKS = 16, SILENCES = 2;
    private final Context context;
    private final Handler main;
    private final Runnable dark;
    private int looks, before;
    private final Runnable look = this::look;

    HomeDusk(Context context, Handler main, Runnable dark) {
        this.context = context;
        this.main = main;
        this.dark = dark;
    }

    /** Comincia una ricerca: intanto si riconosce il router, così la risposta è pronta. */
    void begin() {
        stop();
        // Un'accensione in corso si riprende subito da dov'era.
        if (WakeMemory.since(context) > 0L) { main.post(dark); return; }
        if (!HomeLink.known(context) || !WakeOnLan.known(context)) return;
        WakeOnLan.place(context, () -> { });
        HomeSign.feel(context, () -> { });
        looks = 0;
        before = HomeSign.silences();
        main.postDelayed(look, HomeLink.direct(context) ? DIRECT_MS : RELAYED_MS);
    }

    void stop() { main.removeCallbacks(look); main.removeCallbacks(dark); }

    private void look() {
        int place = WakeOnLan.place(context, () -> { });
        // Accetta la connessione ma tarda a rispondere: è acceso e occupato, la ricerca continua.
        if (place == WakeOnLan.SAME_LAN && HomeSign.up()) return;
        HomeSign.feel(context, () -> { });
        // Attraverso il telefono la macchina non si può toccare: lì decide l'attesa più lunga.
        boolean silent = !HomeLink.direct(context) ? !HomeSign.asking() : HomeSign.silences() >= before + SILENCES;
        if (place == WakeOnLan.SAME_LAN && silent) dark.run();
        else if ((place == WakeOnLan.CHECKING || place == WakeOnLan.SAME_LAN) && ++looks < LOOKS) main.postDelayed(look, LOOK_MS);
    }
}
