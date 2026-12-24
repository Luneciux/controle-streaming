@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Controle Streaming

node -e "process.exit(+process.versions.node.split('.')[0] >= 20 ? 0 : 1)" >nul 2>nul
if errorlevel 1 (
  echo Este programa precisa do Node.js 20 ou mais novo.
  echo Baixe a versão LTS no site oficial, instale e abra este arquivo de novo:
  echo https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\qrcode" (
  echo Instalando o que falta...
  call npm.cmd ci
  if errorlevel 1 (
    echo Não consegui instalar. Confira a internet e tente de novo.
    pause
    exit /b 1
  )
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo Criei o arquivo .env. Cole nele as duas chaves e salve. O README explica como conseguir.
)

node servidor.js %*
if errorlevel 1 pause
