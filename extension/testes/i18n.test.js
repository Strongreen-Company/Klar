// i18n.js — todos os idiomas têm todos os textos, e o idioma do navegador é respeitado.
const fs = require("fs"), vm = require("vm"), path = require("path");
const DIR = process.env.KLAR_DIR || path.join(__dirname, ".."); let ok = 0, falhas = 0;
const t = (n, c, x = "") => { (c ? ok++ : falhas++); console.log(`  ${c ? "OK  " : "FALHA"} ${n}${x ? "  " + x : ""}`); };
const carregar = (idioma, chrome) => {
  const sb = { console, Intl }; sb.globalThis = sb; if (idioma) sb.KLAR_IDIOMA_UI = idioma; if (chrome) sb.chrome = chrome;
  const ctx = vm.createContext(sb); vm.runInContext(fs.readFileSync(DIR + "/i18n.js", "utf8"), ctx); return sb.klarI18n;
};

console.log("i18n.js — textos da interface");
const base = carregar();
const chaves = Object.keys(base.textos.pt);
for (const [lang, d] of Object.entries(base.textos)) {
  const faltam = chaves.filter((k) => !(k in d)), sobram = Object.keys(d).filter((k) => !(k in base.textos.pt));
  t(`${lang}: todas as ${chaves.length} chaves`, !faltam.length && !sobram.length, `faltam=${faltam} sobram=${sobram}`);
  const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  const ruins = chaves.filter((k) => vars(d[k] || "") !== vars(base.textos.pt[k]));
  t(`${lang}: mesmos {marcadores} do português`, !ruins.length, ruins.join());
  const html = chaves.filter((k) => /<kbd>/.test(base.textos.pt[k]) !== /<kbd>/.test(d[k] || ""));
  t(`${lang}: <kbd> só onde o português tem`, !html.length, html.join());
}
t("sem informação do navegador: português", base.lang === "pt" && base.idiomaPadrao() === "pt" && base.t("limpar") === "Limpar");
const en = carregar("en-US"); t("en-US: inglês e fala em inglês", en.lang === "en" && en.idiomaPadrao() === "en" && en.t("limpar") === "Clear");
const es = carregar("es-419"); t("es-419: espanhol", es.lang === "es" && es.t("lendo", { n: 2, host: "a.com" }) === "Leyendo 2 elemento(s) en a.com.");
const pt = carregar("pt-PT"); t("pt-PT usa o português", pt.lang === "pt");
const ja = carregar("ja"); t("japonês: textos em inglês, mas fala em japonês", ja.lang === "en" && ja.idiomaPadrao() === "ja");
const xx = carregar("sv"); t("idioma fora da lista: inglês nos dois", xx.lang === "en" && xx.idiomaPadrao() === "en");
const api = carregar("", { i18n: { getUILanguage: () => "fr-CA" } }); t("usa chrome.i18n.getUILanguage quando existe", api.lang === "fr");
t("decimal: vírgula em pt/de, ponto em en", pt.decimal(1.5, 2) === "1,50" && carregar("de").decimal(1.5, 1) === "1,5" && en.decimal(1.5, 2) === "1.50");
t("marcadores {x} são trocados", en.t("faltaBaixar", { de: "A", para: "B" }).includes("(A → B)"));

// o manifesto aponta para chaves que existem em todos os _locales
const man = fs.readFileSync(DIR + "/manifest.json", "utf8"), usadas = [...man.matchAll(/__MSG_(\w+)__/g)].map((m) => m[1]);
const pastas = fs.readdirSync(DIR + "/_locales");
t("manifest usa default_locale existente", pastas.includes(JSON.parse(man).default_locale));
for (const p of pastas) {
  const m = JSON.parse(fs.readFileSync(`${DIR}/_locales/${p}/messages.json`, "utf8"));
  t(`_locales/${p}: tem as chaves do manifesto; nome ≤75, resumo ≤132`, usadas.every((k) => m[k] && m[k].message) && m.extName.message.length <= 75 && m.extDescription.message.length <= 132);
}
console.log(`\n${ok} ok, ${falhas} falha(s)`); process.exit(falhas ? 1 : 0);
