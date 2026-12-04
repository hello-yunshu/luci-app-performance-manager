#!/bin/sh
# Run the resumable soak inside the container. Completion is detected through
# the host bind mount, so a reboot only adds a segment and never resets time.
set -u
CT=pm2-soak-878a9d65-20261203
SOAK=/home/ubuntu/pm-build/soak-878a9d65
if [ -f "$SOAK/final.json" ]; then
  echo "soak already complete: $SOAK/final.json"
  systemctl stop pm-soak-878a9d65.service || true
  exit 0
fi
# Do not start a duplicate if a runner survived a client disconnect.
if docker exec "$CT" sh -c "ps | grep -q \"[p]m-soak-resumable.py\"" 2>/dev/null; then
  echo "runner already active in container; waiting for it"
  i=0
  while [ "$i" -lt 360 ]; do
    docker exec "$CT" sh -c "ps | grep -q \"[p]m-soak-resumable.py\"" 2>/dev/null || exit 0
    i=$((i+1)); sleep 10
  done
  exit 0
fi
exec docker exec "$CT" python3 /usr/local/bin/pm-soak-resumable.py
