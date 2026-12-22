# Собирает OurTable-Setup.exe — установщик одним файлом.
#
# Внутрь упаковывается всё приложение целиком: node.exe, сервер, собранный
# клиент, зависимости и лаунчер. На машине пользователя ничего доустанавливать
# не нужно — Node.js уже внутри.
#
#   powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1
#   ... -SkipWeb     не пересобирать клиент (быстрее)
#
# Результат: install\OurTable-Setup.exe (или ...-noart.exe с -NoArt)

[CmdletBinding()]
param([switch]$SkipWeb, [switch]$NoArt)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Split-Path -Parent $PSScriptRoot
$install = Join-Path $root 'install'
$variant = if ($NoArt) { '-noart' } else { '' }
$stage = Join-Path $env:TEMP "ourtb-installer$variant"
$payload = Join-Path $stage 'payload'
$zip = Join-Path $stage 'payload.zip'
$setupSource = Join-Path $root 'installer\OurTableSetup.cs'
$setupExe = Join-Path $stage 'setup-stub.exe'
$final = Join-Path $install "OurTable-Setup$variant.exe"
$icon = Join-Path $root 'assets\our-table.ico'

if (-not $SkipWeb) {
    if ($NoArt) {
        $env:OURTABLE_INCLUDE_ART = '0'
        Write-Host '--> Собираю офлайн-компендиум без иллюстраций' -ForegroundColor Cyan
        & node (Join-Path $root 'scripts\build-offline-data.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'Сборка офлайн-компендиума завершилась ошибкой' }
    }
    Write-Host '--> Собираю клиент' -ForegroundColor Cyan
    & npm --prefix (Join-Path $root 'web') run build
    if ($LASTEXITCODE -ne 0) { throw 'Сборка клиента завершилась ошибкой' }
}

if ($NoArt -and ((Test-Path -LiteralPath (Join-Path $root 'web\dist\img')) -or (Test-Path -LiteralPath (Join-Path $root 'web\dist\bestiary')))) {
    throw 'В no-art сборку попали PNG. Собирайте её из чистого публичного дерева без web/public/img и web/public/bestiary.'
}

Write-Host '--> Собираю лаунчер' -ForegroundColor Cyan
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'build-launcher.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Сборка лаунчера завершилась ошибкой' }

if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $payload | Out-Null

Write-Host '--> Собираю содержимое установки' -ForegroundColor Cyan
$nodeExe = (Get-Command node).Source
Copy-Item -LiteralPath $nodeExe -Destination (Join-Path $payload 'node.exe')
Copy-Item -LiteralPath (Join-Path $root 'server') -Destination $payload -Recurse
New-Item -ItemType Directory -Force -Path (Join-Path $payload 'web') | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'web\dist') -Destination (Join-Path $payload 'web') -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root 'node_modules') -Destination $payload -Recurse
Copy-Item -LiteralPath (Join-Path $root 'package.json') -Destination (Join-Path $payload 'package.json')
Copy-Item -LiteralPath (Join-Path $root 'package-lock.json') -Destination (Join-Path $payload 'package-lock.json') -ErrorAction SilentlyContinue
Copy-Item -LiteralPath (Join-Path $root 'OurTable-Server.exe') -Destination (Join-Path $payload 'OurTable-Server.exe')
if (Test-Path -LiteralPath $icon) { Copy-Item -LiteralPath $icon -Destination (Join-Path $payload 'our-table.ico') }
Copy-Item -LiteralPath (Join-Path $root 'README.md') -Destination (Join-Path $payload 'README.md') -ErrorAction SilentlyContinue
Copy-Item -LiteralPath (Join-Path $root 'NOTICE.md') -Destination (Join-Path $payload 'NOTICE.md') -ErrorAction SilentlyContinue
foreach ($licenseFile in @('LICENSE', 'LICENSE-CONTENT.md', 'LICENSE-ART.md')) {
    $licensePath = Join-Path $root $licenseFile
    if (Test-Path -LiteralPath $licensePath) { Copy-Item -LiteralPath $licensePath -Destination (Join-Path $payload $licenseFile) }
}
New-Item -ItemType Directory -Force -Path (Join-Path $payload 'data') | Out-Null

# dist должен лежать внутри web, как в исходниках.
$nested = Join-Path $payload 'web\dist\index.html'
if (-not (Test-Path -LiteralPath $nested)) {
    throw "Не нашёл собранный клиент: $nested"
}

$size = (Get-ChildItem $payload -Recurse -File | Measure-Object Length -Sum).Sum
Write-Host ("    содержимое: {0} МБ" -f [math]::Round($size / 1MB, 1))

Write-Host '--> Упаковываю в архив' -ForegroundColor Cyan
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
[System.IO.Compression.ZipFile]::CreateFromDirectory($payload, $zip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

$csc = $null
foreach ($candidate in @(
        (Join-Path $env:SystemRoot 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'),
        (Join-Path $env:SystemRoot 'Microsoft.NET\Framework\v4.0.30319\csc.exe')
    )) {
    if (Test-Path -LiteralPath $candidate) { $csc = $candidate; break }
}
if (-not $csc) { throw 'Не найден csc.exe (.NET Framework 4)' }

Write-Host '--> Компилирую установщик' -ForegroundColor Cyan
$arguments = @(
    '/nologo', '/target:exe', '/platform:anycpu', '/optimize+', '/codepage:65001',
    '/reference:System.Windows.Forms.dll',
    '/reference:System.IO.Compression.dll',
    '/reference:System.IO.Compression.FileSystem.dll'
)
if (Test-Path -LiteralPath $icon) { $arguments += "/win32icon:$icon" }
$arguments += @("/out:$setupExe", $setupSource)
& $csc @arguments
if ($LASTEXITCODE -ne 0) { throw "csc завершился с кодом $LASTEXITCODE" }

Write-Host '--> Сшиваю установщик с данными' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $install | Out-Null
$stub = [System.IO.File]::ReadAllBytes($setupExe)
$data = [System.IO.File]::ReadAllBytes($zip)
$footer = New-Object byte[] 24
[Array]::Copy([BitConverter]::GetBytes([int64]$data.Length), 0, $footer, 0, 8)
[Array]::Copy([BitConverter]::GetBytes([int64]$stub.Length), 0, $footer, 8, 8)
[Array]::Copy([Text.Encoding]::ASCII.GetBytes('OURTBLOB'), 0, $footer, 16, 8)

$stream = [System.IO.File]::Create($final)
try {
    $stream.Write($stub, 0, $stub.Length)
    $stream.Write($data, 0, $data.Length)
    $stream.Write($footer, 0, $footer.Length)
}
finally {
    $stream.Dispose()
}

$result = Get-Item -LiteralPath $final
Write-Host ''
Write-Host ("Установщик готов: {0} ({1} МБ)" -f $result.FullName, [math]::Round($result.Length / 1MB, 1)) -ForegroundColor Green
Write-Host 'Двойной клик — установка в %LOCALAPPDATA%\Programs\OurTable со ярлыком на рабочем столе.'
