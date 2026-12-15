// Laut/Klar — voz compatível com Chrome e Firefox.
// Chrome: usa chrome.tts (como sempre). Firefox: não tem chrome.tts, então usa a
// Web Speech API (speechSynthesis). O resto do código só conversa com `lautTTS`.
(function (root) {
  const hasChromeTts =
    typeof chrome !== "undefined" && chrome.tts && typeof chrome.tts.speak === "function";

  let current = null; // mantém a fala atual referenciada (evita coleta de lixo antes do fim)

  function webVoices() {
    return new Promise((resolve) => {
      const synth = root.speechSynthesis;
      if (!synth) return resolve([]);
      const list = () => synth.getVoices().map((v) => ({ voiceName: v.name, lang: v.lang, remote: !v.localService }));
      if (synth.getVoices().length) return resolve(list());
      // as vozes do Firefox podem chegar depois: espera o evento (no máximo 1,5 s)
      let timer = null;
      const done = () => {
        clearTimeout(timer);
        synth.removeEventListener("voiceschanged", done);
        resolve(list());
      };
      synth.addEventListener("voiceschanged", done);
      timer = setTimeout(done, 1500);
    });
  }

  function webSpeak(text, opts) {
    const synth = root.speechSynthesis;
    const emit = (e) => { try { if (opts.onEvent) opts.onEvent(e); } catch (_) { /* ignora */ } };
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") {
      emit({ type: "error", errorMessage: "sem-sintese-de-voz" });
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.rate = Math.min(10, Math.max(0.1, Number(opts.rate) || 1));
    const voice = opts.voiceName ? synth.getVoices().find((v) => v.name === opts.voiceName) : null;
    if (voice) { u.voice = voice; u.lang = voice.lang; }
    else if (opts.lang) u.lang = opts.lang;

    u.onstart = () => emit({ type: "start" });
    u.onboundary = (ev) => {
      if (ev.name && ev.name !== "word") return;
      const i = ev.charIndex || 0;
      let len = ev.charLength;
      if (!len) { const m = /\S+/.exec(text.slice(i)); len = m ? m[0].length : 0; }
      emit({ type: "word", charIndex: i, length: len });
    };
    u.onend = () => emit({ type: "end" });
    u.onerror = (ev) => {
      // cancelar a fala de propósito (pausar, pular, parar) não é erro
      if (ev.error === "canceled" || ev.error === "interrupted") return;
      emit({ type: "error", errorMessage: ev.error });
    };

    current = u;
    synth.cancel();
    synth.speak(u);
  }

  root.lautTTS = hasChromeTts
    ? {
        native: true,
        speak: (text, opts) => chrome.tts.speak(text, opts),
        stop: () => chrome.tts.stop(),
        getVoices: () => Promise.resolve(chrome.tts.getVoices()),
      }
    : {
        native: false,
        speak: webSpeak,
        stop: () => { try { if (root.speechSynthesis) root.speechSynthesis.cancel(); } catch (_) { /* ignora */ } },
        getVoices: webVoices,
      };
})(typeof self !== "undefined" ? self : globalThis);
