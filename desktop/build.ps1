# 重新编译 StarfallVortex.exe（使用 Windows 自带的 .NET Framework 编译器，无需安装任何 SDK）
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1
# 注意：本项目只提供桌面版，网页资源已直接放在 desktop 目录，无需从外部同步。

$ErrorActionPreference = 'Stop'

$dst = $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path $csc)) {
  throw "找不到 csc.exe，请确认已启用 .NET Framework 4.x"
}

& $csc /nologo /target:winexe /platform:x64 /optimize+ `
  /win32icon:"$dst\icon.ico" `
  /out:"$dst\StarfallVortex.exe" `
  /win32manifest:"$dst\app.manifest" `
  /lib:"$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319" `
  /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
  /r:System.Web.Extensions.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
  /r:"$dst\Microsoft.Web.WebView2.Core.dll" `
  /r:"$dst\Microsoft.Web.WebView2.WinForms.dll" `
  "$dst\Host.cs"

if ($LASTEXITCODE -ne 0) {
  throw "编译失败，退出码 $LASTEXITCODE"
}

Write-Host "已生成：$dst\StarfallVortex.exe"
