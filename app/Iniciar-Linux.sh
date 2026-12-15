#!/bin/bash
cd "$(dirname "$0")"
command -v python3 >/dev/null || { echo "Instale o Python 3 (sudo apt install python3 python3-venv python3-tk libpulse0)"; exit 1; }
python3 -c "import tkinter" 2>/dev/null || { echo "Falta o Tk: sudo apt install python3-tk"; exit 1; }
[ -d .venv ] || { echo "Primeira vez: criando o ambiente..."; python3 -m venv .venv || { echo "sudo apt install python3-venv"; exit 1; }; }
source .venv/bin/activate
# Confere o que já está instalado e instala só o que falta
python preparar.py || exit 1
python app.py "$@"
