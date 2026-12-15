"""Confere quais bibliotecas já estão instaladas e instala SÓ as que faltam.

Usa apenas a biblioteca padrão do Python, então roda antes de qualquer dependência existir.
- Os lançadores chamam `python preparar.py` (bibliotecas básicas).
- O app chama `garantir(pacotes_para(args))` para o que o modo escolhido precisa
  (as bibliotecas do modo offline são grandes e só são instaladas se você usar esse modo).
"""
import importlib
import importlib.metadata as md
import re
import subprocess
import sys

# (nome no PyPI, versão mínima ou None)
CORE = [("numpy", None), ("soundcard", "0.4.5"), ("python-dotenv", None)]
OPENAI = [("openai", "1.40")]
EDGE = [("edge-tts", "6.1"), ("miniaudio", "1.60")]
OFFLINE_STT = [("faster-whisper", None)]
OFFLINE_TRAD = [("argostranslate", None)]
OFFLINE_VOZ = [("piper-tts", None)]
OFFLINE = OFFLINE_STT + OFFLINE_TRAD + OFFLINE_VOZ
ZOOM = [("mss", None), ("Pillow", None)]                 # modo "legenda do Zoom": captura de tela
OCR_WINDOWS = [("winocr", None)]
OCR_TESSERACT = [("pytesseract", None)]


def _tupla(v):
    nums = [int(x) for x in re.findall(r"\d+", v)[:3]]
    return tuple(nums + [0] * (3 - len(nums)))


def instalado(nome, minimo=None):
    """True se o pacote já está instalado (e, se pedido, na versão mínima)."""
    try:
        v = md.version(nome)
    except md.PackageNotFoundError:
        return False
    return not (minimo and _tupla(v) < _tupla(minimo))


def faltando(pacotes):
    return [(n, m) for n, m in pacotes if not instalado(n, m)]


def pacotes_para(args):
    """Lista o que o modo escolhido (args.stt / translator / tts) precisa."""
    p = list(CORE)
    if "openai" in (args.stt, args.tts) or args.translator == "llm":
        p += OPENAI
    if args.stt == "local":
        p += OFFLINE_STT
    if args.translator == "argos":
        p += OFFLINE_TRAD
    if args.tts == "edge":
        p += EDGE
    if args.tts == "piper":
        p += OFFLINE_VOZ
    if getattr(args, "zoom", False):
        p += ZOOM
        ocr = getattr(args, "ocr", "auto")
        if ocr == "windows" or (ocr == "auto" and sys.platform.startswith("win")):
            p += OCR_WINDOWS
        if ocr in ("tesseract", "auto"):                  # no auto também serve de plano B no Windows
            p += OCR_TESSERACT
    return list(dict.fromkeys(p))           # sem repetidos, mantendo a ordem


def garantir(pacotes, avisar_se_ok=False):
    if getattr(sys, "frozen", False):        # app empacotado já vem com tudo dentro
        return
    falta = faltando(pacotes)
    if not falta:
        if avisar_se_ok:
            print("Bibliotecas: tudo já instalado, nada a baixar.")
        return
    nomes = [f"{n}>={m}" if m else n for n, m in falta]
    print("Instalando só o que falta:", ", ".join(nomes))
    if any(n in dict(OFFLINE) for n, _ in falta):
        print("(O modo offline usa bibliotecas grandes: pode levar vários minutos.)")
    r = subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check", *nomes])
    importlib.invalidate_caches()
    ainda = faltando(pacotes)
    if r.returncode != 0 or ainda:
        raise SystemExit(
            "Não consegui instalar: " + ", ".join(n for n, _ in (ainda or falta)) + ".\n"
            "Confira a internet (ou se a rede do trabalho bloqueia o pip) e tente de novo.\n"
            "Se aparecer 'externally-managed-environment', abra pelo lançador (Iniciar-...), que cria o ambiente .venv."
        )


if __name__ == "__main__":
    garantir(CORE, avisar_se_ok=True)
