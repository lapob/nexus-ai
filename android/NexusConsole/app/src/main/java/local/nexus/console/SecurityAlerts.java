package local.nexus.console;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Avvisi di sicurezza leggibili: invece di un generico «evento critico da verificare», la notifica dice
 * cosa è successo. Gli eventi generati da questo stesso telefono (es. un riavvio confermato qui) non
 * avvisano: li hai appena fatti tu.
 */
final class SecurityAlerts {
    private SecurityAlerts() { }

    /** Testo per un evento del registro; mai indirizzi o identificativi. */
    static String describe(JSONObject event) {
        String type = event == null ? "" : event.optString("type", "");
        String device = event == null ? "" : event.optString("deviceName", "").trim();
        String by = device.isEmpty() ? "" : " da " + device;
        switch (type) {
            case "power.executed": return "Comando di alimentazione eseguito" + by + ".";
            case "power.aborted": return "Spegnimento o riavvio annullato" + by + ": il PC resta acceso.";
            case "power.scheduled": return "Spegnimento a tempo impostato" + by + ".";
            case "power.timer-expired": return "Timer scaduto senza spegnere: il PC resta acceso.";
            case "power.idle-expired": return "L'AI non ha finito entro 2 ore: il PC resta acceso.";
            case "pairing.revoked": return "Troppi codici di abbinamento errati: il codice è stato annullato.";
            case "pairing.scope_denied": return "Un abbinamento ha chiesto più permessi del consentito ed è stato rifiutato.";
            case "console.bootstrap.denied": return "Accesso a Control rifiutato: non arrivava dalla rete privata.";
            case "scope.ingress_denied": return "Un dispositivo ha usato un ingresso non consentito ed è stato bloccato.";
            case "home.denied": return "Un dispositivo della rete di casa ha provato a entrare senza permesso ed è stato bloccato.";
            case "device.identity.denied": return "Prova d'identità di un dispositivo non valida: richiesta bloccata.";
            case "knowledge.extraction.blocked": return "Bloccato un tentativo di estrarre la conoscenza privata dalla chat pubblica.";
            case "wake.ingress_denied":
            case "wake.pairing_scope_denied": return "Richiesta di accensione remota non autorizzata: bloccata.";
            default: return "Evento di sicurezza bloccato dal server. Dettagli in Sistema.";
        }
    }

    /**
     * Il più recente evento critico arrivato dopo {@code sinceAt} e non causato da questo telefono;
     * null se non ce ne sono. Il registro arriva dal più nuovo al più vecchio.
     */
    static JSONObject newestCritical(JSONObject summary, long sinceAt, String ownDeviceId) {
        JSONArray events = summary == null ? null : summary.optJSONArray("events");
        for (int index = 0; events != null && index < events.length(); index++) {
            JSONObject event = events.optJSONObject(index);
            if (event == null || event.optLong("at") <= sinceAt) continue;
            if (!"critical".equals(event.optString("severity"))) continue;
            if (ownDeviceId != null && !ownDeviceId.isEmpty() && ownDeviceId.equals(event.optString("deviceId"))) continue;
            return event;
        }
        return null;
    }

    static long newestAt(JSONObject summary) {
        JSONArray events = summary == null ? null : summary.optJSONArray("events");
        JSONObject first = events == null || events.length() == 0 ? null : events.optJSONObject(0);
        return first == null ? 0L : first.optLong("at");
    }
}
