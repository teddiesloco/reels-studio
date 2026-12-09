@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

rem Reels Studio v4.0 (MIT) — 1-Click Windows Launcher
cd /d "%~dp0"

echo ==========================================
echo   Reels Studio v4.0 (MIT - Local-First)
echo ==========================================

where node >nul 2>&1
if errorlevel 1 (
  echo [LOI] May chua cai Node.js ^>= 20.
  echo Khac phuc 1 buoc: tai Node.js LTS tai https://nodejs.org hoac chay: winget install OpenJS.NodeJS.LTS
  pause
  exit /b 1
)

where ffmpeg >nul 2>&1
if errorlevel 1 (
  echo [CANH BAO] Chua tim thay FFmpeg tren PATH.
  echo Khac phuc 1 buoc: winget install Gyan.FFmpeg
)

set "PROJECT_DIR=%~1"
if "%PROJECT_DIR%"=="" (
  set "PROJECT_DIR=%~dp0work"
)
if not exist "%PROJECT_DIR%" mkdir "%PROJECT_DIR%"

if "%REELS_STUDIO_PORT%"=="" set "REELS_STUDIO_PORT=7717"
if "%REELS_STUDIO_TOKEN%"=="" (
  for /f "delims=" %%T in ('node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"') do set "REELS_STUDIO_TOKEN=%%T"
)

set "STUDIO_URL=http://127.0.0.1:%REELS_STUDIO_PORT%/?token=%REELS_STUDIO_TOKEN%"
echo Thu muc du an: %PROJECT_DIR%
echo Dang mo trinh duyet tai: http://127.0.0.1:%REELS_STUDIO_PORT%

start "" cmd /c "timeout /t 2 /nobreak >nul && start "" "%STUDIO_URL%""
node "%~dp0bin\reels-studio.mjs" studio --project "%PROJECT_DIR%" --port "%REELS_STUDIO_PORT%"
endlocal
