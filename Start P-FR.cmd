@echo off
rem Starts P-FR with full file access (needs Python, nothing else).
rem The window closes by itself; P-FR stops a few minutes after you close the app window.
cd /d "%~dp0"
where pyw >nul 2>nul && (start "" pyw -3 "%~dp0pfr.py" & exit /b)
where pythonw >nul 2>nul && (start "" pythonw "%~dp0pfr.py" & exit /b)
where py >nul 2>nul && (start "P-FR" /min py -3 "%~dp0pfr.py" & exit /b)
start "P-FR" /min python "%~dp0pfr.py"
