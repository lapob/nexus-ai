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
  -> QwenSpeechService (Qwen3-TTS), ZonosSpeechService (ZONOS3-Mini), NeuralSpeechService (Kokoro) o voce di sistema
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

Sul server ascolta **Cohere Transcribe 2 Nano** (Apache-2.0) con sherpa-onnx, sulla sola CPU e in un processo
a parte. Si prepara quando l’assistente si apre e dopo venti minuti di silenzio libera la memoria. Se manca, se
un file non corrisponde o se la lingua non è sua, ascolta **Parakeet TDT 0.6B v3** (NVIDIA, CC-BY-4.0), poi Whisper.

| Processore a 8 core, italiano | Cohere 2 Nano | Parakeet |
|---|---:|---:|
| Parole sbagliate, letture pulite | 9,4% | 12,5% |
| Parole sbagliate, rumore a 10 dB | 11,8% | 18,1% |
| Parole sbagliate, rumore a 5 dB | 16,3% | 28,6% |
| Tempo per un ordine | ~0,13 s | ~0,05 s |

Misure del 28/12/2026 su 30 letture d’autore di voci vere e 20 ordini sintetizzati, stesso rumore per entrambi.
Cohere non dice quanto è sicuro: fino a dodici secondi la frase viene ascoltata due volte e, se i due ascolti non
concordano, l’assistente chiede di ripetere. A 5 dB accetta le stesse 42 frasi su 50, con 9 capite male invece di 20.
`heard-names.js` rimette a posto i nomi dei programmi («apri stim»).

```powershell
npm run voice:provision:listening
```

## Voce

La voce predefinita è **Qwen3-TTS 1.7B CustomVoice** (pesi Apache-2.0), scelta all'ascolto: la stessa persona in
italiano, inglese, tedesco, spagnolo, francese, portoghese, russo, cinese, giapponese e coreano, con un tono che
segue le parole. Il motore è [audio.cpp](https://github.com/0xShug0/audio.cpp) (Apache-2.0).

| | Scheda video | Processore a 8 core |
|---|---:|---:|
| Primo suono, motore caldo | ~35 ms | ~1,1 s |
| Tempo di sintesi per secondo di voce | 0,16–0,25 s | 0,87 s |
| Memoria | ~2,8 GB video | ~2,8 GB RAM |

- Sale sulla scheda quando qualcuno parla con l'assistente e il modello di chat è già caricato; dopo un minuto di
  silenzio la lascia. Il modello di chat riserva il posto (`voiceReserveMib`): 79 parole al secondo invece di 103,
  circa 45 mentre la voce è accesa.
- Se la scheda serve alle immagini o a un gioco, finisce la frase e continua sul processore: stessa voce.
- L'app desktop collegata al servizio usa la voce del servizio; quella del computer parla solo se l'altra non comincia.

In `vendor/qwen-voice` (escluso da Git) servono `bin/` con `audiocpp_server.exe`, le sue DLL e `model_specs`, e
`gguf/qwen3-tts-customvoice-q8_0.gguf` da `audio-cpp/audio.cpp-gguf` su Hugging Face.

Le altre lingue, e la riserva, sono di **ZONOS3-Mini** (Zyphra, pesi Apache-2.0), 27 in tutto. Italiano (Lorenzo e Ginevra),
inglese, tedesco, spagnolo, francese, portoghese, cinese, coreano e hindi hanno una voce madrelingua. Gira sulla sola CPU. `FallbackSpeechService` passa a **Kokoro**
(`im_nicola`, `if_sara`) quando il runtime manca o un errore arriva prima del
primo suono; `NEXUS_VOICE_ENGINE=kokoro` usa soltanto Kokoro.

| Processore a 8 core | ZONOS3-Mini | Kokoro |
|---|---:|---:|
| Primo suono, motore caldo | ~580 ms | 810–847 ms |
| Tempo di sintesi per secondo di voce | 0,40–0,50 s | 0,13–0,14 s |
| Frequenza | 44,1 kHz (24 kHz da remoto) | 24 kHz |
| Memoria video | 0 | 0 |

- Il server nativo ascolta solo su `127.0.0.1`, con porta e chiave casuali, e
  termina insieme a NexusNXS perché legge fino alla chiusura del suo stdin.
- I blocchi crescono durante la frase (`SpeechChunker`): il primo parte subito, i
  successivi restano sempre davanti alla riproduzione.
- Ogni frase comincia con un respiro uguale (`LeadTrimmer`) e si spegne con un filo d’aria (`TailSoftener`). Niente
  `speaker_cfg_scale`: sopra 1 il motore chiudeva le frasi mentre stava ancora parlando.
- L'interruzione chiude la richiesta e lascia caldo il motore; dopo 15 minuti di
  silenzio il server si chiude e libera la memoria.
- Desktop e richieste remote usano motori separati e non si fermano a vicenda.

## Preparare ZONOS3-Mini

In `vendor/zonos3` (escluso da Git) servono `bin/` con il server e le sue DLL, e
`gguf/` con `backbone-ptq.gguf`, `zac-keep2.gguf`, `spk-encoder.gguf`,
`steer.gguf` e `voices/` con tutte le lingue, da `Zyphra/ZONOS3-Mini` su Hugging Face.
Il server si compila dal sorgente `Zyphra/ZONOS3-Mini`, revisione
`9d9dfaae33f8b8303f22966e7b047fb976f261b2`, con GCC per Windows, CMake, Ninja e Rust
(`x86_64-pc-windows-gnu`):

```powershell
git apply config/patches/zonos3-windows.patch   # nella copia del sorgente
cmake -G Ninja -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF -DGGML_NATIVE=ON "-DCMAKE_C_FLAGS=-Wa,-muse-unaligned-vector-move" "-DCMAKE_CXX_FLAGS=-Wa,-muse-unaligned-vector-move" "-DCMAKE_EXE_LINKER_FLAGS=-static -s" servers/ggml
cmake --build build --target zonos3-server
```

Accanto all'eseguibile vanno copiate `libgomp-1.dll`, `libdl.dll`,
`libgcc_s_seh-1.dll` e `libwinpthread-1.dll` del compilatore.

## Verifica

```powershell
node --test tests/qwen-speech.test.js tests/zonos-speech.test.js tests/speech-stream.test.js tests/speech-arbiter.test.js tests/neural-speech.test.js
npm run typecheck
npm run verify
```
