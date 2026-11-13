@echo off
title Skyfire
rem Opens Skyfire in its own window (Microsoft Edge or Google Chrome in app mode, built into Windows 10/11);
rem closing the game window stops the game server. Nothing is installed (use "Install Skyfire (Windows).bat" for shortcuts).
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File "%~dp0game\launch.ps1"
if not errorlevel 1 goto :eof
echo.
echo Skyfire could not open its own window. Starting the plain server and the default browser...
cd /d "%~dp0game"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0game\server.ps1"
if not errorlevel 1 goto :eof
echo.
echo The PowerShell server did not start. Trying Python or Node.js...
where py >nul 2>nul && ( py serve.py & goto :eof )
where python >nul 2>nul && ( python serve.py & goto :eof )
where node >nul 2>nul && ( node serve.mjs & goto :eof )
echo.
echo Could not start a local server. See README.txt for other ways to play.
pause
