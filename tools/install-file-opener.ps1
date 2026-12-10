# Installs the P-FR file opener for this Windows user (no administrator rights needed).
# It lets the P-FR app open files of your data folder in Word, Excel and other programs.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $here 'pfr-open.ps1'
if (-not (Test-Path -LiteralPath $src)) { Write-Host 'pfr-open.ps1 is missing next to this script.'; exit 1 }

Write-Host 'P-FR file opener'
Write-Host '----------------'
Write-Host 'Choose your P-FR data folder in the window that opens (the folder that contains "P-FR data.json").'

$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = 'Choose your P-FR data folder (the folder that contains "P-FR data.json").'
$dlg.ShowNewFolderButton = $false
$prev = (Get-ItemProperty -Path 'HKCU:\Software\P-FR' -Name DataFolder -ErrorAction SilentlyContinue).DataFolder
if ($prev) { $dlg.SelectedPath = $prev }
if ($dlg.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { Write-Host 'Cancelled. Nothing was changed.'; exit 1 }
$data = $dlg.SelectedPath

if (-not (Test-Path -LiteralPath (Join-Path $data 'P-FR data.json'))) {
  $answer = [System.Windows.Forms.MessageBox]::Show("There is no ""P-FR data.json"" in:`n$data`n`nUse this folder anyway?", 'P-FR', 'YesNo', 'Question')
  if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { Write-Host 'Cancelled. Nothing was changed.'; exit 1 }
}

# Keep a copy of the opener in %LOCALAPPDATA%\P-FR, so it keeps working if the app folder moves
$destDir = Join-Path $env:LOCALAPPDATA 'P-FR'
if (-not (Test-Path -LiteralPath $destDir)) { New-Item -ItemType Directory -Path $destDir | Out-Null }
$dest = Join-Path $destDir 'pfr-open.ps1'
Copy-Item -LiteralPath $src -Destination $dest -Force
try { Unblock-File -LiteralPath $dest } catch { }

# Register the "pfr:" link type for this Windows user
$ps = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$command = "`"$ps`" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$dest`" `"%1`""
$key = 'HKCU:\Software\Classes\pfr'
if (-not (Test-Path $key)) { New-Item -Path $key | Out-Null }
Set-ItemProperty -Path $key -Name '(default)' -Value 'URL:P-FR file opener'
New-ItemProperty -Path $key -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
if (-not (Test-Path "$key\shell\open\command")) { New-Item -Path "$key\shell\open\command" -Force | Out-Null }
Set-ItemProperty -Path "$key\shell\open\command" -Name '(default)' -Value $command

if (-not (Test-Path 'HKCU:\Software\P-FR')) { New-Item -Path 'HKCU:\Software\P-FR' | Out-Null }
Set-ItemProperty -Path 'HKCU:\Software\P-FR' -Name 'DataFolder' -Value $data

Write-Host ''
Write-Host "Done. Data folder: $data"
Write-Host 'Go back to P-FR and click "It is installed". The first time, the browser asks whether to open'
Write-Host 'the link: tick "Always allow" if it is offered, then click Open.'
Write-Host 'If you move the data folder later, run this installer again.'
