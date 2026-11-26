@echo off
title CPD Core - Destravar Fila de Impressao (Spooler)
color 0B

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [!] Solicitando permissao de Administrador...
    echo Set UAC = CreateObject^("Shell.Application"^) > "%temp%\getadmin_spool.vbs"
    echo UAC.ShellExecute "%~s0", "", "", "runas", 1 >> "%temp%\getadmin_spool.vbs"
    "%temp%\getadmin_spool.vbs"
    del /f /q "%temp%\getadmin_spool.vbs" >nul 2>&1
    exit /b
)

echo ============================================================================
echo   CPD CORE - LIMPAR E DESTRAVAR FILA DE IMPRESSAO (SPOOLER)
echo ============================================================================
echo.
echo [1/3] Parando servico Spooler de Impressao...
net stop spooler /y

echo [2/3] Limpando documentos travados na fila...
del /Q /F /S "%systemroot%\System32\Spool\Printers\*.*" >nul 2>&1

echo [3/3] Reiniciando servico Spooler de Impressao...
net start spooler

echo.
echo [OK] Fila de impressao limpa e reiniciada com sucesso!
echo.
pause
