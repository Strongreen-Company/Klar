// Roda todos os testes (sem dependências): node testes/rodar.mjs
// Para testar um pacote já gerado:  KLAR_DIR=dist/chrome node testes/rodar.mjs   (os testes de legenda usam sempre a fonte)
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const aqui = dirname(fileURLToPath(import.meta.url));
const arquivos = readdirSync(aqui).filter((f) => f.endsWith(".test.js")).sort();
let ruim = 0;
for (const f of arquivos) {
  console.log(`\n=== ${f} ===`);
  const r = spawnSync(process.execPath, [join(aqui, f)], { stdio: "inherit" });
  if (r.status !== 0) { ruim++; console.log(`>>> FALHOU: ${f}`); }
}
console.log(ruim ? `\n${ruim} arquivo(s) de teste com falha.` : `\nTodos os ${arquivos.length} arquivos de teste passaram.`);
process.exit(ruim ? 1 : 0);
