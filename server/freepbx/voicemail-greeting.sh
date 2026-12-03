#!/bin/bash
set -uo pipefail

ENV_FILE=${ENV_FILE:-/etc/school-pbx/voicemail.env}
# shellcheck disable=SC1090
source "$ENV_FILE" || exit 1
API_URL=${API_URL:-}
PBX_VOICEMAIL_TOKEN=${PBX_VOICEMAIL_TOKEN:-}
GREETING_RECORDING=${GREETING_RECORDING:-}
OFFLINE_RECORDING=${OFFLINE_RECORDING:-}
GREETING_SILENCE=${GREETING_SILENCE:-3}
SPOOL=${SPOOL:-/var/spool/asterisk/voicemail}
VM_CONTEXT=${VM_CONTEXT:-default}
SOUNDS=${SOUNDS:-/var/lib/asterisk/sounds}
VOICEMAIL_CONF=${VOICEMAIL_CONF:-/etc/asterisk/voicemail.conf}
STATE_DIR=${STATE_DIR:-/var/lib/school-pbx}
DEFAULT_RING_SECONDS=${DEFAULT_RING_SECONDS:-15}
KNOWN="$STATE_DIR/greeting-hashes"

log() { logger -t school-pbx-voicemail -- "$*"; }

mkdir -p "$STATE_DIR" || exit 1
touch "$KNOWN"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# Tham số đầu vào sox của một bản thu
source_opts() {
  local name=$1 dir ext file
  for ext in wav WAV sln16 sln ulaw alaw gsm; do
    for dir in "$SOUNDS"/*/custom "$SOUNDS/custom"; do
      file="$dir/$name.$ext"
      [[ -s "$file" ]] || continue
      case "$ext" in
        wav | WAV) printf '%s\n' -t wav "$file" ;;
        sln16) printf '%s\n' -t raw -r 16000 -e signed-integer -b 16 -c 1 "$file" ;;
        sln) printf '%s\n' -t raw -r 8000 -e signed-integer -b 16 -c 1 "$file" ;;
        ulaw) printf '%s\n' -t ul -r 8000 -c 1 "$file" ;;
        alaw) printf '%s\n' -t al -r 8000 -c 1 "$file" ;;
        gsm) printf '%s\n' -t gsm -r 8000 -c 1 "$file" ;;
      esac
      return 0
    done
  done
  return 1
}

# Chuẩn bị file lời chào từ bản thu
prepare_greeting() {
  local name=$1 out=$2
  [[ -n "$name" ]] || { echo 0; return; }
  if ! [[ "$name" =~ ^[A-Za-z0-9._-]+$ ]]; then
    log "Tên bản thu không hợp lệ: $name"
    echo 0
    return
  fi
  local opts=()
  mapfile -t opts < <(source_opts "$name")
  if [[ ${#opts[@]} -eq 0 ]]; then
    log "Không thấy bản thu \"$name\" trong System Recordings ($SOUNDS/*/custom)"
    echo 0
    return
  fi
  if ! sox "${opts[@]}" -r 8000 -c 1 -b 16 -e signed-integer "$out" pad 0 "$GREETING_SILENCE" 2> "$tmp/err"; then
    log "sox không đổi được bản thu \"$name\": $(head -c 200 "$tmp/err")"
    rm -f "$out"
    echo 0
    return
  fi
  local hash bytes
  hash=$(sha256sum "$out" | cut -d ' ' -f 1)
  grep -qx "$hash" "$KNOWN" || echo "$hash" >> "$KNOWN"
  bytes=$(stat -c %s "$out")
  echo $(((bytes - 44) * 1000 / 16000))
}

# Danh sách hộp thư
list_mailboxes() {
  {
    awk -v ctx="[$VM_CONTEXT]" '/^\[/ { in_ctx = ($1 == ctx); next } in_ctx && /^[0-9]+[ \t]*=>/ { sub(/[ \t]*=>.*/, ""); print }' "$VOICEMAIL_CONF" 2> /dev/null
    find "$SPOOL/$VM_CONTEXT" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2> /dev/null | grep -E '^[0-9]+$'
  } | sort -u
}

# Đặt lời chào cho mọi hộp thư
install_greeting() {
  local kind=$1 file=$2 label=$3
  local new_hash changed="" mailbox dir target old_hash existing
  new_hash=$(sha256sum "$file" | cut -d ' ' -f 1)
  for mailbox in $(list_mailboxes); do
    dir="$SPOOL/$VM_CONTEXT/$mailbox"
    mkdir -p "$dir" || continue
    target="$dir/$kind.wav"
    shopt -s nullglob
    existing=("$dir/$kind".*)
    shopt -u nullglob
    if [[ ${#existing[@]} -gt 0 ]]; then
      [[ ${#existing[@]} -eq 1 && -f "$target" ]] || continue
      old_hash=$(sha256sum "$target" | cut -d ' ' -f 1)
      [[ "$old_hash" == "$new_hash" ]] && continue
      grep -qx "$old_hash" "$KNOWN" || continue
    fi
    cp "$file" "$target.tmp" && mv "$target.tmp" "$target" && changed+="$mailbox "
  done
  [[ -n "$changed" ]] && log "Đã đặt lời chào $kind \"$label\" cho: $changed"
  return 0
}

greeting_ms=0
offline_ms=0
if [[ "$GREETING_SILENCE" =~ ^[0-9]+(\.[0-9]+)?$ ]]; then
  greeting_ms=$(prepare_greeting "$GREETING_RECORDING" "$tmp/greeting.wav")
  offline_ms=$(prepare_greeting "$OFFLINE_RECORDING" "$tmp/offline.wav")
  if [[ "$greeting_ms" -gt 0 ]]; then
    install_greeting unavail "$tmp/greeting.wav" "$GREETING_RECORDING"
  fi
  if [[ "$offline_ms" -gt 0 ]]; then
    install_greeting busy "$tmp/offline.wav" "$OFFLINE_RECORDING"
  elif [[ "$greeting_ms" -gt 0 ]]; then
    install_greeting busy "$tmp/greeting.wav" "$GREETING_RECORDING"
  fi
else
  log "GREETING_SILENCE không hợp lệ: $GREETING_SILENCE"
fi

# Báo thông số hộp thư sang API
report_settings() {
  local greeting_ms=$1 offline_ms=$2
  if [[ -z "$API_URL" || -z "$PBX_VOICEMAIL_TOKEN" ]]; then
    log "Thiếu API_URL / PBX_VOICEMAIL_TOKEN, không báo thông số hộp thư"
    return
  fi
  local ring_default max_secs ring_times payload hash code
  local globals
  globals=$(asterisk -rx 'dialplan show globals' 2> /dev/null)
  ring_default=$(sed -nE 's/^[[:space:]]*RINGTIMER_DEFAULT=([0-9]+).*/\1/p' <<< "$globals" | head -n 1)
  [[ -n "$ring_default" ]] || ring_default=$(sed -nE 's/^[[:space:]]*RINGTIMER=([0-9]+).*/\1/p' <<< "$globals" | head -n 1)
  [[ "$ring_default" =~ ^[0-9]+$ && "$ring_default" -gt 0 ]] || ring_default=$DEFAULT_RING_SECONDS
  max_secs=$(sed -nE 's/^maxsecs[[:space:]]*=[[:space:]]*([0-9]+).*/\1/p' "$VOICEMAIL_CONF" 2> /dev/null | head -n 1)
  ring_times=$(asterisk -rx 'database show AMPUSER' 2> /dev/null \
    | sed -nE 's#^/AMPUSER/([0-9]+)/ringtimer[[:space:]]*:[[:space:]]*([0-9]+).*#\1 \2#p' \
    | awk -v d="$ring_default" '{ printf "%s\"%s\":%d", (n++ ? "," : ""), $1, ($2 > 0 ? $2 : d) }')
  payload=$(printf '{"greetingMs":%d,"offlineGreetingMs":%d,"ringDefault":%d,"maxSeconds":%s,"ringTimes":{%s}}' \
    "$greeting_ms" "$offline_ms" "$ring_default" "${max_secs:-null}" "$ring_times")
  hash=$(printf '%s %s' "$API_URL" "$payload" | sha256sum | cut -d ' ' -f 1)
  [[ "$(cat "$STATE_DIR/settings-sent" 2> /dev/null)" == "$hash" ]] && return

  umask 077
  printf 'Authorization: Bearer %s\n' "$PBX_VOICEMAIL_TOKEN" > "$tmp/auth"
  code=$(curl -sS -o "$tmp/response" -w '%{http_code}' --max-time 30 -X PUT \
    -H "@$tmp/auth" -H 'Content-Type: application/json' --data "$payload" \
    "${API_URL%/}/pbx/voicemails/settings" 2> "$tmp/curl-error")
  if [[ "$code" == 200 ]]; then
    echo "$hash" > "$STATE_DIR/settings-sent"
    log "Đã báo thông số hộp thư: lời chào ${greeting_ms}ms, lời chào không trực tuyến ${offline_ms}ms, đổ chuông mặc định ${ring_default}s, ghi tối đa ${max_secs:-?}s"
  else
    log "Không báo được thông số hộp thư (HTTP $code): $(head -c 200 "$tmp/response" "$tmp/curl-error" 2> /dev/null)"
  fi
}

report_settings "$greeting_ms" "$offline_ms"
exit 0
