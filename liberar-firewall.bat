@echo off
chcp 65001 >nul
setlocal
set "REGRA=Controle Streaming (porta 8765)"
if "%~1"=="confirmado" goto fazer

echo Este arquivo cria uma regra no Firewall do Windows, para o celular alcançar este notebook.
echo - Programa: só o Node.js instalado neste notebook
echo - Porta: 8765
echo - Rede: só em redes marcadas como privadas, e só para aparelhos da mesma rede
echo Para desfazer, use remover-firewall.bat.
echo.
choice /c SN /m "Criar a regra?"
if not "%errorlevel%"=="1" exit /b 0
rem Abre o aviso normal do Windows, que pede a permissão de administrador.
powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList 'confirmado' -Verb RunAs"
exit /b

:fazer
set "NODE="
for /f "delims=" %%N in ('node -p process.execPath') do set "NODE=%%N"
if not defined NODE (
  echo Não encontrei o Node.js. Nada foi mudado.
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="%REGRA%" >nul
netsh advfirewall firewall add rule name="%REGRA%" dir=in action=allow protocol=TCP localport=8765 profile=private remoteip=localsubnet program="%NODE%"
if errorlevel 1 (echo Não consegui criar a regra.) else (echo Regra criada.)
pause
