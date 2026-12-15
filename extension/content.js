/* Klar — roda dentro das páginas permitidas (ver manifest.json).
 * Você escolhe com o mouse qual elemento é a legenda; a cada 0,4 s o Klar lê o texto dele, descarta o que já falou,
 * traduz o texto novo no seu computador (se pedido), mantém os termos técnicos em inglês e manda o background falar. */
(() => {
  "use strict";
  if (window.__klarContent || !globalThis.KlarRastreador || !globalThis.KlarTermos) return;
  window.__klarContent = true;

  const api = globalThis.browser || globalThis.chrome;
  const IS_FF = /Firefox\//.test(navigator.userAgent);
  const { Rastreador } = globalThis.KlarRastreador;
  const { ProtetorTermos, TERMOS_TECNICOS } = globalThis.KlarTermos;
  const AMARELO = "#FBAD18";
  const CHAVE = "klar";                                   // configurações gerais (o painel grava)
  const chaveSel = "klar_sel:" + location.hostname;       // legenda escolhida, por site (cada frame cuida da sua)
  const padrao = {
    ativo: true, taxa: 1.1, volume: 1, estavel: 1.0,
    origem: "", destino: "pt",                            // origem "" = já está no idioma que será falado
    manterTermos: true, glossario: "",
  };

  let cfg = { ...padrao };
  let seletor = "";
  let rast = null, rastChave = "";
  let ultimoTexto = "", nElementos = 0, ultimaFala = "";
  let timer = null;

  // ---------- avisos na página ----------
  function aviso(msg) {
    const d = document.createElement("div");
    d.textContent = msg;
    d.style.cssText = "all:initial;position:fixed;z-index:2147483647;left:50%;top:14px;transform:translateX(-50%);" +
      `background:${AMARELO};color:#101114;font:600 14px/1.3 system-ui,sans-serif;padding:8px 14px;border-radius:8px;` +
      "box-shadow:0 2px 10px rgba(0,0,0,.35);pointer-events:none;max-width:80vw;text-align:center";
    (document.documentElement || document.body).appendChild(d);
    setTimeout(() => d.remove(), 6000);
  }

  // ---------- tradução (no computador) ----------
  // Chrome: Translator API, direto na página. Firefox: Bergamot, que roda no background (pedimos por mensagem).
  const MSG_TRADUCAO = {
    "needs-download": "Klar: falta baixar o idioma de tradução. Abra o painel do Klar e clique em “Baixar idioma”.",
    "unavailable": "Klar: este par de idiomas não está disponível no seu computador.",
    "no-api": "Klar: o tradutor do Chrome não está disponível aqui (precisa do Chrome 138+ no computador e de página https).",
    "failed": "Klar: a tradução falhou. Tente de novo.",
  };
  let trader = null, trChave = "", trErro = "", trProxima = 0, trAvisoEm = 0;

  function fecharTradutor() {
    if (trader && trader.fechar) trader.fechar();
    trader = null; trChave = ""; trErro = "";
  }

  async function prepararTradutor() {
    const { origem, destino } = cfg;
    const chave = `${origem}>${destino}`;
    if (!origem || origem === destino) { fecharTradutor(); return; }
    if (trader && trChave === chave) return;
    if (trChave === chave && trErro && Date.now() < trProxima) return;   // não insiste a cada frase
    fecharTradutor();
    trChave = chave;
    try {
      if ("Translator" in self) {
        const par = { sourceLanguage: origem, targetLanguage: destino };
        const disp = await Translator.availability(par);
        if (disp === "unavailable") trErro = "unavailable";
        else if (disp !== "available") trErro = "needs-download";      // baixar precisa de clique: o painel cuida disso
        else {
          const t = await Translator.create(par);
          trader = { traduzir: (txt) => t.translate(txt), fechar: () => { try { t.destroy(); } catch { /* ignora */ } } };
        }
      } else if (IS_FF) {
        const st = await api.runtime.sendMessage({ type: "bergamot-status", from: origem, to: destino });
        if (!st || st.state === "error") trErro = "failed";
        else if (st.state === "unavailable") trErro = "unavailable";
        else if (st.state === "needs-download") trErro = "needs-download";
        else {
          trader = {
            async traduzir(txt) {
              const r = await api.runtime.sendMessage({ type: "bergamot-translate", from: origem, to: destino, text: txt });
              if (!r || !r.ok) throw new Error((r && r.error) || "falhou");
              return r.text;
            },
          };
        }
      } else {
        trErro = "no-api";
      }
    } catch {
      trErro = "failed";
    }
    if (!trader) trProxima = Date.now() + 5000;
  }

  // Termos técnicos ficam em inglês: o do seu glossário + a lista padrão (se a opção estiver ligada)
  let protetor = null, protChave = "";
  function obterProtetor() {
    const chave = `${cfg.manterTermos}|${cfg.glossario}`;
    if (!protetor || protChave !== chave) {
      const meus = String(cfg.glossario || "").split(/[,;\n]/).map((t) => t.trim()).filter(Boolean);
      protetor = new ProtetorTermos([...meus, ...(cfg.manterTermos ? TERMOS_TECNICOS : [])]);
      protChave = chave;
    }
    return protetor;
  }

  async function traduzirComTermos(texto) {
    const prot = obterProtetor();
    const { texto: protegido, mapa } = prot.proteger(texto);
    if (!mapa.size) return String(await trader.traduzir(texto)).trim();
    const traduzido = String(await trader.traduzir(protegido)).trim();
    const volta = prot.restaurar(traduzido, mapa);
    if (volta !== null) return volta;
    return prot.corrigir(String(await trader.traduzir(texto)).trim(), texto);   // a palavra-código se perdeu: tradução normal
  }

  function avisarTraducao() {
    if (Date.now() - trAvisoEm < 30000) return;
    trAvisoEm = Date.now();
    aviso(MSG_TRADUCAO[trErro] || MSG_TRADUCAO.failed);
  }

  // Uma frase por vez, na ordem em que apareceram (a tradução é assíncrona)
  let cadeia = Promise.resolve();
  function entregar(texto) {
    cadeia = cadeia.then(() => processar(texto)).catch(() => {});
  }

  async function processar(texto) {
    let saida = texto;
    if (cfg.origem && cfg.origem !== cfg.destino) {
      await prepararTradutor();
      if (!trader) { avisarTraducao(); return; }          // sem tradutor: não fala em outro idioma
      try {
        saida = await traduzirComTermos(texto);
      } catch {
        trErro = "failed";
        avisarTraducao();
        return;
      }
      if (!saida) return;
    }
    ultimaFala = saida;
    try { await api.runtime.sendMessage({ type: "klar-falar", text: saida }); } catch { /* background acordando: ignora */ }
  }

  // ---------- leitura da legenda ----------
  function lerSelecionados() {
    if (!seletor) return "";
    let els;
    try { els = document.querySelectorAll(seletor); } catch (e) { return ""; }
    nElementos = els.length;
    return Array.from(els).map((e) => e.innerText || e.textContent || "").join("\n");
  }

  function tick() {
    if (!cfg.ativo || !seletor) return;
    const chave = seletor + "|" + cfg.estavel;
    if (!rast || rastChave !== chave) {                   // mudou a legenda ou o tempo: recomeça (o que já está na tela não é repetido)
      rast = new Rastreador({ estavel: cfg.estavel, ocioso: cfg.estavel + 0.4 });
      rastChave = chave;
    }
    ultimoTexto = lerSelecionados();
    const novo = rast.atualizar(ultimoTexto, performance.now() / 1000);
    if (novo) entregar(novo);
  }

  function aplicar(anterior) {
    if (anterior && (anterior.origem !== cfg.origem || anterior.destino !== cfg.destino)) fecharTradutor();
    if (!cfg.ativo) rast = null;
    const deveRodar = cfg.ativo && !!seletor;
    if (deveRodar && !timer) timer = setInterval(tick, 400);
    if (!deveRodar && timer) { clearInterval(timer); timer = null; }
  }

  // ---------- escolher a legenda com o mouse ----------
  let picker = null;

  const idEstavel = (id) => id && id.length <= 40 && !/\d{3,}/.test(id) && !/^[a-f0-9-]{16,}$/i.test(id);
  const classeEstavel = (c) => c.length <= 40 && !/\d{3,}/.test(c) && !/^(css|sc|jsx|emotion)-/i.test(c) && !/^_/.test(c);
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, "\\$&"));

  function descrever(no) {
    const tag = no.tagName.toLowerCase();
    if (no.id && idEstavel(no.id)) return "#" + esc(no.id);
    let s = tag;
    for (const a of ["data-testid", "data-test", "data-qa", "data-id", "role", "aria-label"]) {
      const v = no.getAttribute && no.getAttribute(a);
      if (v && v.length <= 40) { s += `[${a}="${v.replace(/["\\]/g, "\\$&")}"]`; break; }
    }
    const classes = Array.from(no.classList || []).filter(classeEstavel).slice(0, 2);
    return s + classes.map((c) => "." + esc(c)).join("");
  }

  function consulta(sel) {
    try { return Array.from(document.querySelectorAll(sel)); } catch (e) { return []; }
  }

  /* Monta um seletor CSS curto e estável para o elemento (ou para um grupo pequeno de elementos parecidos, como linhas de legenda). */
  function gerarSeletor(el) {
    const partes = [];
    let no = el;
    for (let nivel = 0; no && no.nodeType === 1 && no !== document.documentElement && nivel < 6; nivel++, no = no.parentElement) {
      partes.unshift(descrever(no));
      const sel = partes.join(" ");
      const achados = consulta(sel);
      if (achados.includes(el) && achados.length <= 6) return sel;
      if (partes[0].startsWith("#")) break;               // um id já ancora o caminho
    }
    // plano B (mais frágil): caminho por posição
    const caminho = [];
    for (no = el; no && no.nodeType === 1 && no !== document.documentElement; no = no.parentElement) {
      const irmaos = no.parentElement ? Array.from(no.parentElement.children).filter((x) => x.tagName === no.tagName) : [no];
      caminho.unshift(no.tagName.toLowerCase() + (irmaos.length > 1 ? `:nth-of-type(${irmaos.indexOf(no) + 1})` : ""));
      if (caminho.length >= 8) break;
    }
    return caminho.join(" > ");
  }

  function pararSeletor() {
    if (!picker) return;
    clearTimeout(picker.tempo);
    for (const [tipo, fn] of picker.ouvintes) document.removeEventListener(tipo, fn, true);
    picker.caixa.remove();
    if (picker.dica) picker.dica.remove();
    for (const f of picker.est.fixas) f.remove();
    picker = null;
  }

  /* Escolha com o mouse. Clique escolhe e termina; Shift+clique ADICIONA e continua (a legenda pode ter várias
   * linhas em elementos diferentes); Enter termina; Backspace desfaz o último; ↑/↓ muda o elemento; Esc cancela. */
  function iniciarSeletor() {
    if (picker) return;
    const base = (borda, fundo, z, extra = "") => `all:initial;position:fixed;z-index:${z};pointer-events:none;border:3px ${borda} ${AMARELO};` +
      `background:${fundo};box-sizing:border-box;${extra}`;
    const caixa = document.createElement("div");
    caixa.style.cssText = base("solid", "rgba(251,173,24,.18)", 2147483646, "display:none");
    (document.documentElement || document.body).appendChild(caixa);
    let dica = null;
    if (window === window.top) {
      dica = document.createElement("div");
      dica.textContent = "Klar: clique na legenda. Shift+clique adiciona mais uma, Enter termina, Backspace desfaz. ↑ escolhe o elemento de fora, Esc cancela.";
      dica.style.cssText = "all:initial;position:fixed;z-index:2147483647;left:50%;top:14px;transform:translateX(-50%);" +
        `background:#101114;color:${AMARELO};font:600 14px/1.3 system-ui,sans-serif;padding:8px 14px;border-radius:8px;` +
        `border:2px solid ${AMARELO};pointer-events:none;max-width:80vw;text-align:center`;
      (document.documentElement || document.body).appendChild(dica);
    }
    const est = { atual: null, pilha: [], escolhidos: [], fixas: [] };

    const posicionar = (box, el) => {
      const r = el.getBoundingClientRect();
      Object.assign(box.style, { display: "block", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    };
    const marcar = (el) => { est.atual = el; posicionar(caixa, el); };
    const reposicionar = () => est.escolhidos.forEach((el, i) => posicionar(est.fixas[i], el));
    const mover = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      reposicionar();                                      // a página pode ter rolado ou mudado
      if (!el || el === caixa || el === dica || el === est.atual) return;
      est.pilha = [];
      marcar(el);
    };
    const adicionar = (el) => {
      if (!el || est.escolhidos.includes(el)) return;
      const f = document.createElement("div");
      f.style.cssText = base("dashed", "rgba(251,173,24,.32)", 2147483645, "display:none");
      (document.documentElement || document.body).appendChild(f);
      est.escolhidos.push(el);
      est.fixas.push(f);
      posicionar(f, el);
    };
    const desfazer = () => { if (est.escolhidos.length) { est.escolhidos.pop(); est.fixas.pop().remove(); } };
    const finalizar = () => {
      const lista = est.escolhidos.length ? est.escolhidos : (est.atual ? [est.atual] : []);
      if (!lista.length) return;
      const sel = [...new Set(lista.map(gerarSeletor))].join(", ");   // lista de seletores: cada parte acha uma ou mais linhas
      const n = consulta(sel).length;
      pararSeletor();
      api.storage.local.set({ [chaveSel]: sel, klar_picker_fim: Date.now() });
      aviso(`Klar: legenda escolhida (${n} elemento${n === 1 ? "" : "s"}). A partir de agora o que aparecer nela será falado.`);
    };

    const bloquear = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
    const clicar = (e) => {
      bloquear(e);
      if (e.type !== "click" || !est.atual) return;
      adicionar(est.atual);
      if (!e.shiftKey) finalizar();                        // sem Shift: escolhe e termina; com Shift: continua escolhendo
    };
    const tecla = (e) => {
      if (e.key === "Escape") { bloquear(e); pararSeletor(); }
      else if (e.key === "Enter") { bloquear(e); finalizar(); }
      else if (e.key === "Backspace") { bloquear(e); desfazer(); }
      else if (e.key === "ArrowUp" && est.atual && est.atual.parentElement) { bloquear(e); est.pilha.push(est.atual); marcar(est.atual.parentElement); }
      else if (e.key === "ArrowDown" && est.pilha.length) { bloquear(e); marcar(est.pilha.pop()); }
    };
    const ouvintes = [["mousemove", mover], ["click", clicar], ["mousedown", bloquear], ["mouseup", bloquear],
      ["pointerdown", bloquear], ["pointerup", bloquear], ["keydown", tecla]];
    for (const [tipo, fn] of ouvintes) document.addEventListener(tipo, fn, true);
    picker = { caixa, dica, est, ouvintes, tempo: setTimeout(pararSeletor, 90000) };
  }

  // ---------- configurações, mensagens do painel ----------
  async function carregar() {
    const r = await api.storage.local.get([CHAVE, chaveSel]);
    cfg = { ...padrao, ...(r[CHAVE] || {}) };
    seletor = r[chaveSel] || "";
    aplicar(null);
  }

  api.storage.onChanged.addListener((mud, area) => {
    if (area !== "local") return;
    const anterior = cfg;
    if (mud[CHAVE]) cfg = { ...padrao, ...(mud[CHAVE].newValue || {}) };
    if (mud[chaveSel]) { seletor = mud[chaveSel].newValue || ""; rast = null; }
    if (mud.klar_picker_fim) pararSeletor();              // outro frame da página já recebeu o clique
    aplicar(anterior);
  });

  api.runtime.onMessage.addListener((msg, remetente, responder) => {
    if (!msg || !msg.klar) return;
    if (msg.tipo === "escolher") { iniciarSeletor(); responder({ ok: true }); return; }   // sempre responde: no Chrome, sem resposta a chamada falha
    if (msg.tipo === "limpar") { api.storage.local.remove(chaveSel); responder({ ok: true }); return; }
    if (msg.tipo === "status" && seletor) {                // só o frame que tem a legenda responde
      responder({
        host: location.hostname, seletor, elementos: nElementos, lido: ultimoTexto.slice(-160),
        ultimaFala: ultimaFala.slice(-120),
        traducao: cfg.origem && cfg.origem !== cfg.destino ? (trader ? "ok" : trErro || "preparando") : "nenhuma",
      });
    }
  });

  carregar();
})();
