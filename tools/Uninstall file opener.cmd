@echo off
rem Removes the P-FR file opener for this Windows user.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall-file-opener.ps1"
echo.
pause
