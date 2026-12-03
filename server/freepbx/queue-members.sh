#!/bin/bash
set -euo pipefail

QUEUE=${QUEUE:-400}
PATTERN=${PATTERN:-'^100[0-9][0-9][0-9]$'}
ENDPOINTS=${ENDPOINTS:-/etc/asterisk/pjsip.endpoint.conf}
DIR=$(dirname "$ENDPOINTS")
QUEUES=${QUEUES:-$DIR/queues_additional.conf}
MAIN=${MAIN:-$DIR/queues.conf}
CONF=${CONF:-$DIR/queues_post_custom.conf}
BEGIN=';; BEGIN school-pbx queue'
END=';; END school-pbx queue'
TAG=school-pbx-queue

if ! grep -qE "^#include[[:space:]]+\"?$(basename "$CONF")\"?[[:space:]]*$" "$MAIN"; then
  logger -t "$TAG" "Không thấy #include $(basename "$CONF") trong $MAIN, chưa thêm được tổng đài viên vào hàng đợi $QUEUE"
  exit 1
fi

members=$(awk -v pat="$PATTERN" '
  function flush() { if (ep && name ~ pat) printf "%s\t%s\n", name, cid }
  /^\[/ { flush(); name = ""; cid = ""; ep = 0; if (match($0, /^\[[0-9]+\]/)) name = substr($0, 2, RLENGTH - 2); next }
  name != "" && /^type[[:space:]]*=[[:space:]]*endpoint[[:space:]]*$/ { ep = 1 }
  name != "" && /^callerid[[:space:]]*=/ {
    cid = $0
    sub(/^callerid[[:space:]]*=[[:space:]]*/, "", cid)
    sub(/[[:space:]]*<.*$/, "", cid)
    gsub(/[,;="]/, " ", cid)
    gsub(/\[/, " ", cid)
    gsub(/\]/, " ", cid)
    gsub(/\\/, " ", cid)
    gsub(/[[:space:]]+/, " ", cid)
  }
  END { flush() }
' "$ENDPOINTS" | sort -u)

block="$BEGIN"$'\n'
listed=""
if grep -q "^\[$QUEUE\]" "$QUEUES" 2>/dev/null; then
  block+="[$QUEUE](+)"$'\n'
  while IFS=$'\t' read -r ext name; do
    [[ -z "$ext" ]] && continue
    block+="member => Local/$ext@from-queue/n,0,${name:-$ext},hint:$ext@ext-local"$'\n'
    listed+="$ext "
  done <<< "$members"
else
  logger -t "$TAG" "Không thấy hàng đợi $QUEUE trên FreePBX (Applications > Queues), bỏ qua"
fi
block+="$END"

touch "$CONF"
others=$(awk -v b="$BEGIN" -v e="$END" '$0 == b { skip = 1; next } $0 == e { skip = 0; next } !skip' "$CONF")
new=$(printf '%s\n%s\n' "$others" "$block" | sed '/./,$!d')
changed=0
if [[ "$new" != "$(cat "$CONF")" ]]; then
  printf '%s\n' "$new" > "$CONF.tmp"
  chown --reference="$CONF" "$CONF.tmp" 2>/dev/null || true
  mv "$CONF.tmp" "$CONF"
  changed=1
fi

# Máy nhánh chưa có trong hàng đợi đang chạy
not_live() {
  local shown ext
  shown=$(asterisk -rx "queue show $QUEUE" 2>/dev/null || true)
  for ext in $listed; do
    [[ "$shown" == *"Local/$ext@from-queue/n"* ]] || printf '%s ' "$ext"
  done
}

for attempt in 1 2 3 4 5; do
  todo=$(not_live)
  if [[ -z "$todo" ]] && (( attempt > 1 || !changed )); then
    if (( changed || attempt > 1 )); then
      logger -t "$TAG" "Hàng đợi $QUEUE: ${listed:-(không có tổng đài viên)}"
    fi
    exit 0
  fi
  asterisk -rx 'queue reload members' > /dev/null || true
  sleep 3
done
logger -t "$TAG" "Chưa đưa được vào hàng đợi $QUEUE: $todo (đã reload 5 lần)"
exit 1
