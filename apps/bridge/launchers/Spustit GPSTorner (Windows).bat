@echo off
rem GPSTorner - spusteni ve Windows (dvojklik). Start GPSTorner on Windows (double-click).
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(+process.versions.node.split('.')[0] >= 20 ? 0 : 1)"
if errorlevel 1 goto nonode
echo   Pro ukonceni zavrete toto okno. / Close this window to quit.
node app\src\cli.mjs --open
pause
exit /b 0
:nonode
echo.
echo   GPSTorner potrebuje Node.js 20 nebo novejsi (zdarma). / GPSTorner needs Node.js 20+ (free).
echo   Oteviram https://nodejs.org - stahnete verzi LTS, nainstalujte ji a spustte GPSTorner znovu.
start "" "https://nodejs.org/"
pause
exit /b 1
