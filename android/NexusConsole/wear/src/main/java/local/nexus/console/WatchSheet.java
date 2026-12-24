package local.nexus.console;

import android.view.View;
import android.widget.AbsListView;

/** Foglio che si apre dal punto toccato e copre la pagina: si chiude con Indietro o scorrendo verso destra. */
interface WatchSheet {
    View view();
    /** Elenco che scorre con dito e corona; null se il foglio passa da una voce all'altra. */
    AbsListView list();
    /** Voce seguente (1) o precedente (-1). */
    void step(int direction);
}
