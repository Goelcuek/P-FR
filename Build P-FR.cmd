@echo off
rem Builds P-FR.exe with the C# compiler that is part of Windows (.NET Framework 4). Nothing is downloaded.
setlocal
cd /d "%~dp0"
set "CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (
  echo The C# compiler of .NET Framework 4 was not found on this PC.
  pause
  exit /b 1
)
set "REFS=/r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll /r:System.IO.Compression.dll"
echo Building P-FR.exe ...
"%CSC%" /nologo /target:winexe /optimize+ /out:P-FR.exe /win32icon:windows\P-FR.ico %REFS% /r:windows\lib\Microsoft.Web.WebView2.Core.dll /r:windows\lib\Microsoft.Web.WebView2.WinForms.dll windows\Server.cs windows\App.cs windows\Web.cs
if errorlevel 1 (
  echo.
  echo The version with its own window could not be built. Building the version that uses an Edge window instead...
  "%CSC%" /nologo /target:winexe /optimize+ /define:NOWEBVIEW /out:P-FR.exe /win32icon:windows\P-FR.ico %REFS% windows\Server.cs windows\App.cs
  if errorlevel 1 (
    echo.
    echo Build failed. Please send the messages above.
    pause
    exit /b 1
  )
)
echo.
echo Done. Double-click P-FR.exe to start P-FR.
pause
