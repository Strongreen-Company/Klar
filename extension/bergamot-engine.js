// Laut — tradução local no Firefox.
// Usa o Bergamot (Marian em WebAssembly, em bergamot/) com os mesmos modelos que o
// Firefox usa na tradução de páginas. Os modelos vêm do Remote Settings da Mozilla, são
// baixados uma única vez (com checagem de hash) e ficam guardados no computador.
// Nenhum texto sai do computador: só a lista e os arquivos de modelo são baixados.
(function (root) {
  const SERVER = "https://firefox.settings.services.mozilla.com/v1";
  const RECORDS = `${SERVER}/buckets/main/collections/translations-models/records`;
  const FALLBACK_BASE = "https://firefox-settings-attachments.cdn.mozilla.net/";
  const PIVOT = "en";            // pares sem modelo direto passam pelo inglês
  const MODEL_MAJOR = 1;         // o WASM empacotado só roda modelos 1.x (os "tiny")
  const CACHE_NAME = "laut-bergamot-v1";
  const REGISTRY_KEY = "bergamotRegistry";
  const REGISTRY_TTL = 24 * 3600 * 1000;
  const WORKER_IDLE_MS = 5 * 60 * 1000;
  const MAX_LOADED = 3;
  const TYPES = new Set(["model", "lex", "vocab", "srcvocab", "trgvocab"]);

  // ---------- Lista de modelos (Remote Settings) ----------
  const cmpVersion = (a, b) => {
    const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d;
    }
    return 0;
  };

  // Mantém só o que o Laut usa: modelos 1.x de produção (sem "variant")
  function trimRecords(records) {
    return records
      .filter((r) => r && r.attachment && TYPES.has(r.fileType) && !r.variant &&
                     Number(String(r.version).split(".")[0]) === MODEL_MAJOR)
      .map((r) => ({
        from: r.fromLang, to: r.toLang, type: r.fileType, version: String(r.version),
        name: r.name || r.attachment.filename || "", hash: r.attachment.hash,
        size: Number(r.attachment.size) || 0, loc: r.attachment.location,
      }));
  }

  async function fetchRegistry() {
    const records = [];
    let url = `${RECORDS}?_limit=1000`;
    for (let i = 0; url && i < 30; i++) {
      const res = await fetch(url, { credentials: "omit" });
      if (!res.ok) throw new Error(`lista de modelos: HTTP ${res.status}`);
      const body = await res.json();
      records.push(...(body.data || []));
      url = res.headers.get("Next-Page");
    }
    let base = FALLBACK_BASE;
    try {
      const info = await (await fetch(`${SERVER}/`, { credentials: "omit" })).json();
      const b = info && info.capabilities && info.capabilities.attachments && info.capabilities.attachments.base_url;
      if (b) base = b;
    } catch { /* usa o endereço padrão */ }
    return { t: Date.now(), base: base.endsWith("/") ? base : base + "/", files: trimRecords(records) };
  }

  let registryPromise = null;
  function getRegistry() {
    if (!registryPromise) {
      registryPromise = (async () => {
        try {
          const saved = (await chrome.storage.local.get(REGISTRY_KEY))[REGISTRY_KEY];
          if (saved && Date.now() - saved.t < REGISTRY_TTL && saved.files && saved.files.length) return saved;
        } catch { /* busca de novo */ }
        const reg = await fetchRegistry();
        if (!reg.files.length) throw new Error("lista de modelos vazia");
        try { await chrome.storage.local.set({ [REGISTRY_KEY]: reg }); } catch { /* ignora */ }
        return reg;
      })().catch((e) => { registryPromise = null; throw e; });
    }
    return registryPromise;
  }

  // ---------- Quais arquivos formam uma tradução ----------
  function modelSet(reg, from, to) {
    const recs = reg.files.filter((f) => f.from === from && f.to === to);
    const models = recs.filter((f) => f.type === "model");
    if (!models.length) return null;
    const version = models.map((m) => m.version).sort(cmpVersion).pop();
    const same = recs.filter((f) => f.version === version);
    const pick = (t) => same.find((f) => f.type === t);
    const model = pick("model"), lex = pick("lex"), vocab = pick("vocab");
    const src = pick("srcvocab"), trg = pick("trgvocab");
    const vocabs = vocab ? [vocab] : src && trg ? [src, trg] : null;
    if (!model || !lex || !vocabs) return null; // o WASM empacotado exige a lista de palavras (lex)
    return { from, to, model, lex, vocabs };
  }

  // Direto, ou passando pelo inglês
  function plan(reg, from, to) {
    if (from === to) return null;
    const direct = modelSet(reg, from, to);
    if (direct) return [direct];
    if (from !== PIVOT && to !== PIVOT) {
      const a = modelSet(reg, from, PIVOT), b = modelSet(reg, PIVOT, to);
      if (a && b) return [a, b];
    }
    return null;
  }

  const filesOf = (sets) => {
    const out = new Map();
    for (const s of sets) for (const f of [s.model, s.lex, ...s.vocabs]) out.set(f.loc, f);
    return [...out.values()];
  };

  // ---------- Download e guarda no computador ----------
  const urlOf = (reg, f) => reg.base + f.loc;
  const openCache = () => caches.open(CACHE_NAME);

  async function sha256Hex(buf) {
    const d = await crypto.subtle.digest("SHA-256", buf);
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  let progress = null; // { loaded, total } durante um download

  async function fetchFile(reg, f) {
    const url = urlOf(reg, f);
    const res = await fetch(url, { credentials: "omit" });
    if (!res.ok || !res.body) throw new Error(`download: HTTP ${res.status}`);
    const reader = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      if (progress) progress.loaded += value.length;
    }
    const buf = new Uint8Array(got);
    let off = 0;
    for (const p of parts) { buf.set(p, off); off += p.length; }
    if (f.hash && (await sha256Hex(buf)).toLowerCase() !== String(f.hash).toLowerCase()) {
      throw new Error("arquivo de modelo corrompido (hash não confere)");
    }
    const cache = await openCache();
    await cache.put(url, new Response(buf.buffer));
  }

  async function readFile(reg, f) {
    const cache = await openCache();
    const hit = await cache.match(urlOf(reg, f));
    if (!hit) throw new Error("modelo não baixado");
    return hit.arrayBuffer();
  }

  // ---------- Mantém o service worker vivo durante trabalhos longos ----------
  let busy = 0, pingTimer = null;
  async function tracked(fn) {
    busy++;
    if (!pingTimer) pingTimer = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
    try { return await fn(); }
    finally {
      busy--;
      if (!busy && pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    }
  }

  // ---------- Worker do WASM ----------
  let worker = null, ready = null, seq = 0, idleTimer = null;
  const pending = new Map();
  const loaded = []; // chaves "from>to" dos modelos na memória do worker (mais recente por último)

  function dropWorker(err) {
    if (worker) { try { worker.terminate(); } catch { /* ignora */ } }
    worker = null; ready = null; loaded.length = 0;
    for (const p of pending.values()) p.rej(err || new Error("worker encerrado"));
    pending.clear();
  }

  function post(name, args, transfer) {
    return new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      worker.postMessage({ id, name, args }, transfer || []);
    });
  }

  function ensureWorker() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => dropWorker(new Error("ocioso")), WORKER_IDLE_MS);
    if (ready) return ready;
    worker = new Worker(chrome.runtime.getURL("bergamot/laut-worker.js"));
    worker.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      if (!p) return;
      pending.delete(data.id);
      if (data.error) p.rej(new Error(data.error.message || "erro no tradutor"));
      else p.res(data.result);
    };
    worker.onerror = (e) => dropWorker(new Error(e && e.message ? e.message : "falha no worker"));
    ready = post("initialize", [{ useNativeIntGemm: false, cacheSize: 0 }]);
    ready.catch(() => dropWorker());
    return ready;
  }

  async function loadSet(reg, s) {
    const key = `${s.from}>${s.to}`;
    const at = loaded.indexOf(key);
    if (at >= 0) { loaded.splice(at, 1); loaded.push(key); return; }
    const [model, lex, ...vocabs] = await Promise.all([s.model, s.lex, ...s.vocabs].map((f) => readFile(reg, f)));
    const config = { "gemm-precision": s.model.name.endsWith("intgemm8.bin") ? "int8shiftAll" : "int8shiftAlphaAll" };
    await post("loadTranslationModel", [{ from: s.from, to: s.to }, { model, shortlist: lex, vocabs, config }], [model, lex, ...vocabs]);
    loaded.push(key);
    while (loaded.length > MAX_LOADED) {
      const [from, to] = loaded.shift().split(">");
      await post("freeTranslationModel", [{ from, to }]);
    }
  }

  // ---------- API usada pelo background.js ----------
  async function status(from, to) {
    const reg = await getRegistry();
    const sets = plan(reg, from, to);
    if (!sets) return { state: "unavailable" };
    const cache = await openCache();
    let bytes = 0;
    for (const f of filesOf(sets)) {
      if (!(await cache.match(urlOf(reg, f)))) bytes += f.size;
    }
    return bytes ? { state: "needs-download", bytes } : { state: "available" };
  }

  function download(from, to) {
    return tracked(async () => {
      const reg = await getRegistry();
      const sets = plan(reg, from, to);
      if (!sets) throw new Error("par de idiomas indisponível");
      const cache = await openCache();
      const todo = [];
      for (const f of filesOf(sets)) if (!(await cache.match(urlOf(reg, f)))) todo.push(f);
      progress = { loaded: 0, total: todo.reduce((a, f) => a + f.size, 0) };
      try { for (const f of todo) await fetchFile(reg, f); }
      finally { progress = null; }
    });
  }

  let chain = Promise.resolve(); // uma tradução por vez
  function translate(from, to, text) {
    const run = () => tracked(async () => {
      if (!String(text).trim()) return "";
      const reg = await getRegistry();
      const sets = plan(reg, from, to);
      if (!sets) throw new Error("par de idiomas indisponível");
      await ensureWorker();
      for (const s of sets) await loadSet(reg, s);
      const out = await post("translate", [{ models: sets.map((s) => ({ from: s.from, to: s.to })), texts: [{ text, html: false }] }]);
      return out[0].target.text;
    });
    const p = chain.then(run, run);
    chain = p.catch(() => {});
    return p;
  }

  const api = {
    status, download, translate,
    progress: () => (progress ? { ...progress } : null),
    _internals: { trimRecords, modelSet, plan, cmpVersion, filesOf },
  };
  root.lautBergamot = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
