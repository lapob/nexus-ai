package local.nexus.console;

import local.nexus.console.JarvisScene.State;

import android.os.Handler;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Il filo della conversazione, tutto a voce: ascolta, capisce, esegue o risponde, e dopo aver parlato torna ad ascoltare.
 * Un turno per volta: ogni nuovo tocco chiude quello di prima.
 */
final class JarvisTalk implements JarvisEars.Heard, JarvisVoice.Listener, JarvisLink.Listening {
    interface Room {
        boolean present();
        /** Chiede il permesso del microfono se manca; true se c'è già. */
        boolean mayListen();
        void close();
    }

    private static final Pattern NAME = Pattern.compile("^(?:ehi |hey |ok(?:ay)? |senti )?jarvis[\\s,.!:]*");
    private static final Pattern YES = Pattern.compile("^(?:s[iì]|ok(?:ay)?|va bene|certo|esatto|confermo|procedi|vai|fallo|accendi\\w*|esegui)(?:[\\s,.!].*)?$");
    private static final Pattern NO = Pattern.compile("^(?:no|annulla|lascia (?:stare|perdere)|niente|basta|stop)(?:[\\s,.!].*)?$");
    private static final Pattern ENOUGH = Pattern.compile("^(?:(?:va bene |ok(?:ay)? |no )?grazie(?: mille| jarvis)?|basta(?: così)?|(?:è tutto|a posto)(?: così)?|chiudi(?:ti)?|esci)[\\s.!]*$");
    private static final Pattern AFRESH = Pattern.compile("^(?:ricomincia\\w*|nuova conversazione|cambi(?:o|amo) (?:argomento|discorso))[\\s.!]*$");
    /** Se la risposta tarda, si dice qualcosa: nessuno resta muto a pensare. */
    private static final String[] MEANWHILE = { "Un attimo.", "Vediamo.", "Ci penso.", "Un momento." };
    private static final long SILENCE_MS = 2_400L;
    private static final long LOOK_MS = 2_500L, WAKE_MS = 150_000L;

    private final JarvisScene scene;
    private final ConsoleSession session;
    private final JarvisLink link;
    private final JarvisEars ears;
    private final JarvisVoice voice;
    private final JarvisHands hands;
    private final Handler main;
    private final Room room;
    private State state = State.REST;
    private JarvisSentences sentences;
    private String question = "";
    /** Risposta in arrivo, comandi in corso, PC che sa ascoltare, e se dopo aver parlato si torna ad ascoltare. */
    private boolean writing, working, hears = true, engaged, told;
    private Runnable accept;
    private long wakeUntil;
    private int turn;

    JarvisTalk(android.content.Context context, JarvisScene scene, ConsoleSession session, JarvisLink link, JarvisHands hands, Handler main, Room room) {
        this.scene = scene;
        this.session = session;
        this.link = link;
        this.hands = hands;
        this.main = main;
        this.room = room;
        ears = new JarvisEars(main);
        voice = new JarvisVoice(context, link, main, this);
    }

    void open() {
        link.open((status, value) -> {
            if (value == null) { if (state != State.LISTENING) trouble("Il PC non risponde", this::open); return; }
            voice.setPcSpeaks(value.optBoolean("speaks"));
            hears = value.optBoolean("hears");
            if (!hears && state == State.LISTENING) listen();
        });
    }

    private void show(State next) { state = next; scene.show(next); }

    // #region Tocchi

    void onCore() {
        if (state == State.LISTENING) ears.finish();
        else if (state == State.THINKING) halt();
        else listen();
    }

    void listen() {
        if (!room.present()) return;
        halt();
        if (!hears) { trouble("Il PC non può ascoltare adesso", this::open); return; }
        if (!room.mayListen()) return;
        engaged = true;
        show(State.LISTENING);
        ears.listen(this);
    }

    /** Ferma tutto ciò che è in corso. */
    void halt() {
        turn++;
        ears.stop();
        voice.stop();
        link.hush();
        hands.stop();
        writing = working = engaged = false;
        wakeUntil = 0L;
        sentences = null;
        scene.release();
        show(State.REST);
    }

    /** Jarvis non è più davanti: microfono e voce si fermano sempre; ciò che il PC sta facendo finisce. */
    void rest() {
        engaged = false;
        ears.stop();
        voice.stop();
        sentences = null;
        if (state == State.LISTENING || state == State.SPEAKING && !writing) show(State.REST);
    }

    // #endregion
    // #region Ascolto

    @Override public void onLevel(float level) {
        // Il primo suono della voce: da qui Jarvis sta parlando.
        if (state != State.LISTENING && state != State.SPEAKING && voice.speaking()) show(State.SPEAKING);
        scene.setLevel(level);
    }

    @Override public void onPhrase(byte[] wave) {
        show(State.THINKING);
        int mine = turn;
        link.hear(wave, (status, value) -> {
            if (mine != turn) return;
            String text = value == null ? "" : value.optString("text").trim();
            if (!text.isEmpty()) hear(text);
            else if (status == 422) onNothing(false);
            else trouble(status < 0 ? "Il PC non risponde" : value == null ? "Non ho capito" : value.optString("error", "Non ho capito"), null);
        });
    }

    @Override public void onNothing(boolean broken) {
        engaged = false;
        show(State.REST);
        if (broken) trouble("Il microfono è occupato", null);
    }

    // #endregion
    // #region Capire e rispondere

    private void hear(String text) {
        String plain = NAME.matcher(text.toLowerCase(Locale.ITALIAN).trim()).replaceFirst("").trim();
        Runnable accepted = accept;
        forget();
        scene.heard(text);
        show(State.THINKING);
        if (plain.isEmpty()) { reply("Dimmi."); return; }
        if (accepted != null && YES.matcher(plain).matches()) { accepted.run(); return; }
        if (accepted != null && NO.matcher(plain).matches()) { reply("Va bene."); return; }
        if (ENOUGH.matcher(plain).matches()) { room.close(); return; }
        if (AFRESH.matcher(plain).matches()) { link.afresh(); reply("Va bene, dimmi."); return; }
        question = text;
        int mine = turn;
        link.understand(text, (status, value) -> {
            if (mine != turn) return;
            if (status < 0 || value == null) { trouble("Il PC non risponde", () -> again(text)); return; }
            JSONArray commands = value.optJSONArray("commands");
            String say = value.optString("say");
            if (commands != null && commands.length() > 0) {
                working = true;
                if (!asksControl(commands)) { scene.work(glyphs(commands)); reply(say); }
                hands.run(commands);
            } else if (!say.isEmpty()) reply(say);
            else ask();
        });
    }

    private void forget() { accept = null; scene.settle(); }

    private void again(String text) { turn++; engaged = true; show(State.THINKING); question = text; ask(); }

    /** Spegnere e riavviare li chiede Control: qui non si dice nulla. */
    private static boolean asksControl(JSONArray commands) {
        JSONObject first = commands.optJSONObject(0);
        return first != null && ("power".equals(first.optString("do")) || "service".equals(first.optString("do")) && !first.optString("action").endsWith("-start"));
    }

    private static List<String> glyphs(JSONArray commands) {
        List<String> glyphs = new ArrayList<>();
        for (int index = 0; index < commands.length(); index++) {
            String kind = commands.optJSONObject(index).optString("do");
            glyphs.add("open".equals(kind) ? "front" : "close".equals(kind) ? "close-app" : "media".equals(kind) ? "volume" : "task".equals(kind) ? "folder" : "timer".equals(kind) || "alarm".equals(kind) ? "bell" : "page".equals(kind) ? "browser" : "move".equals(kind) || "pair".equals(kind) ? "front" : "torch".equals(kind) || "route".equals(kind) ? "phone" : "power");
        }
        return glyphs;
    }

    /** Una risposta breve, già intera. */
    private void reply(String text) {
        if (!text.isEmpty()) voice.say(text);
        settle();
    }

    private void ask() {
        writing = true;
        told = false;
        sentences = new JarvisSentences(voice::say);
        link.ask(ConsoleSession.json("text", question), this);
        int mine = turn;
        main.postDelayed(() -> { if (mine == turn && writing && !told && !voice.speaking()) voice.say(MEANWHILE[(int) (android.os.SystemClock.uptimeMillis() % MEANWHILE.length)]); }, SILENCE_MS);
    }

    @Override public void onStart() { voice.setPcSpeaks(true); }

    @Override public void onToken(String token) {
        told = true;
        if (sentences != null) sentences.feed(token);
    }

    @Override public void onEnd(String message) {
        writing = false;
        if (sentences != null) {
            if (!told) sentences.feed(message);
            sentences.flush();
        }
        settle();
    }

    @Override public void onFailed(int status, JSONObject value) {
        writing = false;
        if (status == 503 && "paused".equals(value.optString("status"))) { propose("L’AI è spenta. La accendo?", "power", "Accendi", this::wake); return; }
        String text = question;
        trouble(status < 0 ? "Il PC non risponde" : value.optString("error", "La risposta non è arrivata"), () -> again(text));
    }

    /** Una domanda di Jarvis: si risponde dicendo sì o no, oppure toccando. */
    private void propose(String text, String glyph, String label, Runnable yes) {
        accept = yes;
        scene.ask(text, false, glyph, label, () -> { if (accept == yes) { hold(); yes.run(); } }, () -> { hold(); engaged = false; show(State.REST); scene.hush(); });
        voice.say(text);
        settle();
    }

    /** Risposto con un tocco: smette di parlare e di ascoltare, senza chiudere il turno. */
    private void hold() {
        accept = null;
        turn++;
        ears.stop();
        voice.stop();
        engaged = true;
    }

    private void trouble(String text, Runnable retry) {
        writing = working = engaged = false;
        accept = null;
        scene.release();
        scene.ask(text, true, "restart", "Riprova", retry == null ? null : () -> { hold(); retry.run(); }, null);
        if (room.present()) voice.say(text);
        settle();
    }

    /** Finito di scrivere, lavorare e parlare: si torna ad ascoltare. */
    private void settle() {
        if (writing || working || voice.speaking() || state == State.REST) return;
        if (engaged && room.present()) resume(); else show(State.REST);
    }

    /** Riapre il microfono senza toccare la domanda aperta: a quella si risponde anche a voce. */
    private void resume() {
        Runnable open = accept;
        listen();
        accept = open;
    }

    @Override public void onSaying(String sentence, float progress) { scene.saying(sentence, progress); }

    @Override public void onSilent() {
        scene.setLevel(0f);
        if (writing || working) show(State.THINKING); else settle();
    }

    // #endregion
    // #region Lavoro

    void onStep(int index) { scene.land(index); }

    void onDone(String result, String trouble) {
        working = false;
        scene.release();
        if (!trouble.isEmpty()) { trouble(trouble, null); return; }
        if (!result.isEmpty()) reply(result); else settle();
    }

    void approve(String title, Runnable yes) {
        working = false;
        scene.release();
        propose(title, "ok", "Esegui", () -> { working = true; show(State.THINKING); yes.run(); });
    }

    /** Accende l'AI e, appena è pronta, risponde alla domanda rimasta in sospeso. */
    private void wake() {
        show(State.THINKING);
        scene.heard(question);
        working = true;
        wakeUntil = android.os.SystemClock.elapsedRealtime() + WAKE_MS;
        try { hands.run(new JSONArray().put(new JSONObject().put("do", "service").put("action", "ai-start"))); } catch (JSONException impossible) { return; }
    }

    void onWaking() {
        if (wakeUntil == 0L) return;
        int mine = turn;
        writing = true;
        main.postDelayed(() -> look(mine), LOOK_MS);
    }

    private void look(int mine) {
        if (mine != turn || wakeUntil == 0L) return;
        session.request("GET", "/api/system/telemetry", null, true, snapshot -> {
            if (mine != turn) return;
            if (AiPower.state(snapshot) == AiPower.READY) { wakeUntil = 0L; ask(); }
            else if (android.os.SystemClock.elapsedRealtime() > wakeUntil) { wakeUntil = 0L; trouble("L’AI non è ancora pronta", () -> again(question)); }
            else main.postDelayed(() -> look(mine), LOOK_MS);
        }, true, () -> main.postDelayed(() -> look(mine), LOOK_MS));
    }

    // #endregion

    void shutdown() {
        turn++;
        ears.stop();
        voice.shutdown();
        link.shutdown();
    }
}