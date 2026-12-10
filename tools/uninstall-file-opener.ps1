# Removes the P-FR file opener for this Windows user.
Remove-Item -Path 'HKCU:\Software\Classes\pfr' -Recurse -ErrorAction SilentlyContinue
Remove-Item -Path 'HKCU:\Software\P-FR' -Recurse -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA 'P-FR') -Recurse -ErrorAction SilentlyContinue
Write-Host 'The P-FR file opener was removed. Your data folder and files were not touched.'
