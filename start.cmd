@echo off
title Your Job For You
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo This app needs Node.js, which is free. Opening the download page now.
  echo Install it, then double-click this file again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||(a===24&&b>=2)?0:1)"
if errorlevel 1 (
  echo Your Node.js is too old. Install the latest version from the page that opens, then try again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
echo Keep this window open while you use the app. Close it to stop.
node --env-file-if-exists=.env src/server.mjs --open
pause
