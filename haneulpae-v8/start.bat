@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from nodejs.org, then run this again.
  start "" https://nodejs.org
  pause
  exit /b
)
chcp 65001 >nul
start "" cmd /c "timeout /t 2 >nul & start http://localhost:3000"
node server.js
pause
