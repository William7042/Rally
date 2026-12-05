@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 or newer, then run this launcher again.
  pause
  exit /b 1
)
if not exist "node_modules\next\package.json" (
  call npm.cmd ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
set "NEXT_PUBLIC_MOCK=1"
set "NEXT_PUBLIC_DEMO=1"
echo Open the Local address printed below and add /demo
call npm.cmd run dev -- --hostname 127.0.0.1
pause

