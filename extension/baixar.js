// Klar — janela de download de idioma (Chrome). O Chrome só baixa o idioma com um clique, e o download morre se a
// página que o iniciou fechar. O painel fecha sozinho quando você clica fora, então o download roda aqui, numa
// janela própria que fica aberta enquanto você usa o navegador.
const $ = (id) => document.getElementById(id);
const { t: T } = klarI18n;
klarI18n.aplicar(document);

const q = new URLSearchParams(location.search);
const origem = q.get("de") || "", destino = q.get("para") || "";
const nomes = new Intl.DisplayNames([klarI18n.lang === "pt" ? "pt-BR" : klarI18n.lang], { type: "language" });
const nome = (c) => { try { return nomes.of(c) || c; } catch { return c; } };
$("par").textContent = `${nome(origem)} → ${nome(destino)}`;

$("ir").addEventListener("click", async () => {
  const botao = $("ir"), barra = $("pb"), msg = $("msg");
  botao.disabled = true;
  barra.hidden = false;
  try {
    const t = await Translator.create({
      sourceLanguage: origem, targetLanguage: destino,
      monitor(m) {
        m.addEventListener("downloadprogress", (e) => {
          const pct = Math.round(e.loaded * 100);
          barra.value = pct;
          msg.textContent = T("baixandoPct", { pct });
        });
      },
    });
    if (t && typeof t.destroy === "function") t.destroy();
    barra.value = 100;
    msg.textContent = T("janelaPronto");
    setTimeout(() => window.close(), 2500);
  } catch {
    barra.hidden = true;
    msg.textContent = T("naoBaixou");
    botao.disabled = false;
  }
});
