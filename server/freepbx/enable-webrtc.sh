#!/bin/bash
set -euo pipefail

KEEP="100 299 969"
ENDPOINTS=${ENDPOINTS:-/etc/asterisk/pjsip.endpoint.conf}
CONF=${CONF:-/etc/asterisk/pjsip.endpoint_custom_post.conf}
BEGIN=';; BEGIN school-pbx webrtc'
END=';; END school-pbx webrtc'

DIR=$(dirname "$ENDPOINTS")

endpoints=$(awk '
  /^\[/ { name = ""; if (match($0, /^\[[0-9]+\]/)) name = substr($0, 2, RLENGTH - 2); next }
  name != "" && /^type[[:space:]]*=[[:space:]]*endpoint[[:space:]]*$/ { print name; name = "" }
' "$ENDPOINTS" | sort -u)

sections=" $(for f in "$DIR/pjsip.conf" "$DIR/pjsip_custom.conf" "$DIR/pjsip.transports.conf" \
  "$DIR/pjsip.transports_custom_post.conf" "$ENDPOINTS"; do
  if [[ -f "$f" ]]; then sed -nE 's/^\[([^]]+)\].*/\1/p' "$f"; fi
done | sort -u | tr '\n' ' ') "

block="$BEGIN"$'\n'
enabled=""
for ext in $endpoints; do
  [[ " $KEEP " == *" $ext "* ]] && continue
  block+="[$ext](+)"$'\n'"webrtc=yes"$'\n'"send_connected_line=yes"$'\n'
  enabled+="$ext "
done
block+="$END"

touch "$CONF"
others=$(awk -v b="$BEGIN" -v e="$END" '$0 == b { skip = 1; next } $0 == e { skip = 0; next } !skip' "$CONF")

orphans=""
while read -r name; do
  [[ -n "$name" && "$sections" != *" $name "* ]] && orphans+="$name "
done < <(sed -nE 's/^\[([^]]+)\]\(\+\).*/\1/p' <<< "$others")
if [[ -n "$orphans" ]]; then
  others=$(awk -v valid="$sections" '
    /^\[[^]]+\]\(\+\)/ {
      name = substr($0, 2, index($0, "]") - 2)
      dead = index(valid, " " name " ") == 0
      if (dead) { print ";; school-pbx: tắt vì không còn mục [" name "]"; print ";" $0; next }
    }
    /^\[/ { dead = 0 }
    dead && NF && !/^;/ { print ";" $0; next }
    { print }
  ' <<< "$others")
  logger -t school-pbx-webrtc "Đã tắt mục thêm tay của máy nhánh không còn: $orphans"
fi

new=$(printf '%s\n%s\n' "$others" "$block" | sed '/./,$!d')
changed=0
if [[ "$new" != "$(cat "$CONF")" ]]; then
  printf '%s\n' "$new" > "$CONF.tmp"
  chown --reference="$CONF" "$CONF.tmp" 2>/dev/null || true
  mv "$CONF.tmp" "$CONF"
  changed=1
fi

# Máy nhánh đang chạy mà chưa có WebRTC
not_live() {
  local ext out line
  for ext in $enabled; do
    out=$(asterisk -rx "pjsip show endpoint $ext" 2>/dev/null) || continue
    line=$(grep -m1 -E '^[[:space:]]*media_encryption[[:space:]]*:' <<< "$out") || continue
    [[ "$line" == *dtls* ]] || printf '%s ' "$ext"
  done
}

for attempt in 1 2 3 4 5; do
  todo=$(not_live)
  if [[ -z "$todo" ]]; then
    if (( changed || attempt > 1 )); then
      logger -t school-pbx-webrtc "Đã bật WebRTC cho: ${enabled:-(không có)}"
    fi
    exit 0
  fi
  asterisk -rx 'module reload res_pjsip.so' > /dev/null || true
  sleep 3
done
logger -t school-pbx-webrtc "Chưa bật được WebRTC cho: $todo (đã reload PJSIP 5 lần)"
exit 1
