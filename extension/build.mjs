// Gera os dois pacotes a partir do mesmo código (mesmo esquema do Laut):
//   dist/chrome   -> Chrome Web Store (manifest.json como está; tradução pela Translator API do Chrome)
//   dist/firefox  -> addons.mozilla.org (manifest adaptado; tradução local com Bergamot em WebAssembly)
// Uso: node build.mjs   (depois: cd dist/firefox && zip -r -X ../Klar-Extensao-Firefox.zip .)
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";

const COMMON = [
  "background.js", "content.js", "rastreador.js", "termos.js", "fala.js", "i18n.js", "_locales",
  "popup.html", "popup.css", "popup.js", "baixar.html", "baixar.js", "tts-compat.js", "icons", "LICENSE",
];
const FIREFOX_ONLY = ["bergamot-engine.js", "bergamot"];
const base = JSON.parse(readFileSync("manifest.json", "utf8"));

for (const f of [...COMMON, ...FIREFOX_ONLY]) {
  if (!existsSync(f)) { console.error(`faltando: ${f}`); process.exit(1); }
}

function emit(name, manifest, files) {
  const dir = `${process.env.KLAR_DIST || "dist"}/${name}`;
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* pasta travada: sobrescreve */ }
  mkdirSync(dir, { recursive: true });
  for (const f of files) cpSync(f, `${dir}/${f}`, { recursive: true });
  writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`ok  ${dir}  (v${manifest.version})`);
}

emit("chrome", base, COMMON);

const ff = structuredClone(base);
delete ff.minimum_chrome_version;
ff.permissions = ff.permissions.filter((p) => p !== "tts"); // o Firefox não tem essa permissão
ff.host_permissions = [
  ...base.host_permissions,                                   // os sites onde a legenda é lida
  "https://firefox.settings.services.mozilla.com/*",          // lista de modelos de tradução
  "https://firefox-settings-attachments.cdn.mozilla.net/*",   // arquivos dos modelos
];
ff.content_security_policy = { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" };
ff.background = { scripts: ["i18n.js", "tts-compat.js", "bergamot-engine.js", "fala.js", "background.js"] }; // Firefox: página de eventos
ff.browser_specific_settings = {
  gecko: {
    id: "klar-legenda@strongreen.com",
    strict_min_version: "140.0", // data_collection_permissions (o Klar não coleta dados)
    data_collection_permissions: { required: ["none"] },
  },
};
emit("firefox", ff, [...COMMON, ...FIREFOX_ONLY]);
