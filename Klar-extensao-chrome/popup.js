// Klar — painel. Grava as configurações, manda comandos para a página e cuida do download dos idiomas de tradução.
// (A verificação/baixa dos idiomas segue o mesmo caminho do Laut: Translator API no Chrome, Bergamot no Firefox.)
const $ = (id) => document.getElementById(id);
const CHAVE = "klar";
const padrao = {
  ativo: true, taxa: 1.1, volume: 1, estavel: 1.0,
  origem: "", destino: "pt", manterTermos: true, glossario: "", voiceByLang: {},
};
const IDIOMAS = ["pt", "en", "es", "fr", "de", "it", "ja", "ko", "zh", "ru", "ar", "hi"];
const IS_FIREFOX = typeof browser !== "undefined" && !!browser.runtime && typeof browser.runtime.getBrowserInfo === "function";

const names = new Intl.DisplayNames(["pt-BR"], { type: "language" });
const langName = (c) => { try { return names.of(c) || c; } catch { return c; } };
const send = (msg) => chrome.runtime.sendMessage(msg);
const statusEl = $("status"), trNote = $("trNote"), trDownload = $("trDownload");
const AMOSTRAS = {
  pt: "Olá! Eu sou o Klar e vou falar a legenda desta página.",
  en: "Hello! I am Klar and I will read this page's captions aloud.",
  es: "¡Hola! Soy Klar y voy a leer en voz alta los subtítulos de esta página.",
  fr: "Bonjour ! Je suis Klar et je vais lire à voix haute les sous-titres de cette page.",
  de: "Hallo! Ich bin Klar und lese die Untertitel dieser Seite laut vor.",
  it: "Ciao! Sono Klar e leggerò ad alta voce i sottotitoli di questa pagina.",
};

let cfg = { ...padrao };
let abaId = null;

async function salvar(parcial) {
  cfg = { ...cfg, ...parcial };
  await chrome.storage.local.set({ [CHAVE]: cfg });
}

function setNote(texto) { trNote.textContent = texto; trNote.hidden = !texto; }
const langTag = (c) => (c === "pt" ? "pt-BR" : c);

// ---------- Vozes (chrome.tts no Chrome, speechSynthesis no Firefox) ----------
async function carregarVozes() {
  const want = cfg.destino;
  const voices = await lautTTS.getVoices();
  let lista = voices.filter((v) => (v.lang || "").toLowerCase().startsWith(want));
  if (!lista.length) lista = voices;
  const sel = $("voz");
  sel.innerHTML = "";
  sel.add(new Option(`Voz automática (${langName(want)}${langTag(want) !== want ? ", " + langTag(want).split("-")[1] : ""})`, ""));
  for (const v of lista) {
    sel.add(new Option(`${v.voiceName}${v.lang ? " — " + v.lang : ""}${v.remote ? " — online" : ""}`, v.voiceName));
  }
  const salva = (cfg.voiceByLang || {})[want];
  sel.value = lista.some((v) => v.voiceName === salva) ? salva : "";
  const escolhida = voices.find((v) => v.voiceName === sel.value);
  $("dicaVoz").textContent = escolhida && escolhida.remote
    ? "Voz online: o texto falado é enviado ao serviço do navegador. Para não sair do computador, escolha uma voz local."
    : "Vozes locais não enviam o texto para fora do computador.";
}

// ---------- Tradução (igual ao Laut: Translator API no Chrome, Bergamot no Firefox) ----------
async function verificarTraducao() {
  trDownload.hidden = true;
  setNote("");
  const { origem, destino } = cfg;
  if (!origem || origem === destino) return;
  const temApi = "Translator" in self;
  if (!temApi && !IS_FIREFOX) { setNote("A tradução precisa do Chrome 138 ou mais novo, no computador."); return; }
  if (!temApi) return verificarLocal(origem, destino);
  try {
    const a = await Translator.availability({ sourceLanguage: origem, targetLanguage: destino });
    if (a === "available") setNote("Tradução feita no seu computador: o texto não sai dele.");
    else if (a === "unavailable") setNote("Este par de idiomas não está disponível no seu computador.");
    else {
      setNote(`Falta baixar o idioma (${langName(origem)} → ${langName(destino)}). É só uma vez.`);
      trDownload.disabled = false;
      trDownload.hidden = false;
    }
  } catch { setNote("Não consegui verificar a tradução agora."); }
}

async function verificarLocal(origem, destino) {
  setNote("Verificando idiomas…");
  const st = await send({ type: "bergamot-status", from: origem, to: destino }).catch(() => null);
  if (!st || st.state === "error") setNote("Não consegui consultar os idiomas agora. A primeira vez precisa de internet.");
  else if (st.state === "available") setNote("Tradução feita no seu computador: o texto não sai dele.");
  else if (st.state === "unavailable") setNote(`${langName(origem)} → ${langName(destino)} ainda não está disponível no Firefox.`);
  else {
    const mb = Math.max(1, Math.round((st.bytes || 0) / 1048576));
    setNote(`Falta baixar o idioma (${langName(origem)} → ${langName(destino)}), cerca de ${mb} MB. É só uma vez.`);
    trDownload.disabled = false;
    trDownload.hidden = false;
  }
}

async function baixarLocal(origem, destino) {
  const timer = setInterval(async () => {
    const r = await send({ type: "bergamot-progress" }).catch(() => null);
    const p = r && r.progress;
    if (p && p.total) setNote(`Baixando o idioma… ${Math.min(99, Math.round((p.loaded / p.total) * 100))}%`);
  }, 500);
  try {
    const r = await send({ type: "bergamot-download", from: origem, to: destino });
    if (!r || !r.ok) throw new Error(r && r.error);
    trDownload.hidden = true;
    await verificarTraducao();
  } catch {
    setNote("Não consegui baixar o idioma. Confira a conexão e tente de novo.");
    trDownload.disabled = false;
  } finally { clearInterval(timer); }
}

trDownload.addEventListener("click", async () => {
  const { origem, destino } = cfg;
  trDownload.disabled = true;
  setNote("Baixando o idioma… mantenha o painel aberto.");
  if (!("Translator" in self) && IS_FIREFOX) return baixarLocal(origem, destino);
  try {
    const t = await Translator.create({
      sourceLanguage: origem, targetLanguage: destino,
      monitor(m) { m.addEventListener("downloadprogress", (e) => setNote(`Baixando o idioma… ${Math.round(e.loaded * 100)}%`)); },
    });
    if (t && typeof t.destroy === "function") t.destroy();
    trDownload.hidden = true;
    await verificarTraducao();
  } catch {
    setNote("Não consegui baixar o idioma. Tente de novo.");
    trDownload.disabled = false;
  }
});

// ---------- Status da página ----------
const TEXTO_TRADUCAO = {
  "needs-download": "falta baixar o idioma de tradução",
  unavailable: "par de idiomas indisponível",
  "no-api": "tradutor do Chrome indisponível aqui",
  failed: "a tradução falhou",
  preparando: "preparando a tradução",
};
async function atualizarStatus() {
  try {
    if (abaId == null) throw new Error("sem aba");
    const r = await chrome.tabs.sendMessage(abaId, { klar: true, tipo: "status" });
    if (!r) throw new Error("sem legenda");
    let txt = `Lendo ${r.elementos} elemento(s) em ${r.host}.`;
    if (r.traducao && r.traducao !== "nenhuma" && r.traducao !== "ok") txt += ` ⚠ ${TEXTO_TRADUCAO[r.traducao] || r.traducao}.`;
    else if (r.lido) txt += ` Lido: “${r.lido.slice(-70)}”`;
    else txt += " (nenhum texto no momento)";
    statusEl.textContent = txt;
  } catch {
    statusEl.textContent = "Nenhuma legenda escolhida nesta página (ou o site não é um dos permitidos).";
  }
}

// ---------- Início ----------
function mostrarValores() {
  $("vTaxa").textContent = Number(cfg.taxa).toFixed(2).replace(".", ",") + "×";
  $("vVol").textContent = Math.round(cfg.volume * 100) + "%";
  $("vEst").textContent = Number(cfg.estavel).toFixed(1).replace(".", ",") + " s";
}

(async () => {
  const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
  abaId = aba ? aba.id : null;
  const r = await chrome.storage.local.get(CHAVE);
  cfg = { ...padrao, ...(r[CHAVE] || {}) };

  $("ativo").checked = cfg.ativo;
  $("taxa").value = cfg.taxa; $("volume").value = cfg.volume; $("estavel").value = cfg.estavel;
  $("manter").checked = cfg.manterTermos; $("glossario").value = cfg.glossario;
  const origem = $("origem"), destino = $("destino");
  origem.add(new Option("Mesmo idioma da voz (não traduzir)", ""));
  for (const c of IDIOMAS) origem.add(new Option(langName(c), c));
  for (const c of IDIOMAS) destino.add(new Option(langName(c), c));
  origem.value = cfg.origem; destino.value = cfg.destino;
  mostrarValores();

  $("ativo").addEventListener("change", (e) => salvar({ ativo: e.target.checked }));
  origem.addEventListener("change", async () => { await salvar({ origem: origem.value }); verificarTraducao(); });
  destino.addEventListener("change", async () => { await salvar({ destino: destino.value }); await carregarVozes(); verificarTraducao(); });
  $("voz").addEventListener("change", async (e) => {
    const mapa = { ...(cfg.voiceByLang || {}) };
    if (e.target.value) mapa[cfg.destino] = e.target.value; else delete mapa[cfg.destino];
    await salvar({ voiceByLang: mapa });
    carregarVozes();
  });
  for (const id of ["taxa", "volume", "estavel"]) {
    $(id).addEventListener("input", (e) => { salvar({ [id]: Number(e.target.value) }); mostrarValores(); });
  }
  $("manter").addEventListener("change", (e) => salvar({ manterTermos: e.target.checked }));
  $("glossario").addEventListener("input", (e) => salvar({ glossario: e.target.value }));

  $("escolher").addEventListener("click", async () => {
    try {
      const resp = await chrome.tabs.sendMessage(abaId, { klar: true, tipo: "escolher" });
      if (!resp) throw new Error("sem resposta");
      window.close();
    } catch {
      statusEl.textContent = "Este site não é um dos permitidos pelo Klar (veja o LEIAME).";
    }
  });
  $("limpar").addEventListener("click", async () => {
    try { await chrome.tabs.sendMessage(abaId, { klar: true, tipo: "limpar" }); } catch { /* ignora */ }
    setTimeout(atualizarStatus, 300);
  });
  $("testar").addEventListener("click", () => {
    lautTTS.stop();
    const opts = { rate: Number(cfg.taxa), volume: Number(cfg.volume) };
    const voz = (cfg.voiceByLang || {})[cfg.destino];
    if (voz) opts.voiceName = voz; else opts.lang = langTag(cfg.destino);
    lautTTS.speak(AMOSTRAS[cfg.destino] || AMOSTRAS.en, opts);
  });

  await Promise.all([carregarVozes(), verificarTraducao()]);
  atualizarStatus();
  setInterval(atualizarStatus, 1500);
})();
