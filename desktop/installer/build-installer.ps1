# 生成安装包：先重编译桌面版 exe，再把全部运行文件打包进 StarfallVortex-Setup-x.y.z.exe
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File build-installer.ps1

$ErrorActionPreference = 'Stop'

$desktop = Split-Path -Parent $PSScriptRoot
$project = Split-Path -Parent $desktop
$dist = Join-Path $project 'dist'
$stage = Join-Path $PSScriptRoot 'build'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$icon = Join-Path $desktop 'icon.ico'
$manifest = Join-Path $PSScriptRoot 'installer.manifest'
$version = '1.0.0'
$setup = Join-Path $dist "StarfallVortex-Setup-$version.exe"

if (-not (Test-Path $csc)) { throw '找不到 csc.exe，请确认已启用 .NET Framework 4.x' }

# 重新编译主程序（会先结束正在运行的实例，否则 exe 被占用）
Get-Process StarfallVortex -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 500
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $desktop 'build.ps1')

New-Item -ItemType Directory -Force -Path $dist, $stage | Out-Null

$refs = @('/r:System.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll')

# 1) 卸载程序
$uninstallArgs = @(
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+',
  "/win32icon:$icon",
  "/win32manifest:$manifest",
  "/out:$stage\Uninstall.exe"
) + $refs + (Join-Path $PSScriptRoot 'Uninstall.cs')

& $csc @uninstallArgs
if ($LASTEXITCODE -ne 0) { throw '卸载程序编译失败' }

# 2) 安装程序（把运行文件与卸载程序全部内嵌）
#    具体打包逻辑见下方：所有文件先复制成 ASCII 资源名，再用清单记录安装路径。

# 曲库：musics/ 下所有文件一并内嵌
# csc 的 /resource 只吃纯 ASCII 资源名，中文目录名（狐火ノ宮）会直接失败，
# 所以先把它们复制成序号文件 res_0001.bin…，并生成一份对照表让安装器还原目录结构。
$resDir = Join-Path $stage 'res'
if (Test-Path $resDir) { Remove-Item $resDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $resDir | Out-Null

$packed = @()
$index = 0

# 1) 普通运行文件（直接挂在安装根目录）
$flat = @(
  @{ From = Join-Path $desktop 'index.html'; To = 'index.html' },
  @{ From = Join-Path $desktop 'style.css'; To = 'style.css' },
  @{ From = Join-Path $desktop 'mcz.js'; To = 'mcz.js' },
  @{ From = Join-Path $desktop 'osu.js'; To = 'osu.js' },
  @{ From = Join-Path $desktop 'library.js'; To = 'library.js' },
  @{ From = Join-Path $desktop 'player.js'; To = 'player.js' },
  @{ From = Join-Path $desktop 'game.js'; To = 'game.js' },
  @{ From = Join-Path $desktop 'icon.ico'; To = 'icon.ico' },
  @{ From = Join-Path $desktop 'StarfallVortex.exe'; To = 'StarfallVortex.exe' },
  @{ From = Join-Path $desktop 'Microsoft.Web.WebView2.Core.dll'; To = 'Microsoft.Web.WebView2.Core.dll' },
  @{ From = Join-Path $desktop 'Microsoft.Web.WebView2.WinForms.dll'; To = 'Microsoft.Web.WebView2.WinForms.dll' },
  @{ From = Join-Path $desktop 'WebView2Loader.dll'; To = 'WebView2Loader.dll' },
  @{ From = Join-Path $stage 'Uninstall.exe'; To = 'Uninstall.exe' },
  @{ From = Join-Path $project 'README.md'; To = 'README.md' }
)

foreach ($f in $flat) {
  if (-not (Test-Path -LiteralPath $f.From)) { throw "缺少文件：$($f.From)" }
  $index++
  $res = 'res_{0:D4}.bin' -f $index
  Copy-Item -LiteralPath $f.From -Destination (Join-Path $resDir $res) -Force
  $packed += [pscustomobject]@{ Res = $res; Rel = $f.To }
}

# 2) 曲库：保留 musics/ 下的相对路径
#    _auto.json 是运行时由主程序扫描生成的清单，不打包（否则会带着打包机上的旧内容）
$musicsDir = Join-Path $desktop 'musics'
if (Test-Path $musicsDir) {
  Get-ChildItem $musicsDir -Recurse -File | Where-Object { $_.Name -ne '_auto.json' } | ForEach-Object {
    $rel = $_.FullName.Substring($desktop.Length + 1) -replace '\\', '/'
    $index++
    $res = 'res_{0:D4}.bin' -f $index
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $resDir $res) -Force
    $packed += [pscustomobject]@{ Res = $res; Rel = $rel }
  }
} else {
  Write-Warning "未找到曲库目录：$musicsDir"
}

# 3) 清单：一行一个「资源文件<TAB>安装相对路径」，UTF-8 编码
$manifestLines = $packed | ForEach-Object { "$($_.Res)`t$($_.Rel)" }
$manifestText = ($manifestLines -join "`r`n") + "`r`n"
[System.IO.File]::WriteAllText((Join-Path $resDir 'payload.txt'), $manifestText, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ("待打包文件：{0} 个" -f $packed.Count)

$setupArgs = @(
  '/nologo', '/target:winexe', '/platform:x64', '/optimize+',
  "/win32icon:$icon",
  "/win32manifest:$manifest",
  "/out:$setup"
) + $refs

foreach ($p in $packed) {
  $setupArgs += "/resource:`"$(Join-Path $resDir $p.Res)`",app.$($p.Res)"
}
$setupArgs += "/resource:`"$(Join-Path $resDir 'payload.txt')`",app.payload.txt"
$setupArgs += (Join-Path $PSScriptRoot 'Setup.cs')

& $csc @setupArgs
if ($LASTEXITCODE -ne 0) { throw '安装程序编译失败' }

$info = Get-Item $setup
$hash = (Get-FileHash $setup -Algorithm SHA256).Hash
Write-Host "已生成：$($info.FullName)"
Write-Host ("大小：{0:N0} 字节" -f $info.Length)
Write-Host "SHA256：$hash"
