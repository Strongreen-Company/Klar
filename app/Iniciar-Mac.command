#!/bin/bash
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null; then
  echo "Python 3 não encontrado. Instale em https://www.python.org/downloads/ e rode de novo."; open https://www.python.org/downloads/; read -p "Enter para sair"; exit 1
fi
if ! system_profiler SPAudioDataType 2>/dev/null | grep -qi blackhole; then
  echo "=============================================================="
  echo " Falta o BlackHole (driver de áudio virtual), necessário no Mac"
  echo " para capturar o som do Zoom:   brew install blackhole-2ch"
  echo " Depois crie um 'Dispositivo de saídas múltiplas' (fone + BlackHole)"
  echo " em Configuração de Áudio MIDI e use-o como saída. Veja o README."
  echo "=============================================================="
fi
[ -d .venv ] || { echo "Primeira vez: criando o ambiente..."; python3 -m venv .venv || exit 1; }
source .venv/bin/activate
# Confere o que já está instalado e instala só o que falta
python preparar.py || { read -p "Erro na preparação. Enter para sair"; exit 1; }
python app.py "$@"
read -p "Enter para fechar"
