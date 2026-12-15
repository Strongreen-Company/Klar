"""Pastas do app, detecção de rede e preparação automática dos modelos."""
import functools
import gc
import glob
import os
import sys
import socket
import time
import urllib.error
import urllib.parse
import urllib.request

VERSAO = "1.0.1"
NOME = "Klar"                 # "klar" = "claro" em alemão (lê-se "clar")
AMARELO = "#FBAD18"           # cor da marca
APP = NOME
_APP_ANTIGO = "TradutorAoVivo"
PIPER_VOICE = "pt_BR-faber-medium"
PIPER_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium/"


# Termos de tecnologia que, no Brasil, normalmente ficam em inglês. Usados para: (1) não traduzir,
# (2) ajudar a transcrição a acertar essas palavras. Siglas em MAIÚSCULAS só casam em maiúsculas
# (assim "REST" não pega a palavra "rest"). Você pode acrescentar os seus no campo de glossário.
TERMOS_TECNICOS = [
    "endpoint", "API", "JSON", "REST", "OpenAPI", "Swagger", "GraphQL", "SDK", "SQL", "XSS",
    "payload", "backend", "frontend", "back-end", "front-end", "framework", "deploy", "webhook",
    "timeout", "bug", "debug", "login", "logout", "firewall", "serverless", "upload", "download",
    "token", "pentest", "fuzzing", "proxy", "pull request", "Docker", "Kubernetes", "GitHub",
]


def liberar_tk():
    """Solta, na thread principal, as janelas do Tk que já foram fechadas.

    O Tk só pode ser desmontado pela thread que o criou. Se o coletor de lixo do Python limpar uma janela antiga
    dentro de OUTRA thread (a de áudio, a da legenda...), o Tcl derruba o programa com "Tcl_AsyncDelete: async
    handler deleted by the wrong thread" (no Windows: Klar.exe parou de funcionar, tcl86t.dll). Por isso toda função
    que cria uma janela usa @libera_tk, que faz essa limpeza logo depois, ainda na thread principal."""
    gc.collect()


def libera_tk(funcao):
    @functools.wraps(funcao)
    def interna(*args, **kw):
        try:
            return funcao(*args, **kw)
        finally:
            liberar_tk()
    return interna


def data_dir():
    """Pasta do usuário onde ficam modelos, logs e o .env (um lugar por sistema)."""
    if sys.platform.startswith("win"):
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
    elif sys.platform == "darwin":
        base = os.path.expanduser("~/Library/Application Support")
    else:
        base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    d = os.path.join(base, APP)
    antigo = os.path.join(base, _APP_ANTIGO)
    if not os.path.exists(d) and os.path.isdir(antigo):
        try:
            os.rename(antigo, d)             # aproveita os modelos já baixados
        except OSError:
            pass
    os.makedirs(d, exist_ok=True)
    return d


def models_dir():
    d = os.path.join(data_dir(), "models")
    os.makedirs(d, exist_ok=True)
    return d


def piper_path():
    return os.path.join(models_dir(), PIPER_VOICE + ".onnx")


def tem_internet(timeout=3.0):
    try:
        socket.create_connection(("huggingface.co", 443), timeout).close()
        return True
    except OSError:
        return False


# ----------------------------------------------------------------------------
# Download robusto (Hugging Face limita por IP: erro 429, comum em rede de empresa)
# ----------------------------------------------------------------------------
HF_BASE = "https://huggingface.co"
WHISPER_REPOS = {          # "xxx.en" = só inglês (mais preciso e rápido); sem ".en" = multilíngue
    "tiny.en": "Systran/faster-whisper-tiny.en",
    "base.en": "Systran/faster-whisper-base.en",
    "small.en": "Systran/faster-whisper-small.en",
    "medium.en": "Systran/faster-whisper-medium.en",
    "tiny": "Systran/faster-whisper-tiny",
    "base": "Systran/faster-whisper-base",
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
}


class ErroDownload(Exception):
    pass


def _token():
    return os.getenv("HF_TOKEN") or os.getenv("HUGGING_FACE_HUB_TOKEN")


class _Redirect(urllib.request.HTTPRedirectHandler):
    """Não manda o token para outro servidor (CDN) quando há redirecionamento."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        novo = super().redirect_request(req, fp, code, msg, headers, newurl)
        if novo is not None and urllib.parse.urlparse(newurl).netloc != urllib.parse.urlparse(req.full_url).netloc:
            novo.remove_header("Authorization")
        return novo


def baixar(url, dest, opcional=False, tentativas=6):
    """Baixa url -> dest com progresso, retomada e nova tentativa (respeita o Retry-After do 429).
    Devolve False só se for opcional e não existir (404)."""
    nome = os.path.basename(dest)
    tmp = dest + ".part"
    opener = urllib.request.build_opener(_Redirect)
    ultimo = None
    for i in range(tentativas):
        h = {"User-Agent": f"{NOME}/{VERSAO}"}
        if _token():
            h["Authorization"] = f"Bearer {_token()}"
        pos = os.path.getsize(tmp) if os.path.exists(tmp) else 0
        if pos:
            h["Range"] = f"bytes={pos}-"
        espera = min(60, 5 * 2 ** i)
        try:
            with opener.open(urllib.request.Request(url, headers=h), timeout=60) as r:
                parcial = getattr(r, "status", 200) == 206
                feito = pos if parcial else 0
                total = int(r.headers.get("Content-Length") or 0) + feito
                marca = 0.0
                with open(tmp, "ab" if parcial else "wb") as f:
                    while True:
                        bloco = r.read(1 << 20)
                        if not bloco:
                            break
                        f.write(bloco)
                        feito += len(bloco)
                        if total > 2_000_000 and time.time() - marca > 2:   # só arquivos grandes
                            marca = time.time()
                            print(f"  baixando {nome}: {feito / 1e6:.0f}/{total / 1e6:.0f} MB", end="\r", flush=True)
            os.replace(tmp, dest)
            print(f"  {nome}: ok" + " " * 30)
            return True
        except urllib.error.HTTPError as e:
            ultimo = e
            if e.code == 404 and opcional:
                return False
            if e.code == 416 and pos:                       # já estava completo
                os.replace(tmp, dest)
                return True
            if e.code in (429, 500, 502, 503, 504):
                ra = e.headers.get("Retry-After") if e.headers else None
                if ra and ra.isdigit():
                    espera = min(120, int(ra))
            else:
                raise ErroDownload(f"{nome}: HTTP {e.code}")
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            ultimo = e
            espera = min(30, 3 * (i + 1))
        if i < tentativas - 1:
            print(f"  {nome}: servidor ocupado/limitando ({ultimo}). Nova tentativa em {espera}s "
                  f"({i + 1}/{tentativas - 1})...")
            time.sleep(espera)
    raise ErroDownload(f"{nome}: {ultimo}")


def _ajuda_download(o_que, pasta, urls, detalhe):
    return (
        f"Não consegui baixar {o_que} ({detalhe}).\n\n"
        "O Hugging Face limita downloads por IP (erro 429) — comum em rede de empresa. Opções:\n"
        "1) Espere alguns minutos e abra de novo (o download continua de onde parou).\n"
        f"2) Crie uma conta grátis em huggingface.co, gere um token (Settings > Access Tokens) e coloque\n"
        f"   HF_TOKEN=hf_... num arquivo .env em: {data_dir()}\n"
        f"3) Baixe os arquivos pelo navegador (em casa, por exemplo) e coloque em:\n   {pasta}\n   "
        + "\n   ".join(urls)
    )


def _modelo_whisper_completo(pasta):
    obrig = all(os.path.exists(os.path.join(pasta, n)) for n in ("config.json", "model.bin", "tokenizer.json"))
    vocab = any(os.path.exists(os.path.join(pasta, n)) for n in ("vocabulary.txt", "vocabulary.json"))
    return obrig and vocab


def _caches_hf():
    """Onde o Hugging Face guarda modelos: a pasta do Klar (versões antigas) e o cache padrão do usuário."""
    hf_home = os.getenv("HF_HOME") or os.path.join(os.path.expanduser("~"), ".cache", "huggingface")
    return [models_dir(), os.getenv("HF_HUB_CACHE") or os.path.join(hf_home, "hub")]


def _modelo_em_cache(repo):
    """Procura um modelo COMPLETO já baixado antes (por versões antigas do Klar ou pelo faster-whisper)."""
    nome = "models--" + repo.replace("/", "--")
    for base in _caches_hf():
        snaps = glob.glob(os.path.join(base, nome, "snapshots", "*"))
        for snap in sorted(snaps, key=os.path.getmtime, reverse=True):
            if _modelo_whisper_completo(snap):
                return snap
    return None


def garantir_modelo_whisper(tamanho):
    """Devolve a pasta local do modelo, baixando direto (sem a API do Hub) se ainda não existir.
    Se `tamanho` não for um dos padrões, devolve-o como está (nome do faster-whisper ou caminho)."""
    repo = WHISPER_REPOS.get(tamanho)
    if not repo:
        return tamanho
    pasta = os.path.join(models_dir(), "whisper-" + tamanho)
    if _modelo_whisper_completo(pasta):
        print(f"Modelo de transcrição '{tamanho}': já baixado.")
        return pasta
    achado = _modelo_em_cache(repo)
    if achado:
        print(f"Modelo de transcrição '{tamanho}': já baixado antes, reaproveitando.")
        return achado
    os.makedirs(pasta, exist_ok=True)
    base = f"{HF_BASE}/{repo}/resolve/main/"
    print(f"Baixando o modelo de transcrição '{tamanho}' (só na primeira vez)...")
    try:
        for nome in ("config.json", "tokenizer.json", "model.bin"):
            if not os.path.exists(os.path.join(pasta, nome)):
                baixar(base + nome, os.path.join(pasta, nome))
        if not any(os.path.exists(os.path.join(pasta, n)) for n in ("vocabulary.txt", "vocabulary.json")):
            if not baixar(base + "vocabulary.txt", os.path.join(pasta, "vocabulary.txt"), opcional=True):
                baixar(base + "vocabulary.json", os.path.join(pasta, "vocabulary.json"), opcional=True)
        if not os.path.exists(os.path.join(pasta, "preprocessor_config.json")):
            baixar(base + "preprocessor_config.json", os.path.join(pasta, "preprocessor_config.json"), opcional=True)
    except ErroDownload as e:
        nomes = ["config.json", "tokenizer.json", "model.bin", "vocabulary.txt"]
        raise SystemExit(_ajuda_download(f"o modelo '{tamanho}'", pasta, [base + n for n in nomes], e))
    if not _modelo_whisper_completo(pasta):
        raise SystemExit(f"O modelo '{tamanho}' ficou incompleto em {pasta}. Apague a pasta e tente de novo.")
    return pasta


def garantir_voz_piper():
    """Baixa a voz pt-BR do Piper na primeira vez (~60 MB). Devolve o caminho do modelo."""
    p = piper_path()
    if os.path.exists(p) and os.path.exists(p + ".json"):
        print("Voz offline: já baixada.")
        return p
    print("Baixando a voz em português (só na primeira vez, ~60 MB)...")
    urls = []
    try:
        for suf in ("", ".json"):
            url = PIPER_URL + PIPER_VOICE + ".onnx" + suf
            urls.append(url)
            baixar(url, p + suf)
    except ErroDownload as e:
        raise SystemExit(_ajuda_download("a voz offline", models_dir(), urls, e))
    return p


def resolver_motores(args):
    """Preenche o que o usuário não escolheu: com chave da OpenAI usa a nuvem, senão tudo offline."""
    tem_chave = bool(os.getenv("OPENAI_API_KEY"))
    if args.offline:
        args.stt, args.translator, args.tts = "local", "argos", "piper"
    online = {"stt": "openai", "translator": "llm", "tts": "edge"}
    offline = {"stt": "local", "translator": "argos", "tts": "piper"}
    padrao = online if tem_chave else offline
    for campo, valor in padrao.items():
        if getattr(args, campo) is None:
            setattr(args, campo, valor)
