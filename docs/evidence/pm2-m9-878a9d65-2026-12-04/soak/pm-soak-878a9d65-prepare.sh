#!/bin/sh
# Ensure the PM soak container is running and the retry fix is installed.
set -eu
CT=pm2-soak-878a9d65-20261203
HOST_RUNNER=/home/ubuntu/pm-build/pm_soak_resumable.py
i=0
while [ "$i" -lt 120 ]; do docker info >/dev/null 2>&1 && break; i=$((i+1)); sleep 1; done
docker info >/dev/null 2>&1 || { echo "docker not ready" >&2; exit 1; }
docker inspect "$CT" >/dev/null 2>&1 || { echo "container $CT missing" >&2; exit 1; }
if ! docker inspect -f "{{.State.Running}}" "$CT" | grep -q true; then
  echo "starting container $CT"
  docker start "$CT"
fi
docker exec "$CT" mkdir -p /usr/local/bin
docker cp "$HOST_RUNNER" "$CT":/usr/local/bin/pm-soak-resumable.py
docker exec "$CT" chmod +x /usr/local/bin/pm-soak-resumable.py
term=$(docker exec "$CT" sh -c "grep -c BENCHMARK_TERMINAL_STATES /usr/sbin/performance-manager.uc" 2>/dev/null || true)
rec=$(docker exec "$CT" sh -c "grep -c reconcile_orphaned_benchmark_sessions /usr/sbin/performance-manager.uc" 2>/dev/null || true)
[ "$term" = "3" ] || { echo "retry-fix check failed: BENCHMARK_TERMINAL_STATES=$term (want 3)" >&2; exit 1; }
[ "$rec" = "2" ] || { echo "retry-fix check failed: reconcile=$rec (want 2)" >&2; exit 1; }
i=0
while [ "$i" -lt 180 ]; do
  if docker exec "$CT" ubus call performance-manager status >/dev/null 2>&1; then exit 0; fi
  i=$((i+1)); sleep 1
done
echo "performance-manager ubus not ready" >&2
exit 1
