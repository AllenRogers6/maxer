@echo off
setlocal
cd /d "%~dp0"
if not exist "%LOCALAPPDATA%\Maxer" mkdir "%LOCALAPPDATA%\Maxer"
set "MAXER_DATA_DIR=%LOCALAPPDATA%\Maxer"
set "MAXER_BROWSER_DRIVER=playwright"
set "PLAYWRIGHT_BROWSERS_PATH=%~dp0runtime\browsers"
set "HOST=127.0.0.1"
set "PORT=4173"
set "ORIGIN=http://127.0.0.1:4173"
start "" /min powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:4173'"
echo Starting Maxer. Keep this window open while you use the app.
echo Your data is stored in %MAXER_DATA_DIR%.
"%~dp0runtime\node.exe" "%~dp0scripts\desktop.mjs"
if errorlevel 1 echo Maxer stopped with an error. Check the message above.
pause
