# Запуск сервера D&D Стол двойным кликом по ярлыку на рабочем столе.
# Скрипт поднимает сервер на этом компьютере и открывает браузер с игрой.
# Ярлык создаётся скриптом scripts\create-desktop-shortcut.ps1.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $root

try {
  $Host.UI.RawUI.WindowTitle = 'D&D Стол — сервер'
} catch {
  # Заголовок окна недоступен в некоторых хостах — не критично.
}

function Stop-WithMessage([string]$text) {
  Write-Host ''
  Write-Host $text -ForegroundColor Yellow
  Read-Host 'Нажмите Enter, чтобы закрыть окно'
  exit 1
}

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Stop-WithMessage 'Node.js не найден. Установите Node.js 22.5 или новее с https://nodejs.org/ и запустите ярлык снова.'
}

$port = if ($env:PORT) { [int]$env:PORT } else { 3000 }
$url = "http://localhost:$port"

$alreadyRunning = $false
try {
  $alreadyRunning = [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop)
} catch {
  $alreadyRunning = $false
}

if ($alreadyRunning) {
  Write-Host "Сервер уже запущен на порту $port." -ForegroundColor Green
  Write-Host "Адрес: $url"
  if (-not $env:DND_NO_BROWSER) {
    Start-Process $url
    Start-Sleep -Seconds 2
  }
  exit 0
}

Write-Host 'Запускаю сервер D&D Стол…' -ForegroundColor Cyan
Write-Host 'Остановить сервер можно клавишами Ctrl+C или закрыв это окно.'
Write-Host ''

# Браузер открывается с небольшой задержкой, чтобы сервер успел подняться.
if (-not $env:DND_NO_BROWSER) {
  Start-Job -ScriptBlock {
    param($address)
    Start-Sleep -Seconds 2
    Start-Process $address
  } -ArgumentList $url | Out-Null
}

& node server/index.mjs
$exitCode = $LASTEXITCODE

Write-Host ''
if ($exitCode -ne 0) {
  Write-Host "Сервер завершился с кодом $exitCode. Проверьте сообщения выше." -ForegroundColor Yellow
} else {
  Write-Host 'Сервер остановлен.'
}
Read-Host 'Нажмите Enter, чтобы закрыть окно'
