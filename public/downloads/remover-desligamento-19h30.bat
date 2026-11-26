@echo off
title CPD Core - Remover Desligamento Automatico 19:30
color 0E

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo Set UAC = CreateObject^("Shell.Application"^) > "%temp%\getadmin_rem.vbs"
    echo UAC.ShellExecute "%~s0", "", "", "runas", 1 >> "%temp%\getadmin_rem.vbs"
    "%temp%\getadmin_rem.vbs"
    del /f /q "%temp%\getadmin_rem.vbs" >nul 2>&1
    exit /b
)

echo ============================================================================
echo   CPD CORE - CANCELAR / REMOVER ROTINA DE DESLIGAMENTO 19:30
echo ============================================================================
echo.
shutdown.exe /a >nul 2>&1
schtasks /Delete /TN "CPD_Core_Desligamento_19h30" /F

echo.
echo [OK] Rotina de desligamento diario removida deste computador.
echo.
pause
