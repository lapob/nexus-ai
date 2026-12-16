package local.nexus.console;

import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/**
 * Riceve il testo scritto nella notifica «Chiedi a NexusNXS». Non esportato: lo raggiunge
 * solo il PendingIntent di Control. Mostra subito «sta pensando» e passa la domanda al job.
 */
public final class AskReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        Bundle results = RemoteInput.getResultsFromIntent(intent);
        CharSequence typed = results == null ? null : results.getCharSequence(ControlAsk.RESULT_KEY);
        String question = typed == null ? "" : typed.toString().trim();
        if (question.isEmpty()) { ControlAsk.showPrompt(context); return; }
        question = ControlAsk.clip(question, ControlAsk.MAX_CHARS);
        ControlAsk.showThinking(context, question);
        ControlAsk.schedule(context, question, intent.getBooleanExtra(ControlAsk.EXTRA_FRESH, false));
    }
}
