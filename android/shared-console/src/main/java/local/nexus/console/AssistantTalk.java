package local.nexus.console;

import local.nexus.console.AssistantScene.State;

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
 * Un turno per volta: ogni nuovo tocco chiude quello di prima. Gli si può parlare sopra: tace subito e ascolta.
 */
final class AssistantTalk implements AssistantEars.Heard, AssistantVoice.Listener, AssistantLink.Listening {
    interface Room {
        boolean present();
        /** Il permesso del microfono c'è già. */
        boolean canListen();
        /** Chiede il permesso del microfono se manca; true se c'è già. */
        boolean mayListen();
        void close();
    }

    private static final Pattern NAME = Pattern.compile("^(?:ehi |hey |ok(?:ay)? |senti )?nexus(?: ?nxs)?[\\s,.!:]*");
    private static final Pattern YES = Pattern.compile("^(?:s[iì]|ok(?:ay)?|va bene|certo|esatto|confermo|procedi|vai|fallo|accendi\\w*|esegui)(?:[\\s,.!].*)?$");
    private static final Pattern NO = Pattern.compile("^(?:no|annulla|lascia (?:stare|perdere)|niente|basta|stop)(?:[\\s,.!].*)?$");
    private static final Pattern ENOUGH = Pattern.compile("^(?:(?:va bene |ok(?:ay)? |no )?grazie(?: mille| nexus(?: ?nxs)?)?|basta(?: così)?|(?:è tutto|a posto)(?: così)?|chiudi(?:ti)?|esci)[\\s.!]*$");
    private static final Pattern AFRESH = Pattern.compile("^(?:ricomincia\\w*|nuova conversazione|cambi(?:o|amo) (?:argomento|discorso))[\\s.!]*$");
    /** Dopo tre rumori scambiati per una voce, fino alla prossima frase vera smette di provarci. */
    private static final int MISTAKES = 3;
    private static final String AWAY = "Il PC non risponde";
    private static final long TICK_MS = 200L;
    /** Silenzio che basta quando la frase è completa, e quello che si concede a chi cerca le parole. */
    private static final int ENDS_MS = 540, HANGS_MS = 1_800;
    private static final long LOOK_MS = 2_500L, WAKE_MS = 150_000L;

    private final AssistantScene scene;
    private final ConsoleSession session;
    private final AssistantLink link;
    private final AssistantEars ears;
    private final AssistantVoice voice;
    private final AssistantHands hands;
    private final Handler main;
    private final AssistantCompany company = new AssistantCompany();
    private final Room room;
    private State state = State.REST;
    private AssistantSentences sentences;
    private String question = "";
    /** Risposta in arrivo, comandi in corso, PC che sa ascoltare, e se dopo aver parlato si torna ad ascoltare. */
    private boolean understanding, writing, working, hears = true, engaged, told;
    /** Qualcuno sta parlando sopra l’assistente; quante volte si era sbagliato; che cosa fare finito il lavoro in corso. */
    private boolean cutting, cutSpeech;
    private int mistakes, unclear;
    /** Collegato; e passato a un altro dispositivo mentre qui si finiva un lavoro. */
    private boolean opened, yielded;
    /** Domanda che aspetta ancora la prima parola di risposta: ciò che si aggiunge adesso ne fa parte. */
    private String pending = "";
    /** Trascrizione partita in una pausa, prima di sapere se la frase era finita. */
    private Early early;
    private String later = "";
    private Runnable accept;
    private long wakeUntil, quietSince;
    private int turn, vigil;

    AssistantTalk(android.content.Context context, AssistantScene scene, ConsoleSession session, AssistantLink link, AssistantHands hands, Handler main, Room room) {
        this.scene = scene;
        this.session = session;
        this.link = link;
        this.hands = hands;
        this.main = main;
        this.room = room;
        ears = new AssistantEars(main);
        voice = new AssistantVoice(context, link, main, this);
    }

    void open() {
        link.open((status, value) -> {
            scene.setPc(value != null);
            if (value == null) { if (state != State.LISTENING) trouble(AWAY, this::open); return; }
            voice.setPcSpeaks(value.optBoolean("speaks"));
            hears = value.optBoolean("hears");
            if (!hears && state == State.LISTENING) listen();
            opened = true;
            guard();
            if (value.optBoolean("carries")) pickUp(); else scene.recall(value.optString("last"));
        });
    }

    // #region Da un dispositivo all'altro

    /** Davanti: se il discorso passa altrove, qui si tace. */
    void guard() { if (opened && room.present()) link.guard(this::giveUp); }

    /** La risposta cominciata sull'altro dispositivo riprende qui, dalla frase che si stava ascoltando. */
    private void pickUp() {
        if (!room.present() || state != State.REST && state != State.LISTENING) return;
        halt();
        engaged = room.canListen();
        question = "";
        show(State.THINKING);
        writing = true;
        told = false;
        sentences = new AssistantSentences(voice::say);
        keepCompany();
        link.takeOver(this);
    }

    private void giveUp() {
        ears.stop();
        voice.stop();
        engaged = cutting = false;
        // Un comando partito da qui si compie, poi si lascia il posto.
        if (working || understanding) { yielded = true; return; }
        room.close();
    }

    // #endregion

    private void show(State next) { state = next; scene.show(next); }

    // #region Tocchi

    void onCore() {
        if (state == State.LISTENING) ears.finish();
        else if (state == State.THINKING) halt();
        else listen();
    }

    /** Appena aperto si ascolta, a meno che non stia già riprendendo la risposta di un altro dispositivo. */
    void greet() { if (state == State.REST) listen(); }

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
        understanding = writing = working = engaged = cutting = false;
        later = pending = "";
        early = null;
        wakeUntil = 0L;
        sentences = null;
        scene.release();
        show(State.REST);
    }

    /** L’assistente non è più davanti: microfono e voce si fermano sempre; ciò che il PC sta facendo finisce. */
    void rest() {
        link.unguard();
        engaged = cutting = false;
        ears.stop();
        voice.stop();
        sentences = null;
        if (state == State.LISTENING || state == State.SPEAKING && !writing) show(State.REST);
    }

    // #endregion
    // #region Ascolto

    @Override public void onLevel(float level) {
        // Il primo suono della voce: da qui l’assistente sta parlando.
        if (!cutting && state != State.LISTENING && state != State.SPEAKING && voice.speaking()) { if (told || !writing && !understanding) pending = ""; show(State.SPEAKING); overhear(); }
        scene.setLevel(level);
    }

    /** Mentre pensa e mentre parla resta in ascolto, se il microfono è già suo e se qualcuno è in conversazione. */
    private void overhear() {
        if (!ears.open() && engaged && hears && wakeUntil == 0L && mistakes < MISTAKES && room.present() && room.canListen()) ears.overhear(this, voice::strength);
    }

    @Override public void onCutIn() {
        cutting = true;
        cutSpeech = state == State.SPEAKING;
        if (cutSpeech) voice.soften(); else voice.hold();
    }

    @Override public void onInsist() {
        // Si era già sbagliato: resta a voce bassa e si ferma solo se sente parole vere.
        if (!cutting || cutSpeech && mistakes > 0) return;
        voice.hold();
        show(State.LISTENING);
    }

    /** Non era per lui: riprende da dove si era fermato. */
    private void carryOn() {
        cutting = false;
        scene.setLevel(0f);
        voice.goOn();
        if (!voice.speaking()) { show(State.THINKING); overhear(); settle(); return; }
        show(State.SPEAKING);
        overhear();
    }

    private void cutIn(String text) {
        String plain = NAME.matcher(text.toLowerCase(Locale.ITALIAN).trim()).replaceFirst("").trim();
        boolean answers = accept != null && (YES.matcher(plain).matches() || NO.matcher(plain).matches());
        boolean hush = !answers && AssistantManners.hushes(plain);
        if (plain.isEmpty() || cutSpeech && !answers && !hush && voice.saidIt(plain)) { mistakes++; carryOn(); return; }
        mistakes = 0;
        if (!answers && AssistantManners.nods(plain) && !(cutSpeech && voice.asked())) { carryOn(); return; }
        String whole = pending.isEmpty() || answers ? text : pending + " " + text;
        cutting = false;
        turn++;
        voice.stop();
        link.hush();
        understanding = writing = false;
        sentences = null;
        show(State.THINKING);
        // Ciò che il PC sta facendo finisce: la frase nuova viene subito dopo.
        if (working) { later = hush ? "" : text; if (!hush) scene.heard(text); }
        else if (hush) resume();
        else hear(whole);
    }

    private static final class Early {
        final int pause;
        boolean done, last;
        int status;
        JSONObject value;

        Early(int pause) { this.pause = pause; }
    }

    /** Si trascrive già nella pausa: se la frase è completa si risponde subito, se resta appesa si aspetta. */
    @Override public void onPause(byte[] wave, int pause) { transcribe(wave, new Early(pause)); }

    @Override public void onPhrase(byte[] wave, int pause) {
        if (!cutting) show(State.THINKING);
        Early known = early;
        if (known == null || pause == 0 || known.pause != pause) { known = new Early(0); known.last = true; transcribe(wave, known); return; }
        known.last = true;
        if (known.done) heard(known);
    }

    private void transcribe(byte[] wave, Early mine) {
        early = mine;
        link.hear(wave, (status, value) -> {
            if (mine != early) return;
            mine.done = true;
            mine.status = status;
            mine.value = value;
            if (mine.last) heard(mine);
            else ears.linger(mine.pause, AssistantManners.complete(textOf(value)) ? ENDS_MS : HANGS_MS);
        });
    }

    private void softly(JSONObject value) { if (value != null) voice.setSoft(value.optBoolean("soft")); }

    private static String textOf(JSONObject value) { return value == null ? "" : value.optString("text").trim(); }

    private void heard(Early said) {
        early = null;
        String text = textOf(said.value);
        if (cutting) { cutIn(text); return; }
        if (!text.isEmpty()) { softly(said.value); hear(text); }
        // Una volta si chiede di ripetere; poi era il rumore della stanza.
        else if (said.status == 422) { if (unclear++ == 0) reply("Non ho sentito bene, ripeti?"); else { engaged = false; show(State.REST); } }
        else trouble(said.status < 0 ? AWAY : said.value == null ? "Non ho capito" : said.value.optString("error", "Non ho capito"), null);
    }

    @Override public void onNothing(boolean broken) {
        // Microfono occupato o un rumore breve: l’assistente non se ne lamenta, va avanti.
        if (cutting) { mistakes++; carryOn(); return; }
        if (state != State.LISTENING) { mistakes = MISTAKES; return; }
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
        unclear = mistakes = 0;
        scene.heard(text);
        show(State.THINKING);
        if (plain.isEmpty()) { reply("Dimmi."); return; }
        if (accepted != null && YES.matcher(plain).matches()) { accepted.run(); return; }
        if (accepted != null && NO.matcher(plain).matches()) { reply("Va bene."); return; }
        if (ENOUGH.matcher(plain).matches()) { room.close(); return; }
        if (AFRESH.matcher(plain).matches()) { link.afresh(); reply("Va bene, dimmi."); return; }
        question = pending = text;
        overhear();
        int mine = turn;
        understanding = true;
        keepCompany();
        link.understand(text, (status, value) -> {
            if (mine != turn) return;
            understanding = false;
            if (yielded && (value == null || value.optJSONArray("commands") == null || value.optJSONArray("commands").length() == 0)) { room.close(); return; }
            if (status < 0 || value == null) { trouble(AWAY, () -> again(text)); return; }
            JSONArray commands = value.optJSONArray("commands");
            String say = value.optString("say");
            if (commands != null && commands.length() > 0) {
                working = true;
                pending = "";
                if ("task".equals(commands.optJSONObject(0).optString("do"))) company.doing("Guardo i file e preparo il lavoro.");
                if (!asksControl(commands)) { scene.work(glyphs(commands)); reply(say); }
                hands.run(commands);
            } else if (!say.isEmpty()) reply(say);
            else ask();
        });
    }

    private void forget() { accept = null; scene.settle(); }

    private void again(String text) { turn++; engaged = true; show(State.THINKING); question = text; keepCompany(); ask(); }

    /** Spegnere, riavviare e aprire a tutti li chiede Control: qui non si dice nulla. */
    private static boolean asksControl(JSONArray commands) {
        JSONObject first = commands.optJSONObject(0);
        return first != null && ("power".equals(first.optString("do")) || "service".equals(first.optString("do")) && AssistantHands.asks(first.optString("action")));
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
        if (!text.isEmpty() && !yielded) voice.say(text);
        settle();
    }

    /** Finché lavora e tace, ogni tanto dice a che punto è. */
    private void keepCompany() {
        company.begin();
        told = false;
        quietSince = android.os.SystemClock.uptimeMillis();
        beside(++vigil, turn);
    }

    private void beside(int watch, int mine) {
        main.postDelayed(() -> {
            if (watch != vigil || mine != turn || !understanding && !writing && !working || writing && told) return;
            long now = android.os.SystemClock.uptimeMillis();
            if (voice.speaking() || cutting) quietSince = now;
            else {
                String line = company.line(now - quietSince);
                if (!line.isEmpty()) { quietSince = now; voice.say(line); }
            }
            beside(watch, mine);
        }, TICK_MS);
    }

    private void ask() {
        writing = true;
        told = false;
        sentences = new AssistantSentences(voice::say);
        link.ask(ConsoleSession.json("text", question), this);
    }

    @Override public void onStart() { voice.setPcSpeaks(true); }

    @Override public void onPhase(String say) { company.doing(say); }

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
        trouble(status < 0 ? AWAY : value.optString("error", "La risposta non è arrivata"), text.isEmpty() ? this::listen : () -> again(text));
    }

    /** Una domanda dell’assistente: si risponde dicendo sì o no, oppure toccando. */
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
        cutting = false;
        engaged = true;
    }

    private void trouble(String text, Runnable retry) {
        understanding = writing = working = engaged = cutting = false;
        accept = null;
        later = pending = "";
        ears.stop();
        voice.goOn();
        scene.release();
        if (AWAY.equals(text)) scene.setPc(false);
        scene.ask(text, true, "restart", "Riprova", retry == null ? null : () -> { hold(); retry.run(); }, null);
        if (room.present()) voice.say(text);
        settle();
    }

    /** Finito di scrivere, lavorare e parlare: si torna ad ascoltare. */
    private void settle() {
        if (writing || working || cutting || voice.speaking() || state == State.REST) return;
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
        if (cutting) return;
        scene.setLevel(0f);
        if (writing || working) { show(State.THINKING); overhear(); return; }
        ears.stop();
        settle();
    }

    // #endregion
    // #region Lavoro

    void onStep(int index) { scene.land(index); }

    void onDone(String result, String trouble) {
        working = false;
        scene.release();
        if (yielded) { room.close(); return; }
        if (!trouble.isEmpty()) { trouble(trouble, null); return; }
        if (!later.isEmpty()) { String next = later; later = ""; hear(next); return; }
        if (!result.isEmpty()) reply(result); else settle();
    }

    void approve(String title, Runnable yes) {
        working = false;
        scene.release();
        propose(title, "ok", "Esegui", () -> { working = true; show(State.THINKING); keepCompany(); yes.run(); });
    }

    /** Accende l'AI e, appena è pronta, risponde alla domanda rimasta in sospeso. */
    private void wake() {
        show(State.THINKING);
        scene.heard(question);
        working = true;
        keepCompany();
        company.doing("La accendo, ci vuole qualche secondo.");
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