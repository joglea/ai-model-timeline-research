@echo off
cd /d "%~dp0"
curl.exe --silent --fail --max-time 5 http://127.0.0.1:8751/healthz >nul 2>&1
if errorlevel 1 (
  call pm2 start ecosystem.config.cjs
  if errorlevel 1 (
    pause
    exit /b 1
  )
  timeout /t 2 /nobreak >nul
)
start "" http://127.0.0.1:8751/
