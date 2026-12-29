@echo off
cd /d "%~dp0"
set PORT=3210
where node >nul 2>nul || (echo Install Node.js 22 or newer & pause & exit /b 1)
start "" "http://localhost:3210"
node server.cjs
pause
