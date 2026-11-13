# Skyfire for Windows: starts the local game server (server.ps1, hidden) and opens the game in its own window -
# Microsoft Edge (built into Windows 10/11) or Google Chrome in app mode, with a separate profile in
# %LOCALAPPDATA%\Skyfire\Browser, so the game has no browser toolbar and its settings and records stay with it.
# Closing the game window stops the server. Without Edge or Chrome the game opens in the default browser and this
# window stays open as the server (close it to stop).
#   launch.ps1 [-Touch]     -Touch starts in the touch-screen layout (?touch=1)
# Windows PowerShell 5.1 (every Windows 10/11); nothing is installed by this script.
param([switch]$Touch)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest's progress bar is slow in Windows PowerShell

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Data = Join-Path $env:LOCALAPPDATA 'Skyfire'
$BrowserProfile = Join-Path $Data 'Browser'
New-Item -ItemType Directory -Force -Path $BrowserProfile | Out-Null

function Test-Skyfire([int]$p) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri "http://localhost:$p/index.html"
    return ($r.Content -like '*Riders of the Cloud Sea*')
  } catch { return $false }
}

function Find-Browser {
  $list = @()
  $keys = @(
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe',
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe'
  )
  foreach ($k in $keys) {
    try { $v = (Get-ItemProperty -Path $k -ErrorAction Stop).'(default)'; if ($v) { $list += $v.Trim('"') } } catch {}
  }
  $list += @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
  foreach ($c in $list) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  return $null
}

function Hide-Console {
  try {
    Add-Type -Namespace SkyfireNative -Name Win -MemberDefinition @'
[DllImport("kernel32.dll")] public static extern System.IntPtr GetConsoleWindow();
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr hWnd, int nCmdShow);
'@
    [SkyfireNative.Win]::ShowWindow([SkyfireNative.Win]::GetConsoleWindow(), 0) | Out-Null
  } catch {}
}

function Get-GameWindows {
  # browser processes that use the game's own profile (a second launch hands its window over to the first one)
  $needle = $BrowserProfile.ToLowerInvariant()
  try {
    return @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" |
      Where-Object { $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($needle) })
  } catch { return @() }
}

# 1) the server: reuse a running Skyfire, else start server.ps1 on the first free port from 8187
#    (the same port every time when it is free: the browser keeps the saves per address)
$port = $null
for ($p = 8187; $p -lt 8207; $p++) {
  if (Test-Skyfire $p) { $port = $p; break }
  $l = New-Object System.Net.HttpListener
  $l.Prefixes.Add("http://localhost:$p/")
  try { $l.Start(); $l.Stop(); $l.Close(); $port = $p; break } catch { $l.Close() }
}
if ($null -eq $port) { throw 'Could not find a free port for the Skyfire server.' }

$server = $null
if (-not (Test-Skyfire $port)) {
  $server = Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -PassThru -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + (Join-Path $Here 'server.ps1') + '"'), '-Port', "$port", '-NoOpen')
  $deadline = (Get-Date).AddSeconds(20)
  while (-not (Test-Skyfire $port)) {
    if ((Get-Date) -gt $deadline -or $server.HasExited) { throw 'The Skyfire server did not start.' }
    Start-Sleep -Milliseconds 250
  }
}

$url = "http://localhost:$port/"
if ($Touch) { $url += '?touch=1' }

# 2) the game window
$browser = Find-Browser
if ($null -eq $browser) {
  if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
  Write-Host 'Microsoft Edge / Google Chrome not found: opening Skyfire in the default browser.'
  & (Join-Path $Here 'server.ps1') -Port $port       # serves here (this window) and opens the default browser
  exit 0
}

Hide-Console
$argv = @("--app=$url", ('--user-data-dir="' + $BrowserProfile + '"'), '--no-first-run', '--no-default-browser-check',
  '--start-maximized', '--disable-features=Translate')
$win = Start-Process -FilePath $browser -ArgumentList $argv -PassThru
try { $win.WaitForExit() } catch {}
# the first window may have been handed over to an already running game window: wait until none is left
while ((Get-GameWindows).Count -gt 0) { Start-Sleep -Seconds 2 }
if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
