/**
 * @module voice/fallback-speech
 * @description Voce principale con riserva automatica, con la stessa interfaccia di un motore solo: si possono mettere in fila.
 */

// #region 01 — Scelta del motore

class FallbackSpeechService {
  constructor({ primary, fallback, failureLimit = 2, cooldownMs = 5 * 60_000, now = () => Date.now() } = {}) {
    this.primary = primary;
    this.fallback = fallback;
    this.failureLimit = failureLimit;
    this.cooldownMs = cooldownMs;
    this.now = now;
    this.failures = 0;
    this.disabledUntil = 0;
    this.lastBackend = null;
  }

  get runtimeDirectory() { return this.fallback?.runtimeDirectory; }
  get workerPath() { return this.fallback?.workerPath; }

  primaryUsable(language) {
    if (this.now() < this.disabledUntil) return false;
    const caps = this.primary?.capabilities?.() || {};
    return caps.available === true && (caps.languages || []).includes(language);
  }

  capabilities() {
    const fallback = this.fallback?.capabilities?.() || { available: false, languages: [] };
    const primary = this.primary?.capabilities?.() || { available: false, languages: [] };
    const primaryReady = primary.available === true && this.now() >= this.disabledUntil;
    const languages = [...new Set([...(fallback.available ? fallback.languages || [] : []), ...(primaryReady ? primary.languages || [] : [])])].sort();
    return { ...fallback, available: Boolean(fallback.available || primaryReady), backend: primaryReady ? primary.backend : fallback.backend,
      fallbackBackend: fallback.available ? fallback.backend : null, streaming: primaryReady || fallback.streaming === true, languages };
  }

  async synthesize(options = {}) {
    const language = String(options.language || 'it');
    const forward = typeof options.onChunk === 'function' ? options.onChunk : null;
    const { onChunk: _ignored, ...plain } = options;
    if (this.primaryUsable(language)) {
      let emitted = 0;
      try {
        const result = await this.primary.synthesize(forward
          ? { ...plain, onChunk: (chunk) => { emitted += 1; forward(chunk); } }
          : plain);
        this.failures = 0;
        this.lastBackend = result.backend;
        return result;
      } catch (error) {
        if (error?.code === 'VOICE_CANCELLED') throw error;
        this.failures += 1;
        if (this.failures >= this.failureLimit) { this.disabledUntil = this.now() + this.cooldownMs; this.failures = 0; }
        // Parte della frase è già stata ascoltata: ripeterla con un’altra voce la direbbe due volte.
        if (emitted > 0) throw error;
      }
    }
    // Una riserva che parla mentre genera consegna i suoi blocchi da sola.
    const streaming = forward && this.fallback.capabilities?.().streaming === true;
    const result = await this.fallback.synthesize(streaming ? { ...plain, onChunk: forward } : plain);
    this.lastBackend = result?.backend || null;
    // In streaming anche una riserva che parla intera consegna il segmento intero come blocco.
    if (forward && !streaming && result?.audio) forward({ ...result, seq: 0 });
    return result;
  }

  // #endregion

  // #region 02 — Ciclo di vita

  warmUp() {
    // La riserva si carica solo se serve: due motori residenti sprecano memoria.
    return this.primary?.warmUp?.() || this.fallback?.warmUp?.() || false;
  }

  stop() {
    const primary = this.primary?.stop?.() || false;
    const fallback = this.fallback?.stop?.() || false;
    return primary || fallback;
  }

  leaveGpu() { return this.primary?.leaveGpu?.() || false; }

  release() {
    const primary = this.primary?.release?.() || false;
    const fallback = this.fallback?.release?.() || false;
    return primary || fallback;
  }

  shutdown() {
    const primary = this.primary?.shutdown?.() || false;
    const fallback = this.fallback?.shutdown?.() || false;
    return primary || fallback;
  }
}

// #endregion

module.exports = { FallbackSpeechService };
