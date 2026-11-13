@echo off
title Install Skyfire
rem Installs Skyfire for this Windows user (no administrator rights): Start menu and desktop shortcuts,
rem an entry in Settings > Apps for uninstalling. Run it from the unzipped Skyfire folder.
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File "%~dp0game\install.ps1"
