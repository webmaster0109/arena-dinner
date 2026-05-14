#!/usr/bin/env sh
set -eu

wait_for_tcp() {
  host="$1"
  port="$2"
  label="$3"

  python - "$host" "$port" "$label" <<'PY'
import socket
import sys
import time

host, port, label = sys.argv[1], int(sys.argv[2]), sys.argv[3]
deadline = time.time() + int(__import__("os").environ.get("CONTAINER_WAIT_TIMEOUT", "60"))

while time.time() < deadline:
    try:
        with socket.create_connection((host, port), timeout=3):
            print(f"{label} is reachable at {host}:{port}")
            raise SystemExit(0)
    except OSError:
        time.sleep(1)

print(f"Timed out waiting for {label} at {host}:{port}", file=sys.stderr)
raise SystemExit(1)
PY
}

if [ -n "${DB_HOST:-}" ]; then
  wait_for_tcp "$DB_HOST" "${DB_PORT:-5432}" "PostgreSQL"
fi

if [ -n "${REDIS_HOST:-}" ]; then
  wait_for_tcp "$REDIS_HOST" "${REDIS_PORT:-6379}" "Redis"
fi

if [ "${RUN_MIGRATIONS:-false}" = "true" ]; then
  python manage.py migrate --noinput
fi

if [ "${COLLECTSTATIC:-false}" = "true" ]; then
  python manage.py collectstatic --noinput
fi

exec "$@"
