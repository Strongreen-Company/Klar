/* Klar — fila de voz (roda no background, junto do tts-compat.js do Laut).
 * - fala pelo chrome.tts (Chrome) ou speechSynthesis (Firefox), que não exigem clique na página;
 * - se o texto acumular, junta tudo numa fala só e acelera um pouco (em vez de ficar para trás);
 * - descarta o que ficou velho demais;
 * - se o navegador "esquecer" de avisar que a fala acabou, não trava a fila. */
(function (raiz) {
  "use strict";

  class Fala {
    constructor(opc = {}, deps = {}) {
      this.opc = Object.assign({
        voz: "", lang: "pt-BR", taxa: 1.1, volume: 1, maxIdadeMs: 20000,
        aoAtividade: () => {},     // true quando começa a falar, false quando a fila esvazia
        aoErro: () => {},
      }, opc);
      this.motor = deps.motor || raiz.lautTTS;
      this.agora = deps.agora || (() => Date.now());
      this.setT = deps.setTimeout || ((f, ms) => setTimeout(f, ms));
      this.clearT = deps.clearTimeout || ((id) => clearTimeout(id));
      this.fila = [];
      this.falando = false;        // há atividade (falando ou com fila)
      this._emFala = false;        // há uma fala em andamento no navegador
      this.geracao = 0;            // muda quando paramos, para ignorar eventos de falas antigas
      this.ultima = "";
      this.wd = null;
    }

    configurar(opc) { Object.assign(this.opc, opc); }

    falar(texto) {
      this.fila.push({ t: this.agora(), texto });
      this._proxima();
    }

    parar() {
      this.geracao++;
      this.fila = [];
      this._emFala = false;
      if (this.wd) this.clearT(this.wd);
      try { this.motor.stop(); } catch (e) { /* ignora */ }
      this._atividade(false);
    }

    _atividade(ativa) {
      if (this.falando === ativa) return;
      this.falando = ativa;
      try { this.opc.aoAtividade(ativa); } catch (e) { /* ignora */ }
    }

    _proxima() {
      if (this._emFala || !this.fila.length) {
        if (!this._emFala && !this.fila.length) this._atividade(false);
        return;
      }
      const agora = this.agora();
      const itens = this.fila.splice(0).filter((i) => agora - i.t <= this.opc.maxIdadeMs);
      if (!itens.length) { this._atividade(false); return; }
      const texto = itens.map((i) => i.texto).join(" ");
      const boost = Math.min(0.4, (itens.length - 1) * 0.15);        // acumulou? fala mais rápido

      const g = this.geracao;
      let fim = false;
      const terminar = (erro) => {
        if (fim || g !== this.geracao) return;
        fim = true;
        if (this.wd) this.clearT(this.wd);
        this._emFala = false;
        if (erro) { try { this.opc.aoErro(String(erro)); } catch (e) { /* ignora */ } }
        this._proxima();
      };
      const opts = {
        rate: Math.max(0.5, Math.min(2, Number(this.opc.taxa) + boost)),
        volume: Math.max(0, Math.min(1, Number(this.opc.volume))),
        onEvent: (e) => {
          if (!e) return;
          if (e.type === "end" || e.type === "interrupted" || e.type === "cancelled") terminar(null);
          else if (e.type === "error") terminar(e.errorMessage || "erro de voz");
        },
      };
      if (this.opc.voz) opts.voiceName = this.opc.voz;
      else if (this.opc.lang) opts.lang = this.opc.lang;

      this._emFala = true;
      this._atividade(true);
      this.ultima = texto;
      // se o navegador não avisar o fim, destrava depois de um tempo proporcional ao texto
      this.wd = this.setT(() => {
        try { this.motor.stop(); } catch (e) { /* ignora */ }
        terminar("tempo");
      }, 8000 + texto.length * 120);
      try { this.motor.speak(texto, opts); } catch (e) { terminar(e && e.message ? e.message : "erro de voz"); }
    }
  }

  const api = { Fala };
  raiz.KlarFala = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
