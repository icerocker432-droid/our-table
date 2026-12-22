#!/usr/bin/env bash
# Лаунчер Our Table для Linux.
#
# По умолчанию открывает игру на сервере домашнего ПК (общие столы и аккаунты).
# Если ПК выключен или недоступен — поднимает локальную копию, чтобы можно было
# продолжить без сети.
#
# Адрес ПК хранится в ~/.config/our-table/remote.conf и обновляется сам, если
# DHCP выдал компьютеру другой IP (ищем по MAC в таблице соседей).
set -uo pipefail

DEST="${XDG_DATA_HOME:-$HOME/.local/share}/OurTable"
PORT="${PORT:-3000}"
LOG="$DEST/launcher.log"
CONF_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/our-table"
CONF="$CONF_DIR/remote.conf"
REMOTE_MAC="${REMOTE_MAC:-}"

mkdir -p "$CONF_DIR" "$(dirname "$LOG")" 2>/dev/null || true
touch "$LOG" 2>/dev/null || true

log() {
  printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$LOG" 2>/dev/null || true
}

open_browser() {
  if command -v xdg-open >/dev/null 2>&1 && xdg-open "$1" >/dev/null 2>&1; then
    log "открыл через xdg-open: $1"
    return 0
  fi
  if command -v gio >/dev/null 2>&1 && gio open "$1" >/dev/null 2>&1; then
    log "открыл через gio: $1"
    return 0
  fi
  if command -v firefox >/dev/null 2>&1; then
    firefox "$1" >/dev/null 2>&1 &
    log "открыл через firefox: $1"
    return 0
  fi
  log "браузер не найден"
  return 1
}

notify() {
  command -v notify-send >/dev/null 2>&1 && notify-send "Our Table" "$1" >/dev/null 2>&1 || true
}

alive() {
  curl -sf -o /dev/null --max-time 1 "$1"
}

# --- адрес домашнего ПК ------------------------------------------------------
REMOTE_ADDR=""
REMOTE_PORT="$PORT"
if [ -f "$CONF" ]; then
  # shellcheck disable=SC1090
  . "$CONF" || true
fi

find_remote() {
  # 1. Адрес из конфига.
  if [ -n "$REMOTE_ADDR" ] && alive "http://$REMOTE_ADDR:$REMOTE_PORT/"; then
    printf '%s' "$REMOTE_ADDR"
    return 0
  fi
  # 2. Поиск по MAC: обновляем таблицу соседей широковещательным пингом.
  [ -z "$REMOTE_MAC" ] && return 1
  ping -c1 -W1 -b 255.255.255.255 >/dev/null 2>&1 || true
  local found
  found=$(ip neigh 2>/dev/null | grep -i "$REMOTE_MAC" | awk '{print $1}' | head -1)
  if [ -n "$found" ] && alive "http://$found:$REMOTE_PORT/"; then
    REMOTE_ADDR="$found"
    printf 'REMOTE_ADDR=%s\nREMOTE_PORT=%s\nREMOTE_MAC=%s\n' "$found" "$REMOTE_PORT" "$REMOTE_MAC" > "$CONF"
    log "нашёл ПК по MAC: $found"
    printf '%s' "$found"
    return 0
  fi
  return 1
}

if IP=$(find_remote) && [ -n "$IP" ]; then
  URL="http://$IP:$REMOTE_PORT/"
  log "ПК доступен, открываю $URL"
  open_browser "$URL" || exit 1
  exit 0
fi

# --- запасной вариант: локальная копия --------------------------------------
log "ПК недоступен, запускаю локальную копию"
notify "ПК недоступен — открываю локальную копию игры"

if ! alive "http://127.0.0.1:$PORT/"; then
  cd "$DEST" || { log "нет каталога $DEST"; exit 1; }
  setsid nohup ./node server/index.mjs >> "$LOG" 2>&1 < /dev/null &
  for _ in $(seq 1 60); do
    alive "http://127.0.0.1:$PORT/" && break
    sleep 0.5
  done
fi

open_browser "http://127.0.0.1:$PORT/" || exit 1
