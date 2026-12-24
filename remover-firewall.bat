@echo off
chcp 65001 >nul
setlocal
set "REGRA=Controle Streaming (porta 8765)"
if "%~1"=="confirmado" goto fazer

echo Este arquivo remove a regra "Controle Streaming (porta 8765)" do Firewall do Windows.
echo O celular deixa de alcançar o app neste notebook.
echo.
choice /c SN /m "Remover a regra?"
if not "%errorlevel%"=="1" exit /b 0
rem Abre o aviso normal do Windows, que pede a permissão de administrador.
powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList 'confirmado' -Verb RunAs"
exit /b

:fazer
netsh advfirewall firewall delete rule name="%REGRA%"
pause
