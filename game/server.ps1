# Skyfire local server for Windows (built-in PowerShell, nothing to install):
# serves this folder on http://localhost:8187/ and opens the game in the browser.
# Browsers do not run the game from file:// (ES modules, fetch), so the game needs this tiny server.
# The port stays 8187 when it is free, so settings and records saved by the browser are kept between runs.
param([int]$Port = 8187, [switch]$NoOpen)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest's progress bar is slow in Windows PowerShell

$Root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path)).TrimEnd('\') + '\'
$Types = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json'; '.txt' = 'text/plain; charset=utf-8'
  '.glb' = 'model/gltf-binary'; '.bin' = 'application/octet-stream'; '.wasm' = 'application/wasm'
  '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.webp' = 'image/webp'; '.svg' = 'image/svg+xml'
}

function Test-Skyfire([int]$p) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri "http://localhost:$p/index.html"
    return ($r.Content -like '*Riders of the Cloud Sea*')
  } catch { return $false }
}

function Open-Game([string]$url) {
  if (-not $NoOpen) { Start-Process $url }
}

$listener = $null
for ($p = $Port; $p -lt $Port + 20; $p++) {
  if (Test-Skyfire $p) {
    Write-Host "Skyfire is already running at http://localhost:$p/"
    Open-Game "http://localhost:$p/"
    exit 0
  }
  $l = New-Object System.Net.HttpListener
  $l.Prefixes.Add("http://localhost:$p/")      # 'localhost' prefixes need no administrator rights
  try { $l.Start(); $listener = $l; $Port = $p; break } catch { $l.Close() }
}
if ($null -eq $listener) { throw 'Could not find a free port for the Skyfire server.' }

$url = "http://localhost:$Port/"
Write-Host "Skyfire is running at $url"
Write-Host 'Keep this window open while you play. Close it to stop.'
Open-Game $url

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $res = $ctx.Response
  try {
    $rel = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($rel -eq '') { $rel = 'index.html' }
    $file = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Root, $rel.Replace('/', '\')))
    if ($file.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -and [System.IO.File]::Exists($file)) {
      $type = $Types[[System.IO.Path]::GetExtension($file).ToLowerInvariant()]
      if (-not $type) { $type = 'application/octet-stream' }
      $bytes = [System.IO.File]::ReadAllBytes($file)
      $res.StatusCode = 200
      $res.ContentType = $type
      $res.AddHeader('Cache-Control', 'no-cache')
      $res.ContentLength64 = $bytes.Length
      if ($ctx.Request.HttpMethod -ne 'HEAD') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
    } else {
      $res.StatusCode = 404
    }
  } catch {
    try { $res.StatusCode = 500 } catch {}
  } finally {
    try { $res.Close() } catch {}
  }
}
