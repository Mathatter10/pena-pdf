@echo off
cd /d "%~dp0"
start "" http://localhost:8765/index.html
where node >nul 2>nul
if %errorlevel%==0 (
  node server.js 8765
) else (
  python -m http.server 8765 --bind 127.0.0.1
)
