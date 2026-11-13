@echo off
title Skyfire
rem Same as "Play Skyfire (Windows).bat", starting in the touch-screen layout (joystick and buttons).
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File "%~dp0game\launch.ps1" -Touch
if not errorlevel 1 goto :eof
echo.
echo Skyfire could not open its own window. See README.txt.
pause
