"""Gera o app empacotado (sem terminal) para o sistema ATUAL e o arquivo para distribuir.

  Windows -> dist/Klar-<versão>-Windows.zip   (pasta Klar/ com Klar.exe)
  macOS   -> dist/Klar-<versão>-macOS-<AppleSilicon|Intel>.dmg   (Klar.app)
  Linux   -> dist/Klar-<versão>-Linux-<x64|arm64>.tar.gz  (pasta Klar/ com o executável Klar)

Não dá pra gerar o app de um sistema a partir de outro: rode em cada um (o GitHub Actions faz isso,
veja ../.github/workflows/release.yml).

    pip install -r requirements-build.txt
    python build.py
"""
import importlib.util
import os
import platform
import plistlib
import shutil
import subprocess
import sys
import tarfile

import PyInstaller.__main__ as pyi

import config

AQUI = os.path.dirname(os.path.abspath(__file__))
os.chdir(AQUI)

PACOTES = ["faster_whisper", "ctranslate2", "argostranslate", "sentencepiece", "minisbd",
           "piper", "piper_tts", "onnxruntime", "soundcard", "miniaudio", "edge_tts", "openai", "av", "tokenizers",
           "mss", "PIL", "winocr", "pytesseract", "dotenv"]
MODULOS = ["overlay", "config", "setup_gui", "preparar", "legendas_tela", "splash", "audio", "engines"]

arq = platform.machine().lower()
ARQ = "arm64" if arq in ("arm64", "aarch64") else "x64"


def icone():
    nome = {"win32": "klar.ico", "darwin": "klar.icns"}.get(sys.platform, "klar.png")
    return os.path.join("icons", nome)


def empacotar_pyinstaller():
    args = ["app.py", "--name", "Klar", "--noconfirm", "--clean", "--onedir", "--windowed",
            "--icon", icone(), "--add-data", f"icons{os.pathsep}icons"]
    for m in MODULOS:
        args += ["--hidden-import", m]
    if sys.platform == "darwin":
        args += ["--osx-bundle-identifier", "com.strongreen.klar"]
    for pkg in PACOTES:
        if importlib.util.find_spec(pkg):               # só inclui o que está instalado
            args += ["--collect-all", pkg]
        else:
            print(f"aviso: {pkg} não está instalado, não entra no app")
    pyi.run(args)


def ajustar_mac():
    """Avisos de permissão (o macOS só pergunta se o texto existir) + assinatura ad hoc."""
    pl = os.path.join("dist", "Klar.app", "Contents", "Info.plist")
    with open(pl, "rb") as f:
        d = plistlib.load(f)
    d.update({
        "CFBundleDisplayName": "Klar",
        "CFBundleShortVersionString": config.VERSAO,
        "CFBundleVersion": config.VERSAO,
        "LSApplicationCategoryType": "public.app-category.productivity",
        "NSMicrophoneUsageDescription": "O Klar escuta o áudio da reunião (pelo BlackHole) para traduzir e falar.",
        "NSHighResolutionCapable": True,
    })
    with open(pl, "wb") as f:
        plistlib.dump(d, f)
    # alterar o Info.plist invalida a assinatura; refaz a ad hoc (sem ela, no Apple Silicon o app nem abre)
    subprocess.run(["codesign", "--force", "--deep", "--sign", "-", os.path.join("dist", "Klar.app")], check=False)


def compactar():
    if sys.platform == "win32":
        destino = os.path.join("dist", f"Klar-{config.VERSAO}-Windows")
        shutil.make_archive(destino, "zip", "dist", "Klar")
        return destino + ".zip"
    if sys.platform == "darwin":
        destino = os.path.join("dist", f"Klar-{config.VERSAO}-macOS-{'AppleSilicon' if ARQ == 'arm64' else 'Intel'}.dmg")
        if os.path.exists(destino):
            os.remove(destino)
        subprocess.run(["hdiutil", "create", "-volname", "Klar", "-srcfolder", os.path.join("dist", "Klar.app"),
                        "-ov", "-format", "UDZO", destino], check=True)
        return destino
    destino = os.path.join("dist", f"Klar-{config.VERSAO}-Linux-{ARQ}.tar.gz")
    shutil.copy(os.path.join("icons", "klar.png"), os.path.join("dist", "Klar", "klar.png"))
    with open(os.path.join("dist", "Klar", "Klar.desktop"), "w", encoding="utf-8") as f:
        f.write("[Desktop Entry]\nType=Application\nName=Klar\nComment=Tradutor ao vivo EN-PT\n"
                "Exec=sh -c 'cd \"$(dirname \"%k\")\" && ./Klar'\nIcon=klar\nTerminal=false\nCategories=AudioVideo;Utility;\n")
    with tarfile.open(destino, "w:gz") as t:
        t.add(os.path.join("dist", "Klar"), arcname="Klar")
    return destino


if __name__ == "__main__":
    empacotar_pyinstaller()
    if sys.platform == "darwin":
        ajustar_mac()
    print("\nPronto:", compactar())
