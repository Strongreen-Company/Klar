// Gera as imagens das lojas (capturas 1280x800 e promocionais) a partir de store/src/cena.html, com o Chrome/Edge.
// Uso (na pasta extension/):  node store/gerar-imagens.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const navegador = [process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
if (!navegador) { console.error("Chrome/Edge não encontrado (defina CHROME=caminho)."); process.exit(1); }

const cenas = [
  ["1", "screenshot-1.png", 1280, 800], ["2", "screenshot-2.png", 1280, 800], ["3", "screenshot-3.png", 1280, 800],
  ["4", "screenshot-4.png", 1280, 800], ["5", "screenshot-5.png", 1280, 800],
  ["marquee", "promo-marquee-1400x560.png", 1400, 560], ["small", "promo-small-440x280.png", 440, 280],
];
mkdirSync(resolve(aqui, "..", "..", "assets"), { recursive: true });
for (const [id, arq, w, h] of cenas) {
  const url = pathToFileURL(resolve(aqui, "src", "cena.html")).href + "#" + id;
  execFileSync(navegador, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
    `--window-size=${w},${h}`, "--virtual-time-budget=1500", `--screenshot=${resolve(aqui, arq)}`, url], { stdio: "ignore" });
  console.log("ok", arq);
}
