@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22.18 or newer & pause & exit /b 1)
node dist\server.cjs --open
pause
