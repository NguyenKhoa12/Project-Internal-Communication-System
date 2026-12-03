#!/bin/bash
set -uo pipefail

ENV_FILE=${ENV_FILE:-/etc/school-pbx/voicemail.env}
# shellcheck disable=SC1090
source "$ENV_FILE" || exit 1
: "${API_URL:?Thiếu API_URL trong $ENV_FILE}"
: "${PBX_VOICEMAIL_TOKEN:?Thiếu PBX_VOICEMAIL_TOKEN trong $ENV_FILE}"
SPOOL=${SPOOL:-/var/spool/asterisk/voicemail}
VM_CONTEXT=${VM_CONTEXT:-default}
STATE_DIR=${STATE_DIR:-/var/lib/school-pbx}
NO_ACCOUNT_RETRY_MIN=${NO_ACCOUNT_RETRY_MIN:-60}

log() { logger -t school-pbx-voicemail -- "$*"; }

mkdir -p "$STATE_DIR/no-account" || exit 1
exec 9> "$STATE_DIR/push.lock"
flock -n 9 || exit 0

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
umask 077
printf 'Authorization: Bearer %s\n' "$PBX_VOICEMAIL_TOKEN" > "$tmp/auth"

# Giá trị một trường trong msgXXXX.txt
field() { sed -nE "s/^$1=(.*)$/\1/p" "$2" | head -n 1; }

# File wav PCM của lời nhắn
audio_of() {
  local base=$1
  if [[ -s "$base.wav" ]]; then echo "$base.wav"; return 0; fi
  local opts=()
  if [[ -s "$base.WAV" ]]; then opts=(-t wav "$base.WAV")
  elif [[ -s "$base.gsm" ]]; then opts=(-t gsm -r 8000 -c 1 "$base.gsm")
  elif [[ -s "$base.ulaw" ]]; then opts=(-t ul -r 8000 -c 1 "$base.ulaw")
  elif [[ -s "$base.alaw" ]]; then opts=(-t al -r 8000 -c 1 "$base.alaw")
  else return 1
  fi
  sox "${opts[@]}" -r 8000 -c 1 -b 16 -e signed-integer "$tmp/audio.wav" 2> /dev/null || return 1
  echo "$tmp/audio.wav"
}

shopt -s nullglob
sent=0
for txt in "$SPOOL/$VM_CONTEXT"/*/{INBOX,Old,Urgent}/msg[0-9][0-9][0-9][0-9].txt; do
  base=${txt%.txt}
  mailbox=$(basename "$(dirname "$(dirname "$txt")")")
  [[ "$mailbox" =~ ^[0-9]+$ ]] || continue

  origtime=$(field origtime "$txt")
  msg_id=$(field msg_id "$txt")
  [[ -n "$msg_id" ]] || msg_id="$mailbox-${origtime:-0}-$(basename "$base")"
  msg_id=$(printf '%s' "$msg_id" | tr -c 'A-Za-z0-9._:-' '_' | cut -c 1-64)

  marker="$STATE_DIR/no-account/$msg_id"
  if [[ -e "$marker" ]] && [[ -n $(find "$marker" -mmin "-$NO_ACCOUNT_RETRY_MIN" 2> /dev/null) ]]; then
    continue
  fi

  audio=$(audio_of "$base") || { log "Bỏ qua $base: không có file âm thanh đọc được"; continue; }

  code=$(curl -sS -o "$tmp/response" -w '%{http_code}' --max-time 60 -X POST \
    -H "@$tmp/auth" -H 'Content-Type: audio/wav' \
    --url-query "mailbox=$mailbox" --url-query "msgId=$msg_id" \
    --url-query "origtime=$origtime" --url-query "duration=$(field duration "$txt")" \
    --url-query "callerid=$(field callerid "$txt")" \
    --data-binary "@$audio" "${API_URL%/}/pbx/voicemails" 2> "$tmp/curl-error")

  case "$code" in
    200 | 201)
      rm -f -- "$base".*
      rm -f -- "$marker"
      sent=$((sent + 1))
      log "Đã đẩy lời nhắn $msg_id của hộp thư $mailbox"
      ;;
    404)
      touch "$marker"
      log "Hộp thư $mailbox chưa thuộc tài khoản nào trên app, giữ lời nhắn $msg_id (thử lại sau $NO_ACCOUNT_RETRY_MIN phút)"
      ;;
    000)
      log "Không kết nối được API ($(head -c 200 "$tmp/curl-error")), thử lại lần sau"
      break
      ;;
    *)
      log "API trả $code cho lời nhắn $msg_id: $(head -c 200 "$tmp/response")"
      [[ "$code" == 401 || "$code" == 503 ]] && break
      ;;
  esac
done

find "$STATE_DIR/no-account" -type f -mtime +7 -delete 2> /dev/null
exit 0
