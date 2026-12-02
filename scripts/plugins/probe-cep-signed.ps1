# Does a signed Font Fu extension load in Illustrator with PlayerDebugMode off?
# (E30.3, ADR 0018 "Distribution"; a check on #358's list.)
#
# Run it on Windows with Illustrator installed and closed:
#
#   pwsh scripts/plugins/probe-cep-signed.ps1 -Zxp <font-fu-illustrator_<version>.zxp>
#
# It unpacks the signed .zxp into %APPDATA%\Adobe\CEP\extensions\org.fontmanager.illustrator,
# turns PlayerDebugMode off for CSXS 11 and 12, starts Illustrator and waits up to
# three minutes for a CEPHtmlEngine process that runs the extension. Then it closes
# Illustrator and puts back the old folder and the old PlayerDebugMode values.
#
# "loaded=True": Illustrator needs no Creative Cloud app; write it into ADR 0018.
# "loaded=False": the extension needs the installer agent (or debug mode); write that.
param(
  [Parameter(Mandatory = $true)][string]$Zxp,
  [string]$Illustrator = ''
)
$ErrorActionPreference = 'Stop'

if (Get-Process Illustrator -ErrorAction SilentlyContinue) { throw 'Close Illustrator first.' }
if (-not $Illustrator) {
  $Illustrator = Get-ChildItem "$env:ProgramFiles\Adobe" -Directory -Filter 'Adobe Illustrator *' |
    Sort-Object Name -Descending |
    ForEach-Object { Join-Path $_.FullName 'Support Files\Contents\Windows\Illustrator.exe' } |
    Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $Illustrator) { throw 'Illustrator is not installed.' }

$ext = "$env:APPDATA\Adobe\CEP\extensions\org.fontmanager.illustrator"
$backup = Join-Path ([IO.Path]::GetTempPath()) "fm-probe-backup-$PID"
$keys = 11, 12 | ForEach-Object { "HKCU:\Software\Adobe\CSXS.$_" }
$old = @{}
foreach ($k in $keys) {
  if (-not (Test-Path $k)) { New-Item $k -Force | Out-Null }
  $old[$k] = (Get-ItemProperty $k -Name PlayerDebugMode -ErrorAction SilentlyContinue).PlayerDebugMode
}
try {
  if (Test-Path $ext) { Move-Item $ext $backup }
  New-Item -ItemType Directory -Force $ext | Out-Null
  $zip = Join-Path ([IO.Path]::GetTempPath()) "fm-probe-$PID.zip"
  Copy-Item $Zxp $zip
  Expand-Archive -Force $zip $ext
  Remove-Item $zip
  foreach ($k in $keys) { Set-ItemProperty $k -Name PlayerDebugMode -Value '0' }

  Start-Process $Illustrator | Out-Null
  $loaded = $false
  for ($i = 0; $i -lt 60 -and -not $loaded; $i++) {
    Start-Sleep 3
    $loaded = [bool](Get-CimInstance Win32_Process -Filter "Name='CEPHtmlEngine.exe'" |
        Where-Object { $_.CommandLine -match 'org\.fontmanager\.illustrator\.watcher' })
  }
  "loaded=$loaded (PlayerDebugMode 0, $Zxp)"
} finally {
  Get-Process Illustrator -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null }
  Start-Sleep 10
  Get-Process Illustrator -ErrorAction SilentlyContinue | Stop-Process -Force
  if (Test-Path $ext) { Remove-Item -Recurse -Force $ext }
  if (Test-Path $backup) { Move-Item $backup $ext }
  foreach ($k in $keys) {
    if ($null -eq $old[$k]) { Remove-ItemProperty $k -Name PlayerDebugMode -ErrorAction SilentlyContinue }
    else { Set-ItemProperty $k -Name PlayerDebugMode -Value $old[$k] }
  }
}
