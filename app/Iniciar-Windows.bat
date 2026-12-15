@echo off
chcp 65001 >nul
title Klar
cd /d "%~dp0"
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo Python nao encontrado. Instale em https://www.python.org/downloads/ ^(marque "Add python.exe to PATH"^) e rode de novo.
  start https://www.python.org/downloads/
  pause
  exit /b 1
)
if not exist .venv\Scripts\activate.bat (
  echo Primeira vez: criando o ambiente...
  %PY% -m venv .venv || goto erro
)
call .venv\Scripts\activate.bat
rem Confere o que ja esta instalado e instala so o que falta
python preparar.py || goto erro
python app.py %*
pause
exit /b 0
:erro
echo.
echo Algo deu errado na preparacao. Veja a mensagem acima.
pause
exit /b 1
