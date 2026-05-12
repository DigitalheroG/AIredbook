# Redbook 一键打包并推送自动更新
# 用法：powershell -ExecutionPolicy Bypass -File F:\BaiduNetdiskDownload\redbook\release.ps1
#
# 会做：
#   1. 杀掉本地 Redbook/MC 进程（释放占用文件）
#   2. 构建 server + web
#   3. electron-builder 打 Windows 安装包
#   4. 可选：调 deploy-updates.py 上传到服务器供自动更新
#
# 想跳过上传：加 -NoUpload 参数

param(
  [switch]$NoUpload
)

$ErrorActionPreference = 'Stop'
$ROOT = 'F:\BaiduNetdiskDownload\redbook'

Write-Host "`n==== STEP 1: 杀掉运行中的进程 ====" -ForegroundColor Cyan
Get-Process -Name Redbook,electron -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -like '*Redbook*' } | Stop-Process -Force -ErrorAction SilentlyContinue
Get-Process -Name python -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -like '*MediaCrawler*' } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

Write-Host "`n==== STEP 2: 构建 server ====" -ForegroundColor Cyan
Set-Location "$ROOT\server"
npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "server build failed" -ForegroundColor Red; exit 1 }

Write-Host "`n==== STEP 3: 构建 web ====" -ForegroundColor Cyan
Set-Location "$ROOT\web"
npm run build
if ($LASTEXITCODE -ne 0) { Write-Host "web build failed" -ForegroundColor Red; exit 1 }

Write-Host "`n==== STEP 4: electron-builder 打包 ====" -ForegroundColor Cyan
Set-Location "$ROOT\desktop"
if (Test-Path "$ROOT\desktop\dist") {
  Remove-Item "$ROOT\desktop\dist" -Recurse -Force -ErrorAction SilentlyContinue
}
npx electron-builder --win
if ($LASTEXITCODE -ne 0) { Write-Host "electron-builder failed" -ForegroundColor Red; exit 1 }

$pkg = Get-Content "$ROOT\desktop\package.json" -Raw | ConvertFrom-Json
Write-Host "`n打包完成：版本 $($pkg.version)" -ForegroundColor Green
Get-ChildItem "$ROOT\desktop\dist" -File |
  Format-Table Name, @{N='SizeMB';E={'{0:N1}' -f ($_.Length/1MB)}}, LastWriteTime -AutoSize |
  Out-String | Write-Host

if ($NoUpload) {
  Write-Host "已跳过上传（指定了 -NoUpload）。手动安装：" -ForegroundColor Yellow
  Write-Host "  $ROOT\desktop\dist\Redbook Setup $($pkg.version).exe"
  exit 0
}

Write-Host "`n==== STEP 5: 上传到自动更新服务器 ====" -ForegroundColor Cyan
Set-Location $ROOT
python deploy-updates.py
