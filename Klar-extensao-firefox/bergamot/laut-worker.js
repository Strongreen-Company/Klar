// Laut — worker da tradução local (Firefox).
// Só carrega os arquivos do Bergamot SEM modificá-los (ver LEIAME.txt).
// Ajuste único: se o navegador não servir o .wasm com o tipo "application/wasm",
// o carregamento em streaming falha; nesse caso instanciamos a partir dos bytes.
(function () {
  const stream = WebAssembly.instantiateStreaming;
  if (typeof stream === "function") {
    WebAssembly.instantiateStreaming = async function (response, imports) {
      try {
        return await stream.call(WebAssembly, response.clone(), imports);
      } catch (e) {
        return WebAssembly.instantiate(await response.arrayBuffer(), imports);
      }
    };
  }
})();
importScripts("translator-worker.js");
