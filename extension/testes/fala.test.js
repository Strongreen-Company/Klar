const path = require("path");
const { Fala } = require(path.join(__dirname, "..", "fala.js"));
let ok = 0, falhas = 0;
const t = (n, c, x = "") => { (c ? ok++ : falhas++); console.log(`  ${c ? "OK  " : "FALHA"} ${n}${x ? "  " + x : ""}`); };
function motor() { const m = { falas: [], parou: 0, speak(txt, o) { m.falas.push({ txt, o }); }, stop() { m.parou++; } }; return m; }
let relogio = 0; const timers = [];
const mk = (m, extra = {}) => new Fala(Object.assign({ taxa: 1.1 }, extra), { motor: m, agora: () => relogio, setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: () => {} });
console.log("fala.js — fila de voz com motor (chrome.tts) falso");
{
  const m = motor(), atividade = []; const f = mk(m, { aoAtividade: (a) => atividade.push(a), lang: "pt-BR" });
  f.falar("primeira");
  t("fala na hora, com o idioma pt-BR", m.falas.length === 1 && m.falas[0].o.lang === "pt-BR" && !m.falas[0].o.voiceName);
  f.falar("b"); f.falar("c"); f.falar("d");
  t("não empilha falas por cima da que está em andamento", m.falas.length === 1);
  m.falas[0].o.onEvent({ type: "end" });
  t("ao terminar, junta o que acumulou numa fala só", m.falas.length === 2 && m.falas[1].txt === "b c d");
  t("e fala mais rápido (1,1 + 0,3)", Math.abs(m.falas[1].o.rate - 1.4) < 1e-9, `rate=${m.falas[1].o.rate}`);
  m.falas[1].o.onEvent({ type: "end" });
  t("aviso de atividade: começou e terminou", JSON.stringify(atividade) === "[true,false]", JSON.stringify(atividade));
  f.configurar({ voz: "Voz X", volume: 0.5 }); f.falar("com voz");
  const o = m.falas[2].o;
  t("usa a voz escolhida e o volume", o.voiceName === "Voz X" && o.volume === 0.5 && o.lang === undefined);
  m.falas[2].o.onEvent({ type: "end" });
}
{
  const m = motor(); const f = mk(m);
  f.falar("A"); relogio = 1000; f.falar("B"); relogio = 30000; f.falar("C");
  m.falas[0].o.onEvent({ type: "end" });
  t("descarta o que ficou velho demais (>20 s)", m.falas[1].txt === "C", JSON.stringify(m.falas[1].txt));
}
{
  const m = motor(), erros = []; const f = mk(m, { aoErro: (e) => erros.push(e) });
  f.falar("vai dar erro"); f.falar("depois");
  m.falas[0].o.onEvent({ type: "error", errorMessage: "voz-indisponivel" });
  t("erro de voz: avisa e segue para o próximo (não trava)", erros[0] === "voz-indisponivel" && m.falas[1].txt === "depois");
}
{
  const m = motor(); const f = mk(m);
  f.falar("trava"); timers[timers.length - 1]();          // o navegador "esqueceu" de avisar o fim
  f.falar("depois");
  t("se o navegador não avisar o fim, a fila destrava", m.falas.length === 2 && m.falas[1].txt === "depois");
}
{
  const m = motor(); const f = mk(m);
  f.falar("uma"); f.falar("duas");
  f.parar();
  t("parar() cancela a voz e limpa a fila", m.parou >= 1 && f.fila.length === 0);
  m.falas[0].o.onEvent({ type: "interrupted" });                 // evento atrasado da fala cancelada
  t("evento atrasado da fala antiga é ignorado", m.falas.length === 1);
  f.falar("nova");
  t("e depois de parar() volta a falar normalmente", m.falas.length === 2 && m.falas[1].txt === "nova");
}
{
  const m = { falas: [], speak() { throw new Error("motor quebrado"); }, stop() {} }; const erros = []; const f = mk(m, { aoErro: (e) => erros.push(e) });
  f.falar("x"); t("se o motor lançar exceção, não quebra", erros[0] === "motor quebrado");
}
console.log(`\nResultado: ${ok} ok, ${falhas} falha(s)`); process.exit(falhas ? 1 : 0);
