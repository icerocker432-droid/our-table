# Собирает OurTable-Server.exe — автономный лаунчер сервера.
#
# Компилятор берётся из .NET Framework, который уже есть в Windows, поэтому
# дополнительно ничего устанавливать не нужно. Иконка — assets\our-table.ico.
#
#   powershell -ExecutionPolicy Bypass -File scripts\build-launcher.ps1

[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'launcher\DndTableServerLauncher.cs'
$icon = Join-Path $root 'assets\our-table.ico'
$output = Join-Path $root 'OurTable-Server.exe'

if (-not (Test-Path -LiteralPath $source)) {
    throw "Не найден исходник лаунчера: $source"
}

$csc = $null
foreach ($candidate in @(
        (Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
        (Join-Path $env:SystemRoot 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
    )) {
    if (Test-Path -LiteralPath $candidate) { $csc = $candidate; break }
}
if (-not $csc) {
    throw 'Не найден csc.exe (.NET Framework 4). Он входит в Windows — проверьте установку .NET Framework.'
}

$arguments = @('/nologo', '/target:exe', '/platform:anycpu', '/optimize+', '/codepage:65001')
if (Test-Path -LiteralPath $icon) {
    $arguments += "/win32icon:$icon"
}
$arguments += @("/out:$output", $source)

Write-Host "--> Компилирую лаунчер" -ForegroundColor Cyan
& $csc @arguments
if ($LASTEXITCODE -ne 0) {
    throw "csc завершился с кодом $LASTEXITCODE"
}
if (-not (Test-Path -LiteralPath $output)) {
    throw 'Компилятор не создал OurTable-Server.exe'
}

$size = [math]::Round((Get-Item -LiteralPath $output).Length / 1KB, 1)
Write-Host ''
Write-Host "Готово: $output ($size КБ)" -ForegroundColor Green
Write-Host 'Двойной клик запускает сервер и открывает игру в браузере.'
