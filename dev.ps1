# Redbook 本地开发一键启动
# 用法（PowerShell）：powershell -ExecutionPolicy Bypass -File F:\BaiduNetdiskDownload\redbook\dev.ps1
#
# 会同时拉起：
#   1. server  (Express + Prisma)        http://localhost:3001
#   2. web     (Vite + React, 带 HMR)    http://localhost:5175
#   3. MediaCrawler (Python FastAPI)     http://localhost:8080  (可选)
#
# 改 server/web 代码立即生效，不用重打 exe。
# 改 desktop/main.js 或 preload.js 才需要重打 exe。

$ErrorActionPreference = 'Continue'
$ROOT = 'F:\BaiduNetdiskDownload\redbook'
$MC   = 'F:\new\MediaCrawler-main'

# 让 dev 模式直接复用 exe 已装版的 local.db（有账号 / 模型 / 笔记），不用重新加
# 如果想要全新干净 dev 库，把这几行注释掉
$appdata = $env:APPDATA
if (-not $appdata) { $appdata = "$env:USERPROFILE\AppData\Roaming" }
$INSTALLED_DB = Join-Path $appdata 'redbook-desktop\local.db'
$UPLOAD_DIR   = Join-Path $appdata 'redbook-desktop\uploads'

# ── 杀掉占用端口的旧进程 ─────────────────────────────────────
function Kill-Port($port) {
  $pids = (netstat -ano 2>&1) | Select-String ":$port\s.*LISTEN" |
          ForEach-Object { ($_ -split '\s+')[-1] } | Sort-Object -Unique
  foreach ($targetPid in $pids) {
    if ($targetPid -match '^\d+$') {
      try { Stop-Process -Id $targetPid -Force -ErrorAction Stop; "killed PID $targetPid (port $port)" }
      catch { }
    }
  }
}
foreach ($p in 3001, 5175, 8080) { Kill-Port $p }
Start-Sleep -Milliseconds 500

# ── 1. server (ts-node-dev 热重载) ──────────────────────────
# DATABASE_URL：优先 exe 已装的库，没装过就回落到 server\prisma\dev.db
$dbUrl = if (Test-Path $INSTALLED_DB) {
  $p = $INSTALLED_DB.Replace('\','/')
  "file:$p"
} else {
  'file:./prisma/dev.db'
}
$upDir = if (Test-Path $UPLOAD_DIR) { $UPLOAD_DIR } else { "$ROOT\server\uploads" }
Write-Host "`n[1/3] starting server on :3001 ..." -ForegroundColor Cyan
Write-Host "      DB=$dbUrl" -ForegroundColor DarkGray
Write-Host "      UPLOAD_DIR=$upDir" -ForegroundColor DarkGray
Start-Process powershell -ArgumentList @(
  '-NoExit', '-Command',
  "Set-Location '$ROOT\server'; `$env:DATABASE_URL='$dbUrl'; `$env:UPLOAD_DIR='$upDir'; `$env:MEDIACRAWLER_PORT='8080'; `$env:MEDIACRAWLER_HOST='127.0.0.1'; npm run dev"
) -WindowStyle Normal

# ── 2. web (Vite HMR) ────────────────────────────────────────
Write-Host "[2/3] starting web on :5175 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList @(
  '-NoExit', '-Command',
  "Set-Location '$ROOT\web'; npm run dev"
) -WindowStyle Normal

# ── 3. MediaCrawler (可选) ───────────────────────────────────
$mcPy = "$MC\.venv\Scripts\python.exe"
if (Test-Path $mcPy) {
  Write-Host "[3/3] starting MediaCrawler on :8080 ..." -ForegroundColor Cyan
  Start-Process powershell -ArgumentList @(
    '-NoExit', '-Command',
    "Set-Location '$MC'; `$env:MEDIACRAWLER_PORT='8080'; `$env:MEDIACRAWLER_HOST='127.0.0.1'; & '$mcPy' -m api.main"
  ) -WindowStyle Normal
} else {
  Write-Host "[3/3] SKIP MediaCrawler (venv not found at $mcPy)" -ForegroundColor Yellow
}

Start-Sleep -Seconds 4

# ── 打开浏览器 ────────────────────────────────────────────────
Write-Host "`n等服务起来后访问：" -ForegroundColor Green
Write-Host "  http://localhost:5175" -ForegroundColor White
Write-Host "`n（默认账号 admin / 123456）"
Start-Process "http://localhost:5175"
