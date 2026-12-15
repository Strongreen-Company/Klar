const fs = require("fs"), vm = require("vm"), path = require("path");
const DIR = process.env.KLAR_DIR || path.join(__dirname, ".."); let ok = 0, falhas = 0;
const t = (n, c, x = "") => { (c ? ok++ : falhas++); console.log(`  ${c ? "OK  " : "FALHA"} ${n}${x ? "  " + x : ""}`); };
const esperar = (ms = 5) => new Promise((r) => setTimeout(r, ms));
function el() { const e = { value: "", checked: false, hidden: false, disabled: false, textContent: "", innerHTML: "", opcoes: [], ouvintes: {},
  add(o) { e.opcoes.push(o); if (e.value === "" && e.opcoes.length === 1) e.value = o.value; }, addEventListener(t, f) { (e.ouvintes[t] ||= []).push(f); },
  disparar(t, extra = {}) { return Promise.all((e.ouvintes[t] || []).map((f) => f({ target: e, ...extra }))); } }; return e; }
function ambiente({ translator = undefined, firefox = false, armazenado = {}, vozes = [{ voiceName: "Voz A", lang: "pt-BR", remote: false }, { voiceName: "Voz Online", lang: "pt-BR", remote: true }, { voiceName: "Voice C", lang: "en-US" }], tabsResp = null, bg = () => ({}) } = {}) {
  const els = {}; const doc = { getElementById: (id) => (els[id] ||= el()) };
  const guardado = { ...armazenado }, falas = [], enviadas = [], msgsAba = [], janelas = []; let fechou = false;
  const chromeF = { storage: { local: { get: async (k) => { const r = {}; for (const c of [].concat(k)) if (c in guardado) r[c] = guardado[c]; return r; }, set: async (o) => Object.assign(guardado, o) } },
    tabs: { query: async () => [{ id: 3 }], sendMessage: async (id, m) => { msgsAba.push(m); if (tabsResp) return tabsResp(m); return { host: "meet.google.com", elementos: 1, lido: "texto lido na legenda", traducao: "nenhuma" }; } },
    runtime: { sendMessage: async (m) => { enviadas.push(m); return bg(m); }, getURL: (u) => "chrome-extension://klar/" + u }, windows: { create: async (o) => { janelas.push(o); return {}; } }, tts: { speak: (txt, o) => falas.push({ txt, o }), stop() {}, getVoices: () => vozes } };
  const sb = { document: doc, chrome: chromeF, console, Intl, Option: class { constructor(text, value) { this.text = text; this.value = value; } }, setInterval: () => 1, clearInterval: () => {}, setTimeout: (f) => 1, window: { close: () => { fechou = true; } } };
  sb.self = sb; sb.window.self = sb; if (translator) sb.Translator = translator; if (firefox) sb.browser = { runtime: { getBrowserInfo: () => {} } };
  const ctx = vm.createContext(sb); vm.runInContext(fs.readFileSync(DIR + "/i18n.js", "utf8"), ctx); vm.runInContext(fs.readFileSync(DIR + "/tts-compat.js", "utf8"), ctx); vm.runInContext(fs.readFileSync(DIR + "/popup.js", "utf8"), ctx, { filename: "popup.js" });
  return { els, janelas, guardado, falas, enviadas, msgsAba, fechou: () => fechou };
}
(async () => {
  console.log("popup.js — teste de fumaça com DOM simulado");
  {
    const P = ambiente(); await esperar(30);
    t("abre sem erro e mostra o status da página", P.els.status.textContent.includes("Lendo 1 elemento(s) em meet.google.com"), P.els.status.textContent);
    t("lista os idiomas (1 'não traduzir' + 12)", P.els.origem.opcoes.length === 13 && P.els.destino.opcoes.length === 12);
    t("voz: só as do idioma falado (pt) + automática; marca 'online'", P.els.voz.opcoes.length === 3 && P.els.voz.opcoes.some((o) => o.text.includes("online")), JSON.stringify(P.els.voz.opcoes.map((o) => o.text)));
    P.els.ativo.checked = false; await P.els.ativo.disparar("change");
    t("liga/desliga grava na configuração", P.guardado.klar.ativo === false);
    P.els.taxa.value = "1.5"; await P.els.taxa.disparar("input"); t("velocidade grava e mostra o valor", P.guardado.klar.taxa === 1.5 && P.els.vTaxa.textContent === "1,50×");
    P.els.manter.checked = false; await P.els.manter.disparar("change"); P.els.glossario.value = "Acme, OKR"; await P.els.glossario.disparar("input");
    t("termos: opção e glossário gravam", P.guardado.klar.manterTermos === false && P.guardado.klar.glossario === "Acme, OKR");
    P.els.voz.value = "Voz A"; await P.els.voz.disparar("change"); t("escolher a voz grava por idioma", P.guardado.klar.voiceByLang.pt === "Voz A");
    await P.els.testar.disparar("click"); t("'Testar a voz' fala a amostra com a voz escolhida", P.falas.length === 1 && P.falas[0].txt.includes("Klar") && P.falas[0].o.voiceName === "Voz A");
    await P.els.escolher.disparar("click"); t("'Escolher' manda o comando à página e fecha o painel", P.msgsAba.some((m) => m.tipo === "escolher") && P.fechou());
    await P.els.limpar.disparar("click"); t("'Limpar' manda o comando à página", P.msgsAba.some((m) => m.tipo === "limpar"));
  }
  {
    const P = ambiente({ tabsResp: async () => { throw new Error("sem receptor"); } }); await esperar(30);
    t("sem legenda/site não permitido: mostra a explicação", P.els.status.textContent.includes("Nenhuma legenda escolhida"));
    await P.els.escolher.disparar("click"); t("'Escolher' num site não permitido avisa em vez de fechar", !P.fechou() && P.els.status.textContent.includes("não é um dos permitidos"));
  }
  {
    const baixados = []; const T = { availability: async () => "downloadable", create: async (par) => { baixados.push(par); return { destroy() {} }; } };
    const P = ambiente({ translator: T, armazenado: { klar: { origem: "en", destino: "pt" } } }); await esperar(30);
    t("Chrome com idioma por baixar: mostra a nota e o botão 'Baixar idioma'", P.els.trDownload.hidden === false && P.els.trNote.textContent.includes("Falta baixar"), P.els.trNote.textContent);
    await P.els.trDownload.disparar("click");
    t("clicar em baixar abre a janela de download (o clique e o download acontecem lá, não no painel)", P.janelas.length === 1 && P.janelas[0].type === "popup" && P.janelas[0].url === "chrome-extension://klar/baixar.html?de=en&para=pt" && baixados.length === 0, JSON.stringify(P.janelas));
  }
  {
    const T = { availability: async () => "available", create: async () => ({ destroy() {} }) };
    const P = ambiente({ translator: T, armazenado: { klar: { origem: "en", destino: "pt" } } }); await esperar(30);
    t("idioma já baixado: mostra que roda no computador, sem botão", P.els.trDownload.hidden === true && P.els.trNote.textContent.includes("não sai dele"));
    P.els.origem.value = ""; await P.els.origem.disparar("change"); t("origem 'não traduzir': some a nota de tradução", P.els.trNote.hidden === true && P.guardado.klar.origem === "");
  }
  {
    const pedidos = [];
    const P = ambiente({ firefox: true, armazenado: { klar: { origem: "en", destino: "pt" } }, bg: (m) => { pedidos.push(m.type); return m.type === "bergamot-status" ? { state: "needs-download", bytes: 31457280 } : { ok: true, progress: null }; } });
    await esperar(30);
    t("Firefox: consulta o Bergamot e mostra o tamanho a baixar", pedidos.includes("bergamot-status") && P.els.trNote.textContent.includes("30 MB") && P.els.trDownload.hidden === false, P.els.trNote.textContent);
    await P.els.trDownload.disparar("click"); await esperar(10);
    t("Firefox: 'Baixar idioma' chama o download do Bergamot", pedidos.includes("bergamot-download"));
  }
  {
    // painel reaberto com o download ainda correndo no background: mostra "continua sozinho" e não oferece baixar de novo
    const P = ambiente({ firefox: true, armazenado: { klar: { origem: "en", destino: "pt" } }, bg: (m) => m.type === "bergamot-progress" ? { ok: true, progress: { loaded: 5, total: 10 } } : { state: "needs-download", bytes: 31457280 } });
    await esperar(30);
    t("Firefox: painel reaberto no meio do download mostra que segue em segundo plano", P.els.trNote.textContent.includes("fechar o painel") && P.els.trDownload.hidden === true, P.els.trNote.textContent);
  }
  {
    const P = ambiente({ armazenado: { klar: { origem: "en", destino: "pt" } } }); await esperar(30);
    t("Chrome sem Translator API: avisa que precisa do Chrome 138+", P.els.trNote.textContent.includes("Chrome 138"), P.els.trNote.textContent);
  }
  console.log(`\nResultado: ${ok} ok, ${falhas} falha(s)`); process.exit(falhas ? 1 : 0);
})();
