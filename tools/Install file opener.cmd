@echo off
rem Installs the P-FR file opener for this Windows user (no administrator rights needed).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-file-opener.ps1"
echo.
pause
