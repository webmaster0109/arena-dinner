#!/usr/bin/env bash
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

require_env_file

cd "$ROOT_DIR"

compose run --rm --entrypoint certbot certbot renew --webroot -w /var/www/certbot
compose exec nginx nginx -s reload
