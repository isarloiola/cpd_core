@echo off
title CPD Core - Agendar Desligamento Diario 19:30
color 0B

:: Verifica permissao de Administrador (Compativel com Windows 7, 10 e 11)
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [!] Solicitando permissao de Administrador...
    echo Set UAC = CreateObject^("Shell.Application"^) > "%temp%\getadmin_desl.vbs"
    echo UAC.ShellExecute "%~s0", "", "", "runas", 1 >> "%temp%\getadmin_desl.vbs"
    "%temp%\getadmin_desl.vbs"
    del /f /q "%temp%\getadmin_desl.vbs" >nul 2>&1
    exit /b
)

echo ============================================================================
echo   CPD CORE - ROTINA DIARIA DE DESLIGAMENTO AUTOMATICO (19:30)
echo ============================================================================
echo.
echo [1/2] Removendo agendamentos antigos (se existirem)...
schtasks /Delete /TN "CPD_Core_Desligamento_19h30" /F >nul 2>&1

echo [2/2] Criando tarefa diaria no Agendador do Windows para 19:30...
schtasks /Create /SC DAILY /TN "CPD_Core_Desligamento_19h30" /TR "shutdown.exe /s /f /t 60 /c \"Rotina CPD Core: O computador sera desligado automaticamente em 60 segundos (19:30). Salve seus trabalhos.\"" /ST 19:30 /RU SYSTEM /RL HIGHEST /F

if %errorLevel% equ 0 (
    echo.
    echo [OK] SUCESSO! O computador desligara todos os dias as 19:30.
    echo      ^(Com aviso de 60 segundos na tela antes de fechar os programas^).
    echo.
    echo DICA: Para cancelar um desligamento em andamento, digite: shutdown /a
) else (
    color 0C
    echo.
    echo [ERRO] Nao foi possivel criar a tarefa. Execute como Administrador.
)

echo.
pause
