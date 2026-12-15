// Gera os .zip prontos para as lojas, sem precisar do programa "zip":
//   dist/Klar-<versão>-Extensao-Chrome.zip   -> Chrome Web Store (e Edge Add-ons)
//   dist/Klar-<versão>-Extensao-Firefox.zip  -> addons.mozilla.org
//   dist/Klar-<versão>-Codigo-Fonte.zip    -> código-fonte (o addons.mozilla.org pede, por causa do Bergamot)
// Uso: node empacotar.mjs        (roda o build.mjs antes)
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { deflateRawSync, crc32 } from "node:zlib";
import { join, relative, sep } from "node:path";

const versao = JSON.parse(readFileSync("manifest.json", "utf8")).version;
execFileSync(process.execPath, ["build.mjs"], { stdio: "inherit" });

function arquivos(dir, ignorar = () => false) {
  const out = [];
  for (const nome of readdirSync(dir).sort()) {
    const p = join(dir, nome);
    if (ignorar(p)) continue;
    if (statSync(p).isDirectory()) out.push(...arquivos(p, ignorar));
    else out.push(p);
  }
  return out;
}

function zip(destino, base, lista) {
  const partes = [], central = [];
  let pos = 0;
  const data = new Date(2026, 0, 1);                       // data fixa: o mesmo código dá o mesmo zip
  const dosT = (data.getHours() << 11) | (data.getMinutes() << 5), dosD = ((data.getFullYear() - 1980) << 9) | ((data.getMonth() + 1) << 5) | data.getDate();
  for (const arq of lista) {
    const nome = Buffer.from(relative(base, arq).split(sep).join("/"));
    const bruto = readFileSync(arq), comp = deflateRawSync(bruto, { level: 9 });
    const crc = crc32(bruto) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(dosT, 10); lh.writeUInt16LE(dosD, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(bruto.length, 22); lh.writeUInt16LE(nome.length, 26);
    partes.push(lh, nome, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(dosT, 12); ch.writeUInt16LE(dosD, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(bruto.length, 24); ch.writeUInt16LE(nome.length, 28);
    ch.writeUInt32LE(pos, 42);
    central.push(ch, nome);
    pos += 30 + nome.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(lista.length, 8); fim.writeUInt16LE(lista.length, 10);
  fim.writeUInt32LE(cd.length, 12); fim.writeUInt32LE(pos, 16);
  writeFileSync(destino, Buffer.concat([...partes, cd, fim]));
  console.log(`zip ${destino}  (${lista.length} arquivos)`);
}

mkdirSync("dist", { recursive: true });
for (const nav of ["chrome", "firefox"]) {
  const dir = join("dist", nav);
  zip(join("dist", `Klar-${versao}-Extensao-${nav === "chrome" ? "Chrome" : "Firefox"}.zip`), dir, arquivos(dir));          // manifest.json na raiz do zip
}
const fora = new Set(["dist", "node_modules", ".git", "store"]);
zip(join("dist", `Klar-${versao}-Codigo-Fonte.zip`), ".", arquivos(".", (p) => fora.has(p.split(sep)[0])));
