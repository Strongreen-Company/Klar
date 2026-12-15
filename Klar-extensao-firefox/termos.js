/* Klar — mantém termos técnicos em inglês numa tradução automática.
 * Porta do ProtetorTermos do Klar de computador (engines.py): troca cada termo por uma palavra-código rara, traduz,
 * e devolve o termo original. Se o tradutor estragar a palavra-código, quem chama usa a tradução normal. */
(function (raiz) {
  "use strict";

  // Termos que, no Brasil, normalmente ficam em inglês. Siglas em MAIÚSCULAS só casam em maiúsculas (assim "REST" não pega "rest").
  const TERMOS_TECNICOS = [
    "endpoint", "API", "JSON", "REST", "OpenAPI", "Swagger", "GraphQL", "SDK", "SQL", "XSS",
    "payload", "backend", "frontend", "back-end", "front-end", "framework", "deploy", "webhook",
    "timeout", "bug", "debug", "login", "logout", "firewall", "serverless", "upload", "download",
    "token", "pentest", "fuzzing", "proxy", "pull request", "Docker", "Kubernetes", "GitHub",
  ];

  const TOKENS = ["Zorvak", "Quilmex", "Trebund", "Vaxilo", "Jorbex", "Nuvlar", "Kefroz", "Plimta", "Drovex", "Mirlan"];
  const LETRA_OU_NUM = "\\p{L}\\p{N}_";
  const ENDPOINT_PT = new RegExp("(?<![" + LETRA_OU_NUM + "])pontos?\\s+(?:de\\s+)?(?:extremidade|acesso|termina[cç](?:ão|ões)|finais?|final)(?![" + LETRA_OU_NUM + "])", "giu");

  const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");   // "-" não escapa: fora de [] é literal e "\-" é inválido no modo Unicode
  const ehSigla = (t) => t === t.toUpperCase() && t !== t.toLowerCase();
  // sem depender de "(?i:...)" (só existe em navegadores muito novos): cada letra vira [xX]
  function semCaixa(t) {
    return Array.from(t).map((c) => {
      if (/\s/.test(c)) return "\\s+";
      const min = c.toLowerCase(), mai = c.toUpperCase();
      return min !== mai ? "[" + escapar(min) + escapar(mai) + "]" : escapar(c);
    }).join("");
  }

  class ProtetorTermos {
    constructor(termos) {
      const lista = [...new Set((termos || []).map((t) => String(t).trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
      const partes = lista.map((t) => (ehSigla(t) ? escapar(t) : semCaixa(t)));
      this.re = partes.length
        ? new RegExp("(?<![" + LETRA_OU_NUM + "-])(?:" + partes.join("|") + ")(?:s|es)?(?![" + LETRA_OU_NUM + "-])", "gu")
        : null;
    }

    /* Devolve { texto, mapa } — mapa: Map(palavra-código -> termo original). */
    proteger(texto) {
      const mapa = new Map();
      if (!this.re) return { texto, mapa };
      this.re.lastIndex = 0;
      const out = texto.replace(this.re, (achado) => {
        if (mapa.size >= TOKENS.length) return achado;
        const tok = TOKENS[mapa.size];
        mapa.set(tok, achado);
        return tok;
      });
      return { texto: out, mapa };
    }

    /* Troca as palavras-código pelos termos. Devolve null se alguma não veio exatamente uma vez. */
    restaurar(traduzido, mapa) {
      let saida = traduzido;
      for (const [tok, original] of mapa) {
        const re = new RegExp("(?<![" + LETRA_OU_NUM + "])" + escapar(tok) + "(?![" + LETRA_OU_NUM + "])", "giu");
        if ((saida.match(re) || []).length !== 1) return null;
        saida = saida.replace(re, () => original);
      }
      return saida;
    }

    /* Plano B: se a frase tem "endpoint", desfaz as traduções comuns ("pontos de extremidade"...). */
    corrigir(traduzido, original) {
      const m = new RegExp("(?<![\\w-])endpoints?(?![\\w-])", "i").exec(original);
      return m ? traduzido.replace(ENDPOINT_PT, () => m[0]) : traduzido;
    }
  }

  const api = { TERMOS_TECNICOS, ProtetorTermos };
  raiz.KlarTermos = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
