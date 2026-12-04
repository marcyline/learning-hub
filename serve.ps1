# =============================================================
#  学习平台 · 局域网访问服务
#  用法：双击同目录下的「手机访问.bat」，或：
#        powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1
#  手机连接同一个 Wi-Fi，用浏览器打开窗口里显示的地址即可。
#  按 Ctrl+C 停止服务。
# =============================================================

param(
  [int]$Port = 8080,
  [string]$Root = ''
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false) } catch { }

if ([string]::IsNullOrWhiteSpace($Root)) {
  $Root = Split-Path -Parent $MyInvocation.MyCommand.Path
}
if (-not (Test-Path -LiteralPath $Root)) {
  Write-Host "找不到网站目录：$Root" -ForegroundColor Red
  exit 1
}
$Root = [System.IO.Path]::GetFullPath($Root).TrimEnd('\')

$Mime = @{
  '.html'        = 'text/html; charset=utf-8'
  '.htm'         = 'text/html; charset=utf-8'
  '.css'         = 'text/css; charset=utf-8'
  '.js'          = 'application/javascript; charset=utf-8'
  '.json'        = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.svg'         = 'image/svg+xml'
  '.png'         = 'image/png'
  '.jpg'         = 'image/jpeg'
  '.jpeg'        = 'image/jpeg'
  '.ico'         = 'image/x-icon'
  '.txt'         = 'text/plain; charset=utf-8'
  '.md'          = 'text/plain; charset=utf-8'
}

function Get-LanIp {
  try {
    $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop | Where-Object {
      $_.IPAddress -notlike '127.*' -and
      $_.IPAddress -notlike '169.254.*' -and
      $_.IPAddress -notlike '10.0.2.*'
    }
    $wifi = $ips | Where-Object { $_.InterfaceAlias -match 'WLAN|Wi-?Fi|无线' } | Select-Object -First 1
    if ($wifi) { return $wifi.IPAddress }
    return ($ips | Select-Object -First 1).IPAddress
  } catch {
    return $null
  }
}

function Write-Response {
  param($Stream, [string]$Status, [string]$ContentType, [byte[]]$Body, [bool]$HeadOnly)
  $len = 0
  if ($Body) { $len = $Body.Length }
  $head = "HTTP/1.1 $Status`r`n" +
          "Content-Type: $ContentType`r`n" +
          "Content-Length: $len`r`n" +
          "Cache-Control: no-cache, no-store`r`n" +
          "Connection: close`r`n`r`n"
  $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
  $Stream.Write($hb, 0, $hb.Length)
  if (-not $HeadOnly -and $len -gt 0) { $Stream.Write($Body, 0, $Body.Length) }
  $Stream.Flush()
}

# ---------- 启动监听（端口占用就往后顺延） ----------
$listener = $null
$usedPort = $Port
for ($i = 0; $i -lt 12; $i++) {
  $tryPort = $Port + $i
  try {
    $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $tryPort)
    $l.Start()
    $listener = $l
    $usedPort = $tryPort
    break
  } catch { }
}
if (-not $listener) {
  Write-Host "端口 $Port ~ $($Port + 11) 都被占用了，请关掉占用程序后重试。" -ForegroundColor Red
  exit 1
}

$ip = Get-LanIp
$url = if ($ip) { "http://$($ip):$usedPort" } else { "http://localhost:$usedPort" }

try { Set-Clipboard -Value $url } catch { }

Write-Host ''
Write-Host '==============================================' -ForegroundColor DarkCyan
Write-Host '   我的学习平台  ·  手机访问' -ForegroundColor White
Write-Host '----------------------------------------------' -ForegroundColor DarkCyan
Write-Host '   手机请连同一个 Wi-Fi，然后打开：' -ForegroundColor Gray
Write-Host ''
Write-Host "      $url" -ForegroundColor Green
Write-Host ''
Write-Host '   （地址已复制到剪贴板，可以发给自己）' -ForegroundColor DarkGray
Write-Host '----------------------------------------------' -ForegroundColor DarkCyan
Write-Host '   保持这个窗口开着；按 Ctrl+C 停止' -ForegroundColor Gray
Write-Host '==============================================' -ForegroundColor DarkCyan
Write-Host ''

if (-not $ip) {
  Write-Host '没检测到局域网 IP，请确认电脑已联网。' -ForegroundColor Yellow
}

# ---------- 主循环 ----------
try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    $status = '500'
    $target = ''
    $method = ''
    $ipText = ''
    try {
      $client.NoDelay = $true
      $client.ReceiveTimeout = 800
      $client.SendTimeout = 5000
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 2048, $true)

      $line = $reader.ReadLine()
      if ([string]::IsNullOrEmpty($line)) { continue }

      while ($true) {
        $h = $reader.ReadLine()
        if ([string]::IsNullOrEmpty($h)) { break }
      }

      $parts = $line.Split(' ')
      if ($parts.Length -lt 2) { continue }
      $method = $parts[0].ToUpper()
      $target = $parts[1]

      try { $ipText = $client.Client.RemoteEndPoint.Address.ToString() } catch { $ipText = '?' }

      $path = $target
      $q = $path.IndexOf('?')
      if ($q -ge 0) { $path = $path.Substring(0, $q) }
      if ($path -eq '' -or $path -eq '/') { $path = '/index.html' }
      try { $path = [System.Uri]::UnescapeDataString($path) } catch { }

      $rel = $path.TrimStart('/').Replace('/', '\')
      $full = [System.IO.Path]::GetFullPath((Join-Path $Root $rel))

      if (-not $full.StartsWith($Root + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
        $status = '403'
        $body = [System.Text.Encoding]::UTF8.GetBytes('403 Forbidden')
        Write-Response -Stream $stream -Status '403 Forbidden' -ContentType 'text/plain; charset=utf-8' -Body $body -HeadOnly ($method -eq 'HEAD')
      }
      else {
        if (Test-Path -LiteralPath $full -PathType Container) {
          $idx = Join-Path $full 'index.html'
          if (Test-Path -LiteralPath $idx -PathType Leaf) { $full = $idx }
        }

        if (Test-Path -LiteralPath $full -PathType Leaf) {
          $ext = [System.IO.Path]::GetExtension($full).ToLower()
          $type = $Mime[$ext]
          if (-not $type) { $type = 'application/octet-stream' }
          $bytes = [System.IO.File]::ReadAllBytes($full)
          $status = '200'
          Write-Response -Stream $stream -Status '200 OK' -ContentType $type -Body $bytes -HeadOnly ($method -eq 'HEAD')
        }
        else {
          $status = '404'
          $body = [System.Text.Encoding]::UTF8.GetBytes('404 Not Found')
          Write-Response -Stream $stream -Status '404 Not Found' -ContentType 'text/plain; charset=utf-8' -Body $body -HeadOnly ($method -eq 'HEAD')
        }
      }
    } catch {
      # 连接被浏览器提前关闭、超时等，忽略
    } finally {
      try { $client.Close() } catch { }
      if ($target) {
        $color = if ($status -eq '200') { 'DarkGray' } else { 'Yellow' }
        Write-Host ("  {0}  {1}  {2}" -f (Get-Date -Format 'HH:mm:ss'), $ipText, $target) -ForegroundColor $color
      }
    }
  }
} finally {
  try { $listener.Stop() } catch { }
}
