#!/usr/bin/env bash
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

require_env_file
validate_env_placeholders

cd "$ROOT_DIR"

compose build
compose up -d db redis
compose up -d backend celery celery-beat frontend
compose up -d nginx certbot
compose ps
