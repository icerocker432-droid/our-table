# Собирает портативную сборку для Linux: install\OurTable-linux-<arch>[-noart].tar.gz
#
# Внутри — Node.js для Linux, сервер, собранный клиент, зависимости, скрипт
# запуска и установщик, который создаёт ярлык в меню приложений.
#
#   powershell -ExecutionPolicy Bypass -File scripts\build-linux.ps1
#   ... -Arch arm64        сборка под ARM (Raspberry Pi, серверы на ARM)
#   ... -SkipWeb           не пересобирать клиент

[CmdletBinding()]
param(
    [ValidateSet('x64', 'arm64')]
    [string]$Arch = 'x64',
    [switch]$SkipWeb,
    [switch]$NoArt
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$install = Join-Path $root 'install'
$variant = if ($NoArt) { '-noart' } else { '' }
$bundleName = "OurTable-linux-$Arch$variant"
$stage = Join-Path $env:TEMP "ourtb-linux-$Arch$variant"
$payload = Join-Path $stage $bundleName
$nodeVersion = (& node --version).TrimStart('v')
$archive = Join-Path $install "$bundleName.tar.gz"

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

if (-not (Test-Path -LiteralPath (Join-Path $root 'web\dist\index.html'))) {
    throw 'Нет собранного клиента: сначала npm run build'
}

if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $payload | Out-Null

# --- Node.js для Linux -------------------------------------------------------
$tarball = "node-v$nodeVersion-linux-$Arch.tar.xz"
$cache = Join-Path $env:TEMP $tarball
if (-not (Test-Path -LiteralPath $cache)) {
    Write-Host "--> Скачиваю $tarball" -ForegroundColor Cyan
    Invoke-WebRequest -Uri "https://nodejs.org/dist/v$nodeVersion/$tarball" -OutFile $cache -UseBasicParsing -TimeoutSec 900
}

Write-Host '--> Распаковываю Node.js' -ForegroundColor Cyan
$unpacked = Join-Path $stage 'node'
New-Item -ItemType Directory -Force -Path $unpacked | Out-Null
$member = "node-v$nodeVersion-linux-$Arch/bin/node"
& tar -xf $cache -C $unpacked $member
$nodeBinary = Join-Path $unpacked $member
if (-not (Test-Path -LiteralPath $nodeBinary)) { throw "В архиве нет $member" }
Copy-Item -LiteralPath $nodeBinary -Destination (Join-Path $payload 'node') -Force
Write-Host ("    node: {0} МБ" -f [math]::Round((Get-Item (Join-Path $payload 'node')).Length / 1MB, 1))

# --- Приложение --------------------------------------------------------------
Write-Host '--> Собираю содержимое' -ForegroundColor Cyan
Copy-Item -LiteralPath (Join-Path $root 'server') -Destination $payload -Recurse
New-Item -ItemType Directory -Force -Path (Join-Path $payload 'web') | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'web\dist') -Destination (Join-Path $payload 'web') -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root 'node_modules') -Destination $payload -Recurse
Copy-Item -LiteralPath (Join-Path $root 'package.json') -Destination (Join-Path $payload 'package.json')
Copy-Item -LiteralPath (Join-Path $root 'package-lock.json') -Destination $payload -ErrorAction SilentlyContinue
Copy-Item -LiteralPath (Join-Path $root 'README.md') -Destination $payload -ErrorAction SilentlyContinue
Copy-Item -LiteralPath (Join-Path $root 'NOTICE.md') -Destination $payload -ErrorAction SilentlyContinue
foreach ($licenseFile in @('LICENSE', 'LICENSE-CONTENT.md', 'LICENSE-ART.md')) {
    $licensePath = Join-Path $root $licenseFile
    if (Test-Path -LiteralPath $licensePath) { Copy-Item -LiteralPath $licensePath -Destination (Join-Path $payload $licenseFile) }
}
Copy-Item -LiteralPath (Join-Path $root 'web\public\icons\icon-512.png') -Destination (Join-Path $payload 'our-table.png')
Copy-Item -LiteralPath (Join-Path $root 'installer\our-table-linux-launcher.sh') -Destination (Join-Path $payload 'our-table-launcher.sh')
New-Item -ItemType Directory -Force -Path (Join-Path $payload 'data') | Out-Null

$start = @'
#!/usr/bin/env bash
# Запускает сервер Our Table. Порт по умолчанию 3000: PORT=8080 ./start.sh
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-3000}" exec ./node server/index.mjs
'@

$installer = @'
#!/usr/bin/env bash
# Ставит Our Table в ~/.local/share/OurTable и создаёт ярлык в меню приложений.
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/OurTable"
BIN="${HOME}/.local/bin"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"

echo "Устанавливаю в $DEST"
mkdir -p "$DEST" "$BIN" "$APPS"
cp -r "$SRC/node" "$SRC/server" "$SRC/web" "$SRC/node_modules" "$SRC/package.json" "$SRC/our-table.png" "$DEST/"
cp "$SRC/start.sh" "$DEST/start.sh"
cp "$SRC/our-table-launcher.sh" "$BIN/our-table"
for doc in LICENSE LICENSE-CONTENT.md LICENSE-ART.md NOTICE.md README.md; do
  [ -f "$SRC/$doc" ] && cp "$SRC/$doc" "$DEST/$doc"
done
chmod +x "$DEST/node" "$DEST/start.sh" "$BIN/our-table"

cat > "$APPS/our-table.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Our Table
Comment=Виртуальный стол для D&D 2024
Exec=$BIN/our-table
Icon=$DEST/our-table.png
Terminal=false
StartupNotify=true
Categories=Game;GameRolePlaying;
EOF
chmod +x "$APPS/our-table.desktop"
gio set "$APPS/our-table.desktop" metadata::trusted true 2>/dev/null || true
update-desktop-database "$APPS" 2>/dev/null || true

DESKTOP="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
if [ -z "$DESKTOP" ] || [ ! -d "$DESKTOP" ]; then
  for candidate in "$HOME/Рабочий стол" "$HOME/Desktop"; do
    if [ -d "$candidate" ]; then DESKTOP="$candidate"; break; fi
  done
fi
if [ -n "$DESKTOP" ] && [ -d "$DESKTOP" ]; then
  cp "$APPS/our-table.desktop" "$DESKTOP/Our Table.desktop"
  chmod +x "$DESKTOP/Our Table.desktop"
  gio set "$DESKTOP/Our Table.desktop" metadata::trusted true 2>/dev/null || true
  echo "Ярлык на рабочем столе: $DESKTOP"
fi

echo "Готово."
echo "Запуск: our-table   (или из меню приложений)"
echo "Адрес:  http://localhost:3000"
'@

$linuxReadme = @"
Our Table для Linux ($Arch)
============================

Внутри уже есть Node.js — устанавливать ничего не нужно.

Быстрый запуск без установки:
    chmod +x node start.sh install.sh
    ./start.sh
затем откройте http://localhost:3000

Установка в домашний каталог (ярлык в меню приложений):
    chmod +x install.sh
    ./install.sh
    our-table

Порт: PORT=8080 ./start.sh
Данные столов лежат в data/app.db рядом с приложением.
Подробности — в README.md.
"@

[IO.File]::WriteAllText((Join-Path $payload 'start.sh'), ($start -replace "`r`n", "`n"), [Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $payload 'install.sh'), ($installer -replace "`r`n", "`n"), [Text.UTF8Encoding]::new($false))
[IO.File]::WriteAllText((Join-Path $payload 'README-linux.txt'), ($linuxReadme -replace "`r`n", "`n"), [Text.UTF8Encoding]::new($false))

$size = (Get-ChildItem $payload -Recurse -File | Measure-Object Length -Sum).Sum
Write-Host ("    содержимое: {0} МБ" -f [math]::Round($size / 1MB, 1))

# --- Архив -------------------------------------------------------------------
Write-Host '--> Упаковываю tar.gz' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $install | Out-Null
if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
& tar -czf $archive -C $stage $bundleName
if ($LASTEXITCODE -ne 0) { throw 'tar завершился ошибкой' }

$result = Get-Item -LiteralPath $archive
Write-Host ''
Write-Host ("Сборка готова: {0} ({1} МБ)" -f $result.FullName, [math]::Round($result.Length / 1MB, 1)) -ForegroundColor Green
Write-Host 'На Linux: tar -xzf OurTable-linux-*.tar.gz && cd OurTable-linux-* && ./install.sh'
