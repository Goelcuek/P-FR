# P-FR file opener. Handles "pfr:" links clicked in the P-FR app:
#   pfr:open/<path>   open a file in its program (Word, Excel ...) or a folder in Windows Explorer
#   pfr:show/<path>   open Windows Explorer with the file selected
# <path> is relative to the P-FR data folder that the installer saved for this Windows user.
# Safety: anything outside that folder is refused, and programs or scripts are never started
# (they are only shown in Windows Explorer).
param([string]$Link)

$ErrorActionPreference = 'Stop'

function Say([string]$msg) {
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show($msg, 'P-FR', 'OK', 'Warning')
  exit 1
}

try { $root = (Get-ItemProperty -Path 'HKCU:\Software\P-FR' -Name DataFolder -ErrorAction Stop).DataFolder }
catch { Say 'The P-FR data folder is not set. Run "Install file opener.cmd" from the P-FR tools folder again.' }

if ($Link -notmatch '^pfr:(?://)?(open|show)/(.*)$') { Say "Unknown link: $Link" }
$action = $Matches[1]
$rel = [Uri]::UnescapeDataString(($Matches[2] -replace '[/?#]+$', '')).Replace('/', '\').Trim('\')

try {
  $rootFull = [IO.Path]::GetFullPath($root).TrimEnd('\')
  if ($rel) { $full = [IO.Path]::GetFullPath([IO.Path]::Combine($rootFull, $rel)) } else { $full = $rootFull }
} catch { Say "This path cannot be opened:`n$rel" }

$inside = ($full -eq $rootFull) -or $full.StartsWith($rootFull + '\', [StringComparison]::OrdinalIgnoreCase)
if (-not $inside) { Say "Refused: this is outside the P-FR data folder.`n$full" }
if (-not (Test-Path -LiteralPath $full)) { Say "Not found:`n$full`n`nIs the data folder reachable?`n$rootFull" }

$isDir = Test-Path -LiteralPath $full -PathType Container
$blocked = @('.exe', '.com', '.bat', '.cmd', '.ps1', '.psm1', '.psd1', '.ps1xml', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh',
  '.msi', '.msp', '.mst', '.scr', '.hta', '.cpl', '.lnk', '.reg', '.jar', '.pif', '.url', '.scf', '.inf', '.dll', '.sys',
  '.appref-ms', '.application', '.msc', '.gadget', '.settingcontent-ms', '.chm', '.library-ms', '.search-ms', '.diagcab',
  '.appx', '.msix', '.appinstaller')
$ext = [IO.Path]::GetExtension($full).ToLowerInvariant()
if (-not $isDir -and $action -eq 'open' -and $blocked -contains $ext) { $action = 'show' }

$explorer = Join-Path $env:WINDIR 'explorer.exe'
try {
  if ($action -eq 'show') { Start-Process -FilePath $explorer -ArgumentList "/select,`"$full`""; exit 0 }
  if ($isDir) { Start-Process -FilePath $explorer -ArgumentList "`"$full`""; exit 0 }
  # Files written by the browser carry a "downloaded from the internet" mark, which makes Word and Excel
  # open them read-only (Protected View). These are the user's own project files: remove the mark, then open.
  try { Unblock-File -LiteralPath $full } catch { }
  Start-Process -FilePath $full
} catch {
  Say ("Could not open:`n$full`n`n" + $_.Exception.Message)
}
