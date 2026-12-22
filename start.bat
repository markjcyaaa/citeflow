@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title CiteFlow

where pnpm >nul 2>nul
if errorlevel 1 (
  echo [CiteFlow] pnpm was not found on PATH.
  echo Install Node.js 20+ and pnpm first ^(npm install -g pnpm^), then double-click start.bat again.
  pause
  exit /b 1
)

if not exist "node_modules\vite" (
  echo [CiteFlow] Installing dependencies with pnpm install ...
  call pnpm install
  if errorlevel 1 (
    echo [CiteFlow] Dependency installation failed.
    pause
    exit /b 1
  )
)

echo.
echo  CiteFlow is starting...
echo    Server : http://127.0.0.1:18787
echo    Web UI : http://localhost:5173
echo  Keep this window open; press Ctrl+C (or close it) to stop both services.
echo.

if not defined CITEFLOW_NO_BROWSER (
  start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 6; Start-Process 'http://localhost:5173/'"
)

call pnpm dev
set "EXITCODE=%ERRORLEVEL%"
if not "%EXITCODE%"=="0" (
  echo.
  echo [CiteFlow] Services exited with code %EXITCODE%.
  pause
)
exit /b %EXITCODE%
