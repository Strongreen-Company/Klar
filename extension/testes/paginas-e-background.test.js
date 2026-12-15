const fs = require("fs"), vm = require("vm"), path = require("path");
const DIR = process.env.KLAR_DIR || path.join(__dirname, "..");
let ok = 0, falhas = 0;
const t = (nome, cond, extra = "") => { (cond ? ok++ : falhas++); console.log(`  ${cond ? "OK  " : "FALHA"} ${nome}${extra ? "  " + extra : ""}`); };
const esperar = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// ---------------- mini DOM ----------------
class No {
  constructor(tag, { id = "", classes = [], attrs = {}, texto = "" } = {}) { this.tagName = tag.toUpperCase(); this.id = id; this.classList = classes; this.attrs = attrs;
    this.innerText = texto; this.style = {}; this.children = []; this.parentElement = null; this.nodeType = 1; }
  add(f) { f.parentElement = this; this.children.push(f); return f; }
  getAttribute(a) { return this.attrs[a] ?? null; }
  getBoundingClientRect() { return { left: 10, top: 10, width: 100, height: 20 }; }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((x) => x !== this); }
}
function casa(no, c) {
  let m; const re = /^(?:([a-zA-Z][\w-]*)|#((?:\\.|[\w-])+)|\.((?:\\.|[\w-])+)|\[([\w-]+)="((?:\\.|[^"\\])*)"\]|:nth-of-type\((\d+)\))/; let resto = c;
  while (resto) {
    m = re.exec(resto); if (!m) throw new Error("seletor não suportado no teste: " + c);
    const un = (s) => s.replace(/\\(.)/g, "$1");
    if (m[1] && no.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && no.id !== un(m[2])) return false;
    if (m[3] && !no.classList.includes(un(m[3]))) return false;
    if (m[4] && (no.attrs[m[4]] ?? null) !== un(m[5])) return false;
    if (m[6]) { const irm = no.parentElement.children.filter((x) => x.tagName === no.tagName); if (irm.indexOf(no) + 1 !== Number(m[6])) return false; }
    resto = resto.slice(m[0].length);
  }
  return true;
}
function partirVirgulas(sel) {
  const out = []; let atual = "", asp = false, col = 0;
  for (const ch of sel) {
    if (ch === '"') asp = !asp;
    if (!asp && ch === "[") col++;
    if (!asp && ch === "]") col--;
    if (ch === "," && !asp && col === 0) { out.push(atual); atual = ""; } else atual += ch;
  }
  out.push(atual);
  return out.map((x) => x.trim()).filter(Boolean);
}
function consultar(raiz, sel) {
  const alts = partirVirgulas(sel);
  const todos = []; (function varrer(n) { todos.push(n); n.children.forEach(varrer); })(raiz);
  const achados = alts.map((a) => consultarUma(raiz, a));
  return todos.filter((n) => achados.some((l) => l.includes(n)));          // união, na ordem do documento
}
function consultarUma(raiz, sel) {
  const toks = sel.trim().split(/\s+/); const partes = []; let comb = " ";
  for (const tk of toks) { if (tk === ">") comb = ">"; else { partes.push({ comb, c: tk }); comb = " "; } }
  const todos = []; (function varrer(n) { todos.push(n); n.children.forEach(varrer); })(raiz);
  const okk = (no, i) => {
    if (!casa(no, partes[i].c)) return false; if (i === 0) return true;
    if (partes[i].comb === ">") return !!no.parentElement && okk(no.parentElement, i - 1);
    for (let p = no.parentElement; p; p = p.parentElement) if (okk(p, i - 1)) return true; return false;
  };
  return todos.filter((n) => okk(n, partes.length - 1));
}

// ---------------- ambiente do content script ----------------
function ambiente({ storage = {}, hostname = "meet.google.com", firefox = false, Translator = undefined, bgResp = null } = {}) {
  const html = new No("html"), body = html.add(new No("body"));
  const ouvintes = {}, armazenamento = { ...storage }, mudancas = [], intervalos = []; let agoraMs = 0, dataMs = 1e12;
  const enviadas = [];
  const doc = { documentElement: html, body, querySelectorAll: (s) => consultar(html, s), createElement: (tag) => new No(tag),
    addEventListener: (tipo, fn) => { (ouvintes[tipo] ||= []).push(fn); }, removeEventListener: (tipo, fn) => { ouvintes[tipo] = (ouvintes[tipo] || []).filter((x) => x !== fn); },
    elementFromPoint: () => doc.alvo };
  html.appendChild = (n) => html.add(n); body.appendChild = (n) => body.add(n);
  const api = {
    storage: { local: {
      get: async (k) => { const r = {}; for (const ch of [].concat(k)) if (ch in armazenamento) r[ch] = armazenamento[ch]; return r; },
      set: async (o) => { const antes = { ...armazenamento }; Object.assign(armazenamento, o); const mud = {}; for (const ch of Object.keys(o)) mud[ch] = { oldValue: antes[ch], newValue: o[ch] }; mudancas.forEach((fn) => fn(mud, "local")); },
      remove: async (k) => { const antes = armazenamento[k]; delete armazenamento[k]; mudancas.forEach((fn) => fn({ [k]: { oldValue: antes, newValue: undefined } }, "local")); },
    }, onChanged: { addListener: (fn) => mudancas.push(fn) } },
    runtime: { onMessage: { addListener: (fn) => { api.msgFn = fn; } },
      sendMessage: async (m) => { enviadas.push(m); return bgResp ? bgResp(m) : { ok: true }; } },
  };
  class DataFalsa extends Date { static now() { return dataMs; } }
  const sb = { window: null, document: doc, location: { hostname }, performance: { now: () => agoraMs }, console, Date: DataFalsa,
    navigator: { userAgent: firefox ? "Mozilla/5.0 Firefox/140.0" : "Mozilla/5.0 Chrome/140.0" },
    setInterval: (f) => { intervalos.push(f); return intervalos.length; }, clearInterval: (i) => { intervalos[i - 1] = null; },
    setTimeout: () => 1, clearTimeout: () => {}, CSS: { escape: (s) => String(s).replace(/[^\w-]/g, "\\$&") }, chrome: api };
  if (Translator) sb.Translator = Translator;
  sb.window = sb; sb.top = sb; sb.self = sb;
  const ctx = vm.createContext(sb);
  for (const f of ["i18n.js", "rastreador.js", "termos.js", "content.js"]) vm.runInContext(fs.readFileSync(path.join(DIR, f), "utf8"), ctx, { filename: f });
  const falados = () => enviadas.filter((m) => m.type === "klar-falar").map((m) => m.text);
  return { doc, html, body, api, ouvintes, armazenamento, enviadas, falados, ctx, sb,
    avancarData: (ms) => { dataMs += ms; },
    tick: (s) => { agoraMs += s * 1000; intervalos.filter(Boolean).forEach((f) => f()); },
    rodar: async (n = 10, passo = 0.4) => { for (let i = 0; i < n; i++) { agoraMs += passo * 1000; intervalos.filter(Boolean).forEach((f) => f()); await esperar(); await esperar(); } },
    msg: (m) => { let resp; api.msgFn(m, {}, (r) => { resp = r; }); return resp; },
    avisos: () => body.children.filter((n) => n.tagName === "DIV").map((n) => n.textContent ?? n.innerText ?? "") };
}
const traducaoFalsa = (texto) => {                       // "tradutor neural": traduz frases do dicionário e copia palavras-código
  const D = { "check the": "confira os", "through": "através de", "and": "e", "We shipped": "Nós entregamos", "yesterday": "ontem", "the": "o" };
  return Object.entries(D).reduce((a, [k, v]) => a.split(k).join(v), texto);
};
function fakeTranslator({ disp = "available", atraso = () => 0, estraga = false } = {}) {
  const T = { disp, criados: 0, chamadas: [],
    availability: async () => T.disp,
    create: async () => { T.criados++; return { translate: async (txt) => { T.chamadas.push(txt); await esperar(atraso(txt)); return estraga ? "tradução sem palavras-código" : traducaoFalsa(txt); }, destroy() {} }; } };
  return T;
}

(async () => {
  // ======================= A) sem tradução =======================
  console.log("A) content.js — sem tradução: lê, não repete, manda o background falar");
  {
    const leg = new No("div", { classes: ["legenda"], texto: "Fulano (user1)\nO orçamento foi aprovado ontem" });
    const A = ambiente({ storage: { "klar_sel:meet.google.com": ".legenda" } });
    A.body.add(leg); await esperar(); A.tick(0.4);
    t("o que já estava na legenda ao abrir NÃO é falado", A.falados().length === 0);
    leg.innerText = "Fulano (user1)\nO orçamento foi aprovado ontem pela diretoria e precisamos entregar";
    await A.rodar(8);
    t("manda falar só o texto novo, sem o nome de quem fala", A.falados().join(" ").includes("pela diretoria") && !A.falados().join(" ").includes("orçamento") && !A.falados().join(" ").includes("Fulano"), JSON.stringify(A.falados()));
    const r = A.msg({ klar: true, tipo: "status" });
    t("status para o painel: 1 elemento, sem tradução", r && r.elementos === 1 && r.traducao === "nenhuma");
    A.enviadas.length = 0;
    await A.api.storage.local.set({ klar: { ativo: false } }); leg.innerText += " entregar o relatório final até sexta feira"; await A.rodar(8);
    t("desligado: não manda nada", A.falados().length === 0);
  }

  // ======================= B) tradução no Chrome =======================
  console.log("\nB) Chrome: Translator API (inglês -> português), termos técnicos em inglês");
  {
    const T = fakeTranslator();
    const leg = new No("div", { classes: ["legenda"], texto: "caption that is already visible on screen" });
    const A = ambiente({ storage: { "klar_sel:meet.google.com": ".legenda", klar: { origem: "en", destino: "pt" } }, Translator: T });
    A.body.add(leg); await esperar(); A.tick(0.4);
    leg.innerText = "We shipped the API endpoints yesterday and the upload is ready now";
    await A.rodar(10);
    const f = A.falados().join(" ");
    t("traduz antes de mandar falar", f.includes("Nós entregamos") && f.includes("ontem"), JSON.stringify(A.falados()));
    t("mantém 'API endpoints' e 'upload' em inglês", f.includes("API endpoints") && f.includes("upload"), f);
    t("o tradutor recebeu as palavras-código, não os termos", T.chamadas.length > 0 && !T.chamadas.join(" ").includes("endpoints") && T.chamadas.join(" ").includes("Zorvak"));
    t("criou o tradutor uma vez só", T.criados === 1, `criados=${T.criados}`);
    t("status mostra tradução ok", A.msg({ klar: true, tipo: "status" }).traducao === "ok");

    // tradutor estraga as palavras-código: cai na tradução normal
    const T2 = fakeTranslator({ estraga: true });
    const leg2 = new No("div", { classes: ["legenda"], texto: "caption that is already visible on screen" });
    const B = ambiente({ storage: { "klar_sel:meet.google.com": ".legenda", klar: { origem: "en", destino: "pt" } }, Translator: T2 }); B.body.add(leg2); await esperar(); B.tick(0.4);
    leg2.innerText = "check the API endpoints through the proxy and the token please"; await B.rodar(10);
    t("palavra-código estragada: faz uma 2ª tradução normal (nunca fica sem falar)", T2.chamadas.length >= 2 && B.falados().length >= 1, `chamadas=${T2.chamadas.length}`);
  }
  {
    // ordem preservada com tradução assíncrona (a 1ª frase demora mais que a 2ª)
    const T = fakeTranslator({ atraso: (txt) => (txt.includes("We shipped") ? 60 : 5) });
    const leg = new No("div", { classes: ["legenda"], texto: "caption that is already visible on screen" });
    const A = ambiente({ storage: { "klar_sel:meet.google.com": ".legenda", klar: { origem: "en", destino: "pt", estavel: 0.4 } }, Translator: T });
    A.body.add(leg); await esperar(); A.tick(0.4);
    leg.innerText = "We shipped the build and check the logs through the night"; await A.rodar(6);
    leg.innerText += " and the next release goes out yesterday after the review"; await A.rodar(10); await esperar(120); await A.rodar(4);
    const f = A.falados();
    t("as frases saem NA ORDEM, mesmo com tradução assíncrona", f.length >= 2 && f[0].includes("Nós entregamos"), JSON.stringify(f));
  }

  // ======================= C) falta baixar o idioma =======================
  console.log("\nC) Chrome: idioma ainda não baixado");
  {
    const T = fakeTranslator({ disp: "downloadable" });
    const leg = new No("div", { classes: ["legenda"], texto: "caption that is already visible on screen" });
    const A = ambiente({ storage: { "klar_sel:meet.google.com": ".legenda", klar: { origem: "en", destino: "pt" } }, Translator: T });
    A.body.add(leg); await esperar(); A.tick(0.4);
    leg.innerText = "We shipped the build yesterday and check the logs through the night"; await A.rodar(10);
    t("não fala em inglês com voz em português", A.falados().length === 0);
    t("avisa na página que falta baixar o idioma (uma vez só, mesmo com várias frases)", A.html.children.filter((n) => String(n.textContent || "").includes("Baixar idioma")).length === 1, `avisos=${A.html.children.filter((n) => n.textContent).length}`);
    t("status do painel: needs-download", A.msg({ klar: true, tipo: "status" }).traducao === "needs-download");
    T.disp = "available"; A.avancarData(6000);
    leg.innerText += " and the next release goes out yesterday after the review"; await A.rodar(10);
    t("depois de baixar (painel), passa a traduzir e falar sem recarregar a página", A.falados().length >= 1 && A.falados().join(" ").includes("ontem"), JSON.stringify(A.falados()));
  }
  {
    const T = fakeTranslator({ disp: "unavailable" });
    const leg = new No("div", { classes: ["legenda"], texto: "caption that is already visible on screen" });
    const A = ambiente({ storage: { "klar_sel:meet.google.com": ".legenda", klar: { origem: "xx", destino: "pt" } }, Translator: T });
    A.body.add(leg); await esperar(); A.tick(0.4); leg.innerText = "some words that cannot be translated here by anyone at all"; await A.rodar(8);
    t("par de idiomas indisponível: não fala e informa", A.falados().length === 0 && A.msg({ klar: true, tipo: "status" }).traducao === "unavailable");
  }

  // ======================= D) tradução no Firefox (Bergamot via background) =======================
  console.log("\nD) Firefox: Bergamot (pelo background)");
  {
    const pedidos = [];
    const bg = (m) => { pedidos.push(m.type); if (m.type === "bergamot-status") return { state: "available" };
      if (m.type === "bergamot-translate") return { ok: true, text: traducaoFalsa(m.text) }; return { ok: true }; };
    const leg = new No("div", { classes: ["legenda"], texto: "caption that is already visible on screen" });
    const A = ambiente({ firefox: true, bgResp: bg, storage: { "klar_sel:meet.google.com": ".legenda", klar: { origem: "en", destino: "pt" } } });
    A.body.add(leg); await esperar(); A.tick(0.4);
    leg.innerText = "We shipped the API endpoints yesterday and the upload is ready now"; await A.rodar(10);
    t("consulta o status e traduz pelo background", pedidos.includes("bergamot-status") && pedidos.includes("bergamot-translate"), pedidos.join(","));
    t("fala o texto traduzido, com termos em inglês", A.falados().join(" ").includes("Nós entregamos") && A.falados().join(" ").includes("API endpoints"), JSON.stringify(A.falados()));
    const A2 = ambiente({ firefox: true, bgResp: (m) => (m.type === "bergamot-status" ? { state: "needs-download", bytes: 2e7 } : { ok: true }), storage: { "klar_sel:meet.google.com": ".legenda", klar: { origem: "en", destino: "pt" } } });
    const leg2 = new No("div", { classes: ["legenda"], texto: "caption that is already visible on screen" }); A2.body.add(leg2); await esperar(); A2.tick(0.4);
    leg2.innerText = "We shipped the build yesterday and check the logs through the night"; await A2.rodar(8);
    t("Firefox sem o modelo baixado: não fala e avisa", A2.falados().length === 0 && A2.msg({ klar: true, tipo: "status" }).traducao === "needs-download");
  }

  // ======================= E) mudar idioma na hora =======================
  console.log("\nE) trocar o idioma da legenda no painel");
  {
    const T = fakeTranslator();
    const leg = new No("div", { classes: ["legenda"], texto: "caption that is already visible on screen" });
    const A = ambiente({ storage: { "klar_sel:meet.google.com": ".legenda", klar: { origem: "en", destino: "pt" } }, Translator: T });
    A.body.add(leg); await esperar(); A.tick(0.4); leg.innerText = "We shipped the build yesterday and check the logs through the night"; await A.rodar(10);
    await A.api.storage.local.set({ klar: { origem: "", destino: "pt" } });
    A.enviadas.length = 0; leg.innerText += " e agora a legenda já vem em português do próprio site sem tradução alguma"; await A.rodar(10);
    t("origem vazia = já está em português: fala o texto como veio", A.falados().join(" ").includes("já vem em português") && !A.falados().join(" ").includes("Zorvak"), JSON.stringify(A.falados()));
  }

  // ======================= F) escolher a legenda com o mouse =======================
  console.log("\nF) escolher a legenda com o mouse");
  {
    const A = ambiente(); await esperar();
    const raiz = A.body.add(new No("div", { id: "app" })); const painel = raiz.add(new No("div", { classes: ["captions-wrap", "css-9f8a7b6c"] }));
    const linha1 = painel.add(new No("div", { classes: ["caption-line"], texto: "um" })); painel.add(new No("div", { classes: ["caption-line"], texto: "dois" })); raiz.add(new No("div", { classes: ["outro"], texto: "x" }));
    t("sem legenda escolhida: o status não responde, mas 'escolher' sempre responde", A.msg({ klar: true, tipo: "status" }) === undefined && (A.msg({ klar: true, tipo: "escolher" }) || {}).ok === true);
    A.doc.alvo = linha1; A.ouvintes.mousemove[0]({ clientX: 5, clientY: 5 });
    let parou = 0; const ev = (tipo) => ({ type: tipo, preventDefault() { parou++; }, stopPropagation() {}, stopImmediatePropagation() {} });
    A.ouvintes.click[0](ev("click")); await esperar();
    const salvo = A.armazenamento["klar_sel:meet.google.com"]; const achou = consultar(A.html, salvo || "div");
    t("clique salva um seletor que acha a linha (e linhas parecidas), sem classes instáveis", parou >= 1 && typeof salvo === "string" && achou.includes(linha1) && achou.length === 2 && !salvo.includes("css-9f8a7b6c"), JSON.stringify(salvo));
    t("desliga o modo de escolha depois do clique", (A.ouvintes.mousemove || []).length === 0 && (A.ouvintes.click || []).length === 0);
    A.msg({ klar: true, tipo: "escolher" }); A.doc.alvo = linha1; A.ouvintes.mousemove[0]({ clientX: 5, clientY: 5 });
    A.ouvintes.keydown[0]({ key: "ArrowUp", preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }); A.ouvintes.click[0](ev("click")); await esperar();
    const a2 = consultar(A.html, A.armazenamento["klar_sel:meet.google.com"]); t("↑ escolhe o elemento pai", a2.length === 1 && a2[0] === painel);
    A.msg({ klar: true, tipo: "escolher" }); A.ouvintes.keydown[0]({ key: "Escape", preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
    t("Esc cancela", (A.ouvintes.click || []).length === 0);
    A.msg({ klar: true, tipo: "limpar" }); await esperar(); t("'Limpar' apaga a legenda escolhida do site", A.armazenamento["klar_sel:meet.google.com"] === undefined);
    A.msg({ klar: true, tipo: "escolher" }); await A.api.storage.local.set({ klar_picker_fim: Date.now() });
    t("outro frame recebeu o clique: este cancela a escolha", (A.ouvintes.click || []).length === 0);
  }

  // ======================= F2) várias linhas de legenda =======================
  console.log("\nF2) escolher MAIS DE UM elemento (legenda com linhas em elementos separados)");
  {
    const ev = (tipo, extra = {}) => ({ type: tipo, key: extra.key, shiftKey: !!extra.shiftKey, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
    const fixas = (A) => A.html.children.filter((n) => String(n.style.cssText || "").includes("dashed")).length;
    const A = ambiente(); await esperar();
    const cx = A.body.add(new No("div", { id: "captions" }));
    const l1 = cx.add(new No("div", { classes: ["linha-a"], texto: "start with port 443 so" }));
    const l2 = cx.add(new No("div", { classes: ["linha-b"], texto: "uh one thing" }));
    A.msg({ klar: true, tipo: "escolher" });
    A.doc.alvo = l1; A.ouvintes.mousemove[0]({ clientX: 1, clientY: 1 }); A.ouvintes.click[0](ev("click", { shiftKey: true })); await esperar();
    t("Shift+clique adiciona e CONTINUA escolhendo (não termina)", (A.ouvintes.click || []).length === 1 && A.armazenamento["klar_sel:meet.google.com"] === undefined && fixas(A) === 1);
    A.doc.alvo = l2; A.ouvintes.mousemove[0]({ clientX: 1, clientY: 1 }); A.ouvintes.click[0](ev("click", { shiftKey: true })); await esperar();
    t("a segunda linha também fica marcada (moldura tracejada)", fixas(A) === 2);
    A.ouvintes.keydown[0](ev("keydown", { key: "Backspace" }));
    t("Backspace desfaz a última", fixas(A) === 1);
    A.doc.alvo = l2; A.ouvintes.mousemove[0]({ clientX: 1, clientY: 1 }); A.ouvintes.click[0](ev("click", { shiftKey: true }));
    A.ouvintes.keydown[0](ev("keydown", { key: "Enter" })); await esperar();
    const sel = A.armazenamento["klar_sel:meet.google.com"]; const achou = consultar(A.html, sel || "x");
    t("Enter termina e salva uma lista de seletores que acha as DUAS linhas", typeof sel === "string" && sel.includes(", ") && achou.length === 2 && achou[0] === l1 && achou[1] === l2, JSON.stringify(sel));
    t("ao terminar, remove as molduras e desliga a escolha", fixas(A) === 0 && (A.ouvintes.click || []).length === 0);

    // clique normal depois de Shift+clique: acrescenta e termina
    A.msg({ klar: true, tipo: "limpar" }); await esperar();
    A.msg({ klar: true, tipo: "escolher" });
    A.doc.alvo = l1; A.ouvintes.mousemove[0]({ clientX: 1, clientY: 1 }); A.ouvintes.click[0](ev("click", { shiftKey: true }));
    A.doc.alvo = l2; A.ouvintes.mousemove[0]({ clientX: 1, clientY: 1 }); A.ouvintes.click[0](ev("click")); await esperar();
    t("clique normal depois de Shift+clique acrescenta e termina", consultar(A.html, A.armazenamento["klar_sel:meet.google.com"]).length === 2 && (A.ouvintes.click || []).length === 0);

    // Esc cancela e limpa as molduras; Enter sem nada escolhido não faz nada
    A.msg({ klar: true, tipo: "limpar" }); await esperar(); A.msg({ klar: true, tipo: "escolher" });
    A.ouvintes.keydown[0](ev("keydown", { key: "Enter" }));
    t("Enter sem nada escolhido não termina", (A.ouvintes.click || []).length === 1);
    A.doc.alvo = l1; A.ouvintes.mousemove[0]({ clientX: 1, clientY: 1 }); A.ouvintes.click[0](ev("click", { shiftKey: true }));
    A.ouvintes.keydown[0](ev("keydown", { key: "Escape" }));
    t("Esc cancela e remove as molduras", fixas(A) === 0 && (A.ouvintes.click || []).length === 0 && A.armazenamento["klar_sel:meet.google.com"] === undefined);
  }
  {
    // legenda do YouTube: duas linhas; quando chega uma nova, a de baixo sobe e entra outra
    const a = new No("div", { classes: ["linha-a"], texto: "start with port 443 so" }), b = new No("div", { classes: ["linha-b"], texto: "uh one thing and another" });
    const A = ambiente({ storage: { "klar_sel:meet.google.com": ".linha-a, .linha-b", klar: { origem: "", destino: "pt", estavel: 0.4 } } });
    const cx = A.body.add(new No("div", { id: "captions" })); cx.add(a); cx.add(b); await esperar(); A.tick(0.4);
    t("lê o texto das duas linhas juntas (status: 2 elementos)", A.msg({ klar: true, tipo: "status" }).elementos === 2);
    a.innerText = "uh one thing and another"; b.innerText = "we need to check the certificate first and then the redirect";
    await A.rodar(10);
    const f = A.falados().join(" ");
    t("quando a linha de baixo sobe, fala só a frase nova (sem repetir a que já estava)", f.includes("certificate") && !f.includes("one thing") && !f.includes("port 443"), JSON.stringify(A.falados()));
  }

  // ======================= G) background.js =======================
  console.log("\nG) background.js — voz, atalhos, tradução do Firefox");
  function ambienteBg({ firefox = false, vozes = [{ voiceName: "Voz A", lang: "pt-BR" }, { voiceName: "Voice C", lang: "en-US" }], storage = {}, bergamot = false } = {}) {
    const armazenamento = { ...storage }, mudancas = [], falas = [], badges = []; const cmdFns = [], msgFns = [];
    const timers = [];
    const chromeFalso = {
      storage: { local: { get: async (k) => { const r = {}; for (const ch of [].concat(k)) if (ch in armazenamento) r[ch] = armazenamento[ch]; return r; },
        set: async (o) => { const antes = { ...armazenamento }; Object.assign(armazenamento, o); const mud = {}; for (const ch of Object.keys(o)) mud[ch] = { oldValue: antes[ch], newValue: o[ch] }; mudancas.forEach((fn) => fn(mud, "local")); } },
        onChanged: { addListener: (fn) => mudancas.push(fn) } },
      runtime: { onMessage: { addListener: (fn) => msgFns.push(fn) }, getPlatformInfo: (cb) => cb && cb({}) },
      tts: { speak: (txt, o) => falas.push({ txt, o }), stop: () => { falas.stops = (falas.stops || 0) + 1; }, getVoices: () => vozes },
      action: { setBadgeText: async (o) => badges.push(o), setBadgeBackgroundColor: async () => {}, setBadgeTextColor: async () => {}, setTitle: async () => {} },
      commands: { onCommand: { addListener: (fn) => cmdFns.push(fn) } },
      tabs: { query: async () => [{ id: 7 }], sendMessage: async (id, m) => (chromeFalso.tabs.resp ? chromeFalso.tabs.resp(id, m) : { ok: true }) },
    };
    const sb = { console, setInterval: () => 1, clearInterval: () => {}, setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: () => {}, chrome: chromeFalso };
    sb.self = sb; sb.globalThis = sb;
    const ctx = vm.createContext(sb);
    if (!firefox) sb.importScripts = (...fs_) => fs_.forEach((f) => vm.runInContext(fs.readFileSync(path.join(DIR, f), "utf8"), ctx, { filename: f }));
    else for (const f of ["i18n.js", "tts-compat.js", "fala.js"]) vm.runInContext(fs.readFileSync(path.join(DIR, f), "utf8"), ctx, { filename: f });
    if (bergamot) vm.runInContext("self.lautBergamot = { status: async (f, t) => ({ state: 'available', f, t }), download: async () => {}, progress: () => ({ loaded: 5, total: 10 }), translate: async (f, t, x) => 'PT:' + x };", ctx);
    vm.runInContext(fs.readFileSync(path.join(DIR, "background.js"), "utf8"), ctx, { filename: "background.js" });
    const enviar = (m) => new Promise((res) => msgFns[0](m, {}, res));
    return { sb, chrome: chromeFalso, falas, badges, armazenamento, enviar, cmd: (c) => cmdFns[0](c), mudancas, timers };
  }
  {
    const B = ambienteBg(); await esperar(5);
    await B.enviar({ type: "klar-falar", text: "olá reunião" });
    t("manda para o chrome.tts com idioma pt-BR e velocidade", B.falas.length === 1 && B.falas[0].txt === "olá reunião" && B.falas[0].o.lang === "pt-BR" && Math.abs(B.falas[0].o.rate - 1.1) < 1e-9, JSON.stringify(B.falas[0] && B.falas[0].o && { lang: B.falas[0].o.lang, rate: B.falas[0].o.rate }));
    B.falas[0].o.onEvent({ type: "end" });
    await B.cmd("alternar"); await esperar(2);
    t("atalho 'alternar' desliga e põe 'off' no ícone", B.armazenamento.klar.ativo === false && B.badges.some((b) => b.text === "off"));
    await B.enviar({ type: "klar-falar", text: "não deve falar" });
    t("desligado: ignora o texto", B.falas.length === 1);
    await B.cmd("alternar"); await esperar(2);
    t("alternar de novo religa e limpa o ícone", B.armazenamento.klar.ativo === true && B.badges[B.badges.length - 1].text === "");
    await B.enviar({ type: "klar-falar", text: "voltou" });
    t("religado: volta a falar", B.falas.length === 2 && B.falas[1].txt === "voltou");
    B.falas[1].o.onEvent({ type: "end" });
    await B.cmd("parar"); t("atalho 'parar' manda parar a voz", (B.falas.stops || 0) >= 1);
  }
  {
    const B = ambienteBg({ storage: { klar: { voiceByLang: { pt: "Voz A" }, taxa: 1.5, volume: 0.4 } } }); await esperar(5);
    await B.enviar({ type: "klar-falar", text: "com voz escolhida" });
    const o = B.falas[0].o;
    t("usa a voz escolhida, a velocidade e o volume salvos", o.voiceName === "Voz A" && o.rate === 1.5 && o.volume === 0.4 && o.lang === undefined, JSON.stringify(o && { v: o.voiceName, r: o.rate, vol: o.volume }));
    const B2 = ambienteBg({ storage: { klar: { voiceByLang: { pt: "Voz que foi desinstalada" } } } }); await esperar(5);
    await B2.enviar({ type: "klar-falar", text: "voz sumiu" });
    t("voz salva que não existe mais: volta para o idioma", !B2.falas[0].o.voiceName && B2.falas[0].o.lang === "pt-BR");
    const B3 = ambienteBg({ storage: { klar: { destino: "es" } } }); await esperar(5);
    await B3.enviar({ type: "klar-falar", text: "hola" }); t("falar em outro idioma usa a tag do idioma", B3.falas[0].o.lang === "es");
  }
  {
    const B = ambienteBg(); await esperar(5);
    await B.enviar({ type: "klar-falar", text: "a" }); await B.enviar({ type: "klar-falar", text: "b" });
    const antes = B.falas.stops || 0;
    await B.chrome.storage.local.set({ klar: { destino: "pt", origem: "en" } }); await esperar(3);
    t("trocar o idioma esvazia a fila (o que esperava era de outro idioma)", (B.falas.stops || 0) > antes);
    B.chrome.tabs.resp = async () => { throw new Error("sem receptor"); }; await B.cmd("escolher"); await esperar(3);
    t("atalho 'escolher' numa página não permitida mostra '!' no ícone", B.badges.some((b) => b.text === "!"));
    B.badges.length = 0; B.chrome.tabs.resp = async () => ({ ok: true }); await B.cmd("escolher"); t("e em página permitida não mostra erro", !B.badges.some((b) => b.text === "!"));
    const r = await B.enviar({ type: "bergamot-status", from: "en", to: "pt" }); t("Chrome: pedidos do Bergamot respondem 'error' (não existe aqui)", r && r.state === "error");
  }
  {
    const B = ambienteBg({ firefox: true, bergamot: true }); await esperar(5);
    const r = await B.enviar({ type: "bergamot-translate", from: "en", to: "pt", text: "hi" });
    const s = await B.enviar({ type: "bergamot-status", from: "en", to: "pt" }); const p = await B.enviar({ type: "bergamot-progress" });
    t("Firefox: traduz, informa status e progresso pelo motor do Laut", r.ok && r.text === "PT:hi" && s.state === "available" && p.progress.total === 10);
  }
  console.log(`\nResultado: ${ok} ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})();
