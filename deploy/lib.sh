#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env.prod}"
COMPOSE_FILE="$ROOT_DIR/docker-compose.prod.yml"

compose() {
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

require_env_file() {
  if [ ! -f "$ENV_FILE" ]; then
    echo "Missing $ENV_FILE. Copy .env.prod.example to .env.prod and fill every placeholder." >&2
    exit 1
  fi
}

env_value() {
  local key="$1"
  awk -v key="$key" '
    BEGIN { FS = "=" }
    $1 == key {
      sub(/^[^=]*=/, "")
      sub(/[[:space:]]+#.*$/, "")
      gsub(/^[[:space:]]+|[[:space:]]+$/, "")
      print
      exit
    }
  ' "$ENV_FILE"
}

require_env_value() {
  local key="$1"
  local value
  value="$(env_value "$key")"
  if [ -z "$value" ]; then
    echo "Missing required $key in $ENV_FILE" >&2
    exit 1
  fi
  printf '%s' "$value"
}

validate_env_placeholders() {
  local matches
  matches="$(grep -nEi '=(replace-with|yourdomain\.com|www\.yourdomain\.com|your-|YOUR_|REPLACE_WITH)' "$ENV_FILE" || true)"
  if [ -n "$matches" ]; then
    echo "Replace production placeholders in $ENV_FILE before deploying:" >&2
    echo "$matches" >&2
    exit 1
  fi
}
