@echo off
title CPD Core - Ajuste Automatico de Hora a cada 30 Minutos (Win 7/10/11)
color 0A

:: Verifica permissao de Administrador (Compativel com Windows 7, 8, 10 e 11)
net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [!] Solicitando permissao de Administrador...
    echo Set UAC = CreateObject^("Shell.Application"^) > "%temp%\getadmin_hora.vbs"
    echo UAC.ShellExecute "%~s0", "", "", "runas", 1 >> "%temp%\getadmin_hora.vbs"
    "%temp%\getadmin_hora.vbs"
    del /f /q "%temp%\getadmin_hora.vbs" >nul 2>&1
    exit /b
)

echo ============================================================================
echo   CPD CORE - SINCRONIZADOR DE HORA AUTOMATICO (30 EM 30 MINUTOS)
echo   Especial para Windows 7 / 10 / 11 que perdem hora ou bateria CMOS fraca
echo ============================================================================
echo.

echo [1/6] Ajustando Fuso Horario para Brasilia (UTC-03:00)...
tzutil /s "E. South America Standard Time" >nul 2>&1

echo [2/6] Liberando correcao de grandes diferencas de data/hora no Registro (Win7)...
reg add "HKLM\SYSTEM\CurrentControlSet\Services\W32Time\Config" /v MaxPosPhaseCorrection /t REG_DWORD /d 0xFFFFFFFF /f >nul 2>&1
reg add "HKLM\SYSTEM\CurrentControlSet\Services\W32Time\Config" /v MaxNegPhaseCorrection /t REG_DWORD /d 0xFFFFFFFF /f >nul 2>&1
reg add "HKLM\SYSTEM\CurrentControlSet\Services\W32Time\Parameters" /v Type /t REG_SZ /d "NTP" /f >nul 2>&1

echo [3/6] Ativando servico Horario do Windows (w32time) em modo Automatico...
sc config w32time start= auto >nul 2>&1
net start w32time >nul 2>&1

echo [4/6] Configurando servidores oficiais NTP.br (a.st1.ntp.br / pool.ntp.org)...
w32tm /config /manualpeerlist:"a.st1.ntp.br,0x9 b.st1.ntp.br,0x9 c.st1.ntp.br,0x9 pool.ntp.org,0x9 time.windows.com,0x9" /syncfromflags:manual /reliable:yes /update >nul 2>&1
net stop w32time >nul 2>&1
net start w32time >nul 2>&1

echo [5/6] Criando script silencioso e rotina de 30 em 30 minutos no Agendador...
set "SYNC_SCRIPT=%SystemRoot%\cpd_core_sync_hora.cmd"
echo @echo off > "%SYNC_SCRIPT%"
echo sc config w32time start= auto ^>nul 2^>^&1 >> "%SYNC_SCRIPT%"
echo net start w32time ^>nul 2^>^&1 >> "%SYNC_SCRIPT%"
echo w32tm /config /update ^>nul 2^>^&1 >> "%SYNC_SCRIPT%"
echo w32tm /resync /force ^>nul 2^>^&1 >> "%SYNC_SCRIPT%"
echo if %%errorlevel%% neq 0 w32tm /resync /rediscover ^>nul 2^>^&1 >> "%SYNC_SCRIPT%"

schtasks /Delete /TN "CPD_Core_Sync_Hora_30min" /F >nul 2>&1
schtasks /Create /SC MINUTE /MO 30 /TN "CPD_Core_Sync_Hora_30min" /TR ""%SYNC_SCRIPT%"" /RU SYSTEM /RL HIGHEST /F

echo [6/6] Forcando sincronizacao imediata do relogio agora...
w32tm /resync /force >nul 2>&1
if %errorLevel% neq 0 (
    w32tm /resync /rediscover >nul 2>&1
)

echo.
echo ============================================================================
echo [OK] CONCLUIDO! O relogio sera sincronizado automaticamente a cada 30 min.
echo      Data atual do sistema: %date%  -  Hora atual: %time%
echo ============================================================================
echo.
pause
