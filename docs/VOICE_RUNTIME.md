# Runtime vocale

NEXUSNXS separa acquisizione, trascrizione e risposta parlata. Questa distinzione
permette di interrompere ogni fase senza lasciare processi o audio in coda.

## Flusso

```text
Microfono WebAudio
  -> VoiceRecognition (livello e visualizer)
  -> ParakeetTranscriber sul server, NativeSpeechService (Whisper.cpp) nell'app e di riserva
  -> AI locale
  -> prepareSpokenText (riepilogo per la voce)
  -> ZonosSpeechService (ZONOS3-Mini), NeuralSpeechService (Kokoro) o voce di sistema
```

La risposta completa resta visibile. La sintesi legge al massimo due frasi,
rimuove codice, URL, tabelle Markdown, emoji e percorsi locali, quindi segnala
quando i dettagli restano sullo schermo.

## Interruzione e concorrenza

- ogni risposta parlata riceve un identificatore di sessione;
- il VAD calibra il rumore di fondo, verifica energia nelle frequenze vocali e
  richiede più campioni coerenti prima di considerare iniziata una frase;
- dopo circa 680 ms senza voce effettiva richiede a Whisper di finalizzare il
  testo parziale; `finish` conserva la trascrizione, mentre `stop` la annulla;
- rumore senza parole non prolunga l'ascolto e dopo otto secondi la sessione
  termina senza inviare una richiesta vuota al modello;
- una nuova richiesta, `Spazio`, `Escape`, la pausa voce o la privacy invalidano
  subito la sessione precedente;
- i motori applicano la politica `last-one-wins`: non mantengono una coda di risposte;
- timer, file WAV parziali e Promise pendenti vengono chiusi durante lo stop;
- un WAV completato in ritardo non può più iniziare la riproduzione.

## Riconoscimento vocale

Sul server ascolta **Parakeet TDT 0.6B v3** (NVIDIA, CC-BY-4.0) con sherpa-onnx, sulla sola CPU e in un
processo a parte. Si prepara quando l’assistente si apre e dopo venti minuti di silenzio libera la memoria.
Whisper resta per le lingue non europee e se i file mancano o non corrispondono.

| Processore a 8 core, italiano | Parakeet | Whisper small |
|---|---:|---:|
| Parole sbagliate, frasi libere in ambiente rumoroso | 7,5% | 26,3% |
| Parole sbagliate, ordini in silenzio | 2,4% | 4,8% |
| Tempo per frase | ~0,13 s | ~1,2 s |

Misure su 30 frasi FLEURS e 16 ordini sintetizzati, con rumore aggiunto a 6 dB. Con il rumore molto forte
(3 dB) sbagliano entrambi: l’assistente scarta le frasi di cui non è sicuro e chiede di ripetere.
`heard-names.js` rimette a posto i nomi dei programmi («apri stim»).

```powershell
npm run voice:provision:listening
```

## Voce italiana

La voce predefinita è **ZONOS3-Mini** (Zyphra, pesi Apache-2.0), con le voci
italiane native Lorenzo e Ginevra. Gira sulla sola CPU: la memoria video resta
tutta al modello di chat. `FallbackSpeechService` passa a **Kokoro**
(`im_nicola`, `if_sara`) quando il runtime manca o un errore arriva prima del
primo suono; `NEXUS_VOICE_ENGINE=kokoro` usa soltanto Kokoro.

| Processore a 8 core | ZONOS3-Mini | Kokoro |
|---|---:|---:|
| Primo suono, motore caldo | ~650 ms | 810–847 ms |
| Tempo di sintesi per secondo di voce | 0,47–0,55 s | 0,13–0,14 s |
| Frequenza | 44,1 kHz (24 kHz da remoto) | 24 kHz |
| Memoria video | 0 | 0 |

- Il server nativo ascolta solo su `127.0.0.1`, con porta e chiave casuali, e
  termina insieme a NexusNXS perché legge fino alla chiusura del suo stdin.
- I blocchi crescono durante la frase (`SpeechChunker`): il primo parte subito, i
  successivi restano sempre davanti alla riproduzione.
- L'interruzione chiude la richiesta e lascia caldo il motore; dopo 15 minuti di
  silenzio il server si chiude e libera la memoria.
- Desktop e richieste remote usano motori separati e non si fermano a vicenda.

## Preparare ZONOS3-Mini

In `vendor/zonos3` (escluso da Git) servono `bin/` con il server e le sue DLL, e
`gguf/` con `backbone-ptq.gguf`, `zac-keep2.gguf`, `spk-encoder.gguf`,
`steer.gguf` e `voices/Italian`, da `Zyphra/ZONOS3-Mini` su Hugging Face.
Il server si compila dal sorgente `Zyphra/ZONOS3-Mini`, revisione
`77a3bafdeb2eb2b99d1c15d2bf3339b6062bfc74`, con GCC per Windows, CMake, Ninja e Rust
(`x86_64-pc-windows-gnu`):

```powershell
git apply config/patches/zonos3-windows.patch   # nella copia del sorgente
cmake -G Ninja -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF -DGGML_NATIVE=ON "-DCMAKE_EXE_LINKER_FLAGS=-static -s" servers/ggml
cmake --build build --target zonos3-server
```

Accanto all'eseguibile vanno copiate `libgomp-1.dll`, `libdl.dll`,
`libgcc_s_seh-1.dll` e `libwinpthread-1.dll` del compilatore.

## Verifica

```powershell
node --test tests/zonos-speech.test.js tests/speech-stream.test.js tests/speech-arbiter.test.js tests/neural-speech.test.js
npm run typecheck
npm run verify
```
