@echo off
title CPD Core - Reset Completo de Rede e DNS
color 0A

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [!] Solicitando permissao de Administrador...
    echo Set UAC = CreateObject^("Shell.Application"^) > "%temp%\getadmin_net.vbs"
    echo UAC.ShellExecute "%~s0", "", "", "runas", 1 >> "%temp%\getadmin_net.vbs"
    "%temp%\getadmin_net.vbs"
    del /f /q "%temp%\getadmin_net.vbs" >nul 2>&1
    exit /b
)

echo ============================================================================
echo   CPD CORE - RESET DE REDE, CACHE DNS E WINSOCK
echo ============================================================================
echo.
echo [1/4] Limpando cache de DNS (flushdns)...
ipconfig /flushdns

echo [2/4] Renovando endereco IP na rede local...
ipconfig /release >nul 2>&1
ipconfig /renew

echo [3/4] Limpando tabela ARP e cache NetBIOS...
arp -d * >nul 2>&1
nbtstat -R >nul 2>&1
nbtstat -RR >nul 2>&1

echo [4/4] Resetando catalogo Winsock...
netsh winsock reset >nul 2>&1

echo.
echo [OK] Rede e DNS renovados com sucesso!
echo.
pause
