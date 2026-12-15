// Klar — service worker (Chrome) / página de eventos (Firefox)
// Recebe da página o texto que deve ser falado, toca pela fila de voz (chrome.tts no Chrome, speechSynthesis no
// Firefox: nenhum dos dois exige clique na página), trata os atalhos e, no Firefox, traduz com o Bergamot.

// No Chrome (service worker) os módulos são carregados aqui; no Firefox eles vêm antes, pelo manifest.
if (typeof importScripts === "function") importScripts("tts-compat.js", "fala.js");

const CHAVE = "klar";
const PADRAO = {
  ativo: true, taxa: 1.1, volume: 1, estavel: 1.0,
  origem: "", destino: "pt",              // origem "" = a legenda já está no idioma que será falado
  manterTermos: true, glossario: "", voiceByLang: {},
};

const quiet = (p) => Promise.resolve(p).catch(() => {});
const langTag = (c) => (c === "pt" ? "pt-BR" : c || "pt-BR");

let cfg = { ...PADRAO };
let keepAliveTimer = null;

// Mantém o service worker acordado enquanto está falando
function startKeepAlive() {
  stopKeepAlive();
  keepAliveTimer = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
}
function stopKeepAlive() {
  if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; }
}

const fala = new KlarFala.Fala({
  aoAtividade: (ativa) => (ativa ? startKeepAlive() : stopKeepAlive()),
  aoErro: (msg) => console.warn("Klar: erro de voz —", msg),
});

// A voz escolhida para o idioma falado (só vale se ainda existir no computador)
async function vozEscolhida() {
  const nome = (cfg.voiceByLang || {})[cfg.destino];
  if (!nome) return "";
  const vozes = await Promise.resolve(lautTTS.getVoices()).catch(() => []);
  return !vozes.length || vozes.some((v) => v.voiceName === nome) ? nome : "";
}

function atualizarBadge() {
  quiet(chrome.action.setBadgeText({ text: cfg.ativo ? "" : "off" }));
  quiet(chrome.action.setBadgeBackgroundColor({ color: "#6b665a" }));
}

async function aplicarCfg(anterior) {
  fala.configurar({ taxa: cfg.taxa, volume: cfg.volume, lang: langTag(cfg.destino), voz: await vozEscolhida() });
  const mudouIdioma = anterior && (anterior.destino !== cfg.destino || anterior.origem !== cfg.origem);
  if (!cfg.ativo || mudouIdioma) fala.parar();            // o que está na fila era de outro idioma / está desligado
  atualizarBadge();
}

async function carregarCfg() {
  try {
    const r = await chrome.storage.local.get(CHAVE);
    cfg = { ...PADRAO, ...(r[CHAVE] || {}) };
  } catch { /* usa o padrão */ }
  await aplicarCfg(null);
}
const pronto = carregarCfg();

chrome.storage.onChanged.addListener((mud, area) => {
  if (area !== "local" || !mud[CHAVE]) return;
  const anterior = cfg;
  cfg = { ...PADRAO, ...(mud[CHAVE].newValue || {}) };
  aplicarCfg(anterior);
});

// ---------- Mensagens (páginas e painel) ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    await pronto;
    switch (msg && msg.type) {
      case "klar-falar":
        if (cfg.ativo && msg.text) fala.falar(String(msg.text));
        sendResponse({ ok: true });
        break;
      case "klar-parar":
        fala.parar();
        sendResponse({ ok: true });
        break;
      // Tradução local do Firefox (Bergamot). No Chrome a tradução roda na própria página (Translator API).
      case "bergamot-status":
      case "bergamot-download":
      case "bergamot-progress":
      case "bergamot-translate": {
        if (typeof lautBergamot === "undefined") { sendResponse({ state: "error", ok: false }); break; }
        try {
          if (msg.type === "bergamot-status") sendResponse(await lautBergamot.status(msg.from, msg.to));
          else if (msg.type === "bergamot-progress") sendResponse({ progress: lautBergamot.progress() });
          else if (msg.type === "bergamot-download") { await lautBergamot.download(msg.from, msg.to); sendResponse({ ok: true }); }
          else sendResponse({ ok: true, text: await lautBergamot.translate(msg.from, msg.to, msg.text) });
        } catch (e) {
          sendResponse({ state: "error", ok: false, error: String((e && e.message) || e) });
        }
        break;
      }
      default:
        sendResponse({});
    }
  })();
  return true;
});

// ---------- Atalhos ----------
function reportError(tabId, msg) {
  if (tabId == null) return;
  quiet(chrome.action.setBadgeBackgroundColor({ tabId, color: "#fbad18" }));
  if (chrome.action.setBadgeTextColor) quiet(chrome.action.setBadgeTextColor({ tabId, color: "#1d1708" }));
  quiet(chrome.action.setBadgeText({ tabId, text: "!" }));
  quiet(chrome.action.setTitle({ tabId, title: `Klar: ${msg}` }));
}

chrome.commands.onCommand.addListener(async (command) => {
  await pronto;
  if (command === "parar") return fala.parar();
  if (command === "alternar") {
    cfg = { ...cfg, ativo: !cfg.ativo };
    await quiet(chrome.storage.local.set({ [CHAVE]: cfg }));
    if (!cfg.ativo) fala.parar();
    atualizarBadge();
    return;
  }
  if (command === "escolher") {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    try {
      const r = await chrome.tabs.sendMessage(tab.id, { klar: true, tipo: "escolher" });
      if (!r) throw new Error("sem resposta");
    } catch {
      reportError(tab.id, "esta página não é uma das permitidas pelo Klar.");
    }
  }
});
