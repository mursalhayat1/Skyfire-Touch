# Installs Skyfire for the current Windows user (no administrator rights): copies the game to
# %LOCALAPPDATA%\Programs\Skyfire, adds Start menu and desktop shortcuts with the game's icon (plus a
# "Skyfire (Touch screen)" shortcut in the Start menu) and an entry in Settings > Apps, then starts the game.
# Run from the unzipped Skyfire folder: "Install Skyfire (Windows).bat".
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest's progress bar is slow in Windows PowerShell
Add-Type -AssemblyName PresentationFramework

$Game = Split-Path -Parent $MyInvocation.MyCommand.Path          # ...\Skyfire\game
$Src = Split-Path -Parent $Game                                  # ...\Skyfire
$Dst = Join-Path $env:LOCALAPPDATA 'Programs\Skyfire'
$Title = 'Skyfire - Riders of the Cloud Sea'

function Say([string]$text, [string]$icon = 'Information') {
  [System.Windows.MessageBox]::Show($text, $Title, 'OK', $icon) | Out-Null
}

try {
  if (-not (Test-Path -LiteralPath (Join-Path $Game 'index.html'))) { throw 'Run this from the unzipped Skyfire folder (the "game" folder is missing).' }
  if ($Src.TrimEnd('\') -ieq $Dst.TrimEnd('\')) { throw 'Skyfire is already installed here.' }

  # a running copy of the installed game keeps its files open: close its window and server first
  $old = $Dst.ToLowerInvariant()
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($old) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

  # a previous version of Skyfire in the install folder is replaced (the saves live in %LOCALAPPDATA%\Skyfire and stay)
  if (Test-Path -LiteralPath $Dst) { Remove-Item -LiteralPath $Dst -Recurse -Force }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dst) | Out-Null
  Copy-Item -LiteralPath $Src -Destination $Dst -Recurse
  # files from a downloaded zip carry the "from the internet" mark; the installed copy is trusted by the user
  Get-ChildItem -LiteralPath $Dst -Recurse -File | Unblock-File -ErrorAction SilentlyContinue

  $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $launch = Join-Path $Dst 'game\launch.ps1'
  $ico = Join-Path $Dst 'game\skyfire.ico'
  $shell = New-Object -ComObject WScript.Shell
  function New-GameShortcut([string]$path, [string]$extra, [string]$desc) {
    $s = $shell.CreateShortcut($path)
    $s.TargetPath = $ps
    $s.Arguments = ('-NoProfile -ExecutionPolicy Bypass -File "' + $launch + '"' + $extra)
    $s.WorkingDirectory = (Join-Path $Dst 'game')
    $s.IconLocation = "$ico,0"
    $s.Description = $desc
    $s.WindowStyle = 7                                            # minimized: the launcher hides its window itself
    $s.Save()
  }
  $programs = [Environment]::GetFolderPath('Programs')
  $desktop = [Environment]::GetFolderPath('Desktop')
  New-GameShortcut (Join-Path $programs 'Skyfire.lnk') '' $Title
  New-GameShortcut (Join-Path $programs 'Skyfire (Touch screen).lnk') ' -Touch' "$Title (touch screen)"
  New-GameShortcut (Join-Path $desktop 'Skyfire.lnk') '' $Title

  # Settings > Apps entry (per user)
  $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Skyfire'
  New-Item -Path $key -Force | Out-Null
  $kb = [int]((Get-ChildItem -LiteralPath $Dst -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1KB)
  $uninstall = '"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Dst 'game\uninstall.ps1') + '"'
  foreach ($kv in @(@('DisplayName', $Title), @('DisplayVersion', '1.0'), @('Publisher', 'Skyfire'), @('DisplayIcon', $ico),
      @('InstallLocation', $Dst), @('UninstallString', $uninstall))) {
    New-ItemProperty -Path $key -Name $kv[0] -Value $kv[1] -PropertyType String -Force | Out-Null
  }
  foreach ($kv in @(@('NoModify', 1), @('NoRepair', 1), @('EstimatedSize', $kb))) {
    New-ItemProperty -Path $key -Name $kv[0] -Value $kv[1] -PropertyType DWord -Force | Out-Null
  }

  Say "Skyfire is installed.`n`nStart it from the desktop or the Start menu (""Skyfire"", or ""Skyfire (Touch screen)"" for a touch display).`nUninstall: Settings > Apps > Skyfire."
  Start-Process -FilePath $ps -WindowStyle Minimized -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $launch + '"'))
} catch {
  Say ("Skyfire could not be installed:`n`n" + $_.Exception.Message) 'Error'
  exit 1
}
