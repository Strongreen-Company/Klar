/* Klar — rastreador de legenda. Porta do legendas_tela.py (mesma lógica já testada).
 * Recebe o texto da legenda a cada ciclo e devolve só o que ainda não foi falado.
 * Sem dependências: roda no navegador e no Node. */
(function (raiz) {
  "use strict";

  const canon = (p) => p.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^0-9a-z]/g, "");
  const ROTULO = /^\s*\p{L}[\p{L}\p{N}_.'’\- ]{0,40}\s*\([^)]{1,32}\)\s*:?\s*$/u;   // "Fulano (usuario)"
  const ROTULO2 = /^\s*\p{L}[\p{L}\p{N}_.'’\- ]{0,30}:\s*$/u;                       // "Fulano:"
  const UMA_LETRA = new Set(["a", "e", "o"]);
  const LIXO = "|_~`*#\\/[]{}<>";

  function tirarLixo(t) {
    let i = 0, j = t.length;
    while (i < j && LIXO.includes(t[i])) i++;
    while (j > i && LIXO.includes(t[j - 1])) j--;
    return t.slice(i, j);
  }

  function lcsTam(a, b) {
    let ant = new Array(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      const atual = new Array(b.length + 1).fill(0);
      for (let j = 1; j <= b.length; j++) {
        atual[j] = a[i - 1] === b[j - 1] ? ant[j - 1] + 1 : Math.max(ant[j], atual[j - 1]);
      }
      ant = atual;
    }
    return ant[b.length];
  }

  /* iguais, ou quase iguais (1 letra diferente). Palavras curtas só valem se idênticas. */
  function parecidas(a, b) {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
    return (2 * lcsTam(a, b)) / (a.length + b.length) >= 0.75;
  }

  function quaseIgual(a, b) {
    if (parecidas(a, b)) return true;
    if (a.length !== b.length || a.length < 2) return false;
    let dif = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) dif++;
    return dif === 1;
  }

  const terminaFrase = (p) => /[.?!…]$/.test(p.replace(/["')»”]+$/, ""));

  /* Alinha (por conteúdo, na ordem) duas listas de chaves. Devolve Map(índice em `novas` -> índice em `antigas`). */
  function alinhar(antigas, novas) {
    const n = antigas.length, m = novas.length;
    const igual = (i, j) => parecidas(antigas[i], novas[j]);
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = igual(i, j) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const mapa = new Map();
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (igual(i, j) && dp[i][j] === dp[i + 1][j + 1] + 1) { mapa.set(j, i); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
      else j++;
    }
    return mapa;
  }

  const melhorVariante = (e) => {
    let melhor = null, n = -1;
    for (const [p, c] of e.variantes) if (c > n) { melhor = p; n = c; }
    return melhor;
  };

  class Rastreador {
    constructor(opc = {}) {
      this.estavel = opc.estavel ?? 1.2;       // segundos que o texto precisa ficar igual antes de ser falado
      this.ocioso = opc.ocioso ?? 1.6;         // sem mudar por este tempo: fala o que sobrou
      this.minPalavras = opc.minPalavras ?? 5;
      this.ignorar = (opc.ignorar || []).map((p) => new RegExp(p, "i"));
      this.hist = [];                          // chaves das palavras já entregues
      this.pend = [];                          // {p, c, desde, variantes}
      this.ultimaMudanca = 0;
      this.semeado = false;
      this.nVisiveis = 0;
    }

    limpar(texto) {
      if (!texto) return [];
      const linhas = [];
      for (let linha of String(texto).split(/\r?\n/)) {
        linha = linha.trim();
        if (!linha || ROTULO.test(linha) || ROTULO2.test(linha)) continue;
        if (this.ignorar.some((r) => r.test(linha))) continue;
        linhas.push(linha);
      }
      const palavras = [];
      for (const tok of linhas.join(" ").split(/\s+/)) {
        const t = tirarLixo(tok);
        const c = canon(t);
        if (!c || (c.length === 1 && !UMA_LETRA.has(c) && !/^\d$/.test(c))) continue;
        palavras.push(t);
      }
      return palavras;
    }

    /* Índice, no texto da tela, da primeira palavra nova (0 = a tela é toda nova). */
    ondeComecaONovo(chaves) {
      const h = this.hist;
      if (!h.length || !chaves.length) return 0;
      for (let m = Math.min(8, h.length); m >= 2; m--) {
        for (let sumiram = 0; sumiram < 4; sumiram++) {
          if (h.length - sumiram < m) break;
          const alvo = h.slice(h.length - sumiram - m, h.length - sumiram);
          const minimo = Math.max(2, Math.ceil(0.7 * m));
          let melhor = null;
          for (let ini = 0; ini + m <= chaves.length; ini++) {
            if (m < 4 && ini > 2) break;
            let pont = 0;
            for (let k = 0; k < m; k++) if (parecidas(alvo[k], chaves[ini + k])) pont++;
            if (pont >= minimo && (melhor === null || pont >= melhor[0])) melhor = [pont, ini + m];
          }
          if (melhor) {
            let pos = melhor[1];
            for (let k = 0; k < sumiram; k++) {
              if (pos < chaves.length && quaseIgual(h[h.length - sumiram + k], chaves[pos])) pos++;
              else break;
            }
            return pos;
          }
        }
      }
      // Trava: se quase todas as palavras longas da tela já foram faladas, não é texto novo.
      const longas = [];
      chaves.forEach((c, i) => { if (c.length >= 5) longas.push(i); });
      if (longas.length >= 5) {
        const conhecidas = new Set(h);
        const ja = longas.filter((i) => conhecidas.has(chaves[i]) ||
          h.some((k) => k[0] === chaves[i][0] && parecidas(chaves[i], k)));
        if (ja.length >= 0.7 * longas.length) return ja[ja.length - 1] + 1;
      }
      return 0;
    }

    /* `agora` em segundos. Devolve o texto novo a falar, ou null. */
    atualizar(texto, agora) {
      const palavras = this.limpar(texto);
      this.nVisiveis = palavras.length;
      if (!palavras.length) return this._soltar(agora);
      const chaves = palavras.map(canon);
      if (!this.semeado) {                     // primeira leitura: já estava na tela, não repete o passado
        this.semeado = true;
        this._addHist(chaves);
        return null;
      }
      const ini = this.ondeComecaONovo(chaves);
      const nova = palavras.slice(ini).map((p, i) => ({ p, c: chaves[ini + i] }));
      const casados = alinhar(this.pend.map((e) => e.c), nova.map((x) => x.c));
      const usados = new Set(casados.values());
      let saindo;
      if (usados.size) {                       // as que rolaram para fora da tela antes da 1ª que ainda aparece
        const menor = Math.min(...usados);
        saindo = this.pend.filter((e, i) => i < menor && !usados.has(i));
      } else {                                 // nenhuma aparece mais: fala as que já estavam firmes
        saindo = this.pend.filter((e) => agora - e.desde >= this.estavel);
      }
      let mudou = saindo.length > 0 || nova.length !== this.pend.length;
      const novos = nova.map((x, i) => {
        if (casados.has(i)) {
          const e = this.pend[casados.get(i)];
          e.variantes.set(x.p, (e.variantes.get(x.p) || 0) + 1);
          return e;                            // a mesma palavra de antes: mantém a idade
        }
        mudou = true;
        return { p: x.p, c: x.c, desde: agora, variantes: new Map([[x.p, 1]]) };
      });
      this.pend = novos;
      if (mudou) this.ultimaMudanca = agora;
      const antes = this._entregar(saindo);
      const depois = this._soltar(agora);
      return [antes, depois].filter(Boolean).join(" ") || null;
    }

    _addHist(chaves) {
      this.hist.push(...chaves);
      if (this.hist.length > 300) this.hist.splice(0, this.hist.length - 300);
    }

    _entregar(entradas) {
      if (!entradas.length) return null;
      const palavras = entradas.map(melhorVariante);
      this._addHist(palavras.map(canon));
      return palavras.join(" ");
    }

    _comPressa() {   // as não faladas ocupam boa parte da tela: logo vão rolar para fora e se perder
      return this.nVisiveis > 0 && this.pend.length >= 0.55 * this.nVisiveis;
    }

    _soltar(agora) {
      if (!this.pend.length) return null;
      let estaveis = 0;
      for (const e of this.pend) { if (agora - e.desde >= this.estavel) estaveis++; else break; }
      let n;
      if (agora - this.ultimaMudanca >= this.ocioso) n = this.pend.length;       // parou de crescer: tudo
      else if (estaveis >= (this._comPressa() ? 1 : this.minPalavras)) n = estaveis; // prefixo firme
      else if (estaveis && terminaFrase(this.pend[estaveis - 1].p)) n = estaveis;
      else return null;
      return this._entregar(this.pend.splice(0, n));
    }
  }

  const api = { Rastreador, canon, parecidas };
  raiz.KlarRastreador = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
