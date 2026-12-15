const { Rastreador, canon } = require(require("path").join(__dirname, "..", "rastreador.js"));
const TEXTO = ("Eu mencionei que você também poderia fazer ou conferir o Pontos de acesso da API — basta acessar o OpenJSON e " +
  "procurar especificamente por Pela paz, pela força Então, temos essas opções à nossa disposição. Agora, se " +
  "quiséssemos fazer o upload dos documentos Acho que é bem óbvio que eu faço o upload pontos de extremidade " +
  "identificados apenas pelo nome, certo? Não sabemos exatamente o que eles fazem com base nesse nome — dá para " +
  "inferir, mas também poderiam ser chamados de outra forma. Eles são conduzidos à misericórdia de quem " +
  "projetou ou desenvolveu o aplicativo Agora, vamos");
const V = TEXTO.split(" ");
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function ruido(w, r, p) { if (r() < p && w.length > 3) { const i = Math.floor(r() * w.length); const l = "aeiornst"[Math.floor(r() * 8)]; return w.slice(0, i) + l + w.slice(i + 1); } return w; }
function tela(vis, r, p, rev) {
  const ws = vis.map((w) => ruido(w, r, p));
  if (rev && ws.length > 2) { ws[ws.length - 2] = ws[ws.length - 2].slice(0, -1) + "x"; ws[ws.length - 1] = "??"; }
  const linhas = ["Gervin (anans3)"];
  for (let i = 0; i < ws.length; i += 8) linhas.push(ws.slice(i, i + 8).join(" "));
  return linhas.join("\n");
}
function lcs(a, b) { let ant = new Array(b.length + 1).fill(0); for (let i = 1; i <= a.length; i++) { const at = new Array(b.length + 1).fill(0); for (let j = 1; j <= b.length; j++) at[j] = a[i-1] === b[j-1] ? ant[j-1] + 1 : Math.max(ant[j], at[j-1]); ant = at; } return ant[b.length]; }
function rodar(seed, { pOcr = 0.03, pRev = 0.15, pps = 2.5, janela = 30, ja = 0 } = {}) {
  const r = rng(seed), rast = new Rastreador(); const falado = []; let t = 0;
  rast.atualizar(ja ? tela(V.slice(Math.max(0, ja - janela), ja), r, 0, false) : "Gervin (anans3)", t);
  while (t < V.length / pps + 6) {
    t += 0.5; const rev = Math.min(V.length, ja + Math.floor(t * pps)); const vis = V.slice(Math.max(0, rev - janela), rev);
    if (!vis.length) continue;
    const out = rast.atualizar(tela(vis, r, pOcr, r() < pRev && rev < V.length), t);
    if (out) falado.push([t, out]);
  }
  const tudo = falado.flatMap(([, s]) => s.split(" ").map(canon)); const vd = V.slice(ja).map(canon);
  const c = lcs(vd, tudo); return { falado, cob: c / vd.length, extra: (tudo.length - c) / vd.length };
}
const r1 = rodar(1); console.log("Exemplo (seed 1):"); r1.falado.forEach(([t, s]) => console.log(`  ${t.toFixed(1).padStart(5)}s  ${s}`));
console.log(`  cobertura ${(r1.cob*100).toFixed(0)}% | a mais ${(r1.extra*100).toFixed(0)}%\n`);
let reprovou = false;
const cond = [["normal", {}], ["fala rápida (3,5 p/s)", { pps: 3.5 }], ["OCR/ruído péssimo (15%)", { pOcr: 0.15 }], ["reescreve quase sempre (70%)", { pRev: 0.7 }], ["janela 12", { janela: 12 }], ["janela 10 e 3 p/s", { janela: 10, pps: 3 }], ["já havia texto", { ja: 25 }]];
for (const [nome, kw] of cond) {
  const rs = Array.from({ length: 60 }, (_, s) => rodar(s, kw));
  const m = (f) => rs.reduce((a, x) => a + f(x), 0) / rs.length;
  const covMin = Math.min(...rs.map(x=>x.cob)), extraMax = Math.max(...rs.map(x=>x.extra));
  if (covMin < 0.93 || extraMax > 0.12) reprovou = true;
  console.log(`  ${nome.padEnd(30)} cobertura média ${(m(x=>x.cob)*100).toFixed(0)}% (mín ${(Math.min(...rs.map(x=>x.cob))*100).toFixed(0)}%) | a mais: média ${(m(x=>x.extra)*100).toFixed(0)}% (máx ${(Math.max(...rs.map(x=>x.extra))*100).toFixed(0)}%)`);
}

console.log(reprovou ? "\nREPROVADO: cobertura mínima < 93% ou repetição > 12% em alguma condição" : "\nAprovado: cobertura ≥ 93% e repetição ≤ 12% em todas as condições");
process.exit(reprovou ? 1 : 0);
