# Uninstalls Skyfire for the current Windows user (Settings > Apps > Skyfire, or "Uninstall Skyfire.bat" in the
# install folder): removes the shortcuts, the Settings > Apps entry and %LOCALAPPDATA%\Programs\Skyfire; asks whether
# the settings and records (%LOCALAPPDATA%\Skyfire, the game window's browser profile) go too.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest's progress bar is slow in Windows PowerShell
Add-Type -AssemblyName PresentationFramework

$Dst = Join-Path $env:LOCALAPPDATA 'Programs\Skyfire'
$Data = Join-Path $env:LOCALAPPDATA 'Skyfire'
$Title = 'Skyfire - Riders of the Cloud Sea'

$answer = [System.Windows.MessageBox]::Show("Uninstall Skyfire?", $Title, 'YesNo', 'Question')
if ($answer -ne 'Yes') { exit 0 }
$wipe = [System.Windows.MessageBox]::Show("Also delete your Skyfire settings and records?", $Title, 'YesNo', 'Question')

try {
  Set-Location -LiteralPath $env:TEMP                               # this script runs from the folder it removes
  # the game window (its own browser profile) and its server
  $needles = @($Dst.ToLowerInvariant(), (Join-Path $Data 'Browser').ToLowerInvariant())
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='msedge.exe' OR Name='chrome.exe'" | Where-Object {
    $cl = if ($_.CommandLine) { $_.CommandLine.ToLowerInvariant() } else { '' }
    $_.ProcessId -ne $PID -and ($cl.Contains($needles[0]) -or $cl.Contains($needles[1]))
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500

  $programs = [Environment]::GetFolderPath('Programs')
  $desktop = [Environment]::GetFolderPath('Desktop')
  foreach ($lnk in @((Join-Path $programs 'Skyfire.lnk'), (Join-Path $programs 'Skyfire (Touch screen).lnk'), (Join-Path $desktop 'Skyfire.lnk'))) {
    if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force }
  }
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Skyfire'
  if (Test-Path $key) { Remove-Item -Path $key -Recurse -Force }
  if (Test-Path -LiteralPath $Dst) { Remove-Item -LiteralPath $Dst -Recurse -Force }
  if ($wipe -eq 'Yes' -and (Test-Path -LiteralPath $Data)) { Remove-Item -LiteralPath $Data -Recurse -Force }
  [System.Windows.MessageBox]::Show('Skyfire has been uninstalled.', $Title, 'OK', 'Information') | Out-Null
} catch {
  [System.Windows.MessageBox]::Show(("Skyfire could not be fully uninstalled:`n`n" + $_.Exception.Message), $Title, 'OK', 'Error') | Out-Null
  exit 1
}
