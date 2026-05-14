#!/usr/bin/env bash
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

require_env_file
validate_env_placeholders

DOMAIN="$(require_env_value DOMAIN)"
ACME_EMAIL="$(require_env_value ACME_EMAIL)"
WWW_DOMAIN="$(env_value WWW_DOMAIN)"
LETSENCRYPT_STAGING="${LETSENCRYPT_STAGING:-0}"

domain_args=(-d "$DOMAIN")
if [ -n "$WWW_DOMAIN" ] && [ "$WWW_DOMAIN" != "$DOMAIN" ]; then
  domain_args+=(-d "$WWW_DOMAIN")
fi

staging_args=()
if [ "$LETSENCRYPT_STAGING" = "1" ]; then
  staging_args=(--staging)
fi

cd "$ROOT_DIR"

compose build backend frontend
compose up -d db redis backend frontend

echo "Creating temporary certificate so nginx can start..."
compose run --rm --entrypoint sh certbot -c "
  set -eu
  command -v openssl >/dev/null 2>&1 || { echo 'openssl is required in the certbot image' >&2; exit 1; }
  mkdir -p /etc/letsencrypt/live/$DOMAIN
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 \
    -keyout /etc/letsencrypt/live/$DOMAIN/privkey.pem \
    -out /etc/letsencrypt/live/$DOMAIN/fullchain.pem \
    -subj /CN=$DOMAIN
"

compose up -d nginx

echo "Requesting Let's Encrypt certificate for: ${domain_args[*]}"
compose run --rm --entrypoint sh certbot -c "
  set -eu
  rm -rf /etc/letsencrypt/live/$DOMAIN
  rm -rf /etc/letsencrypt/archive/$DOMAIN
  rm -f /etc/letsencrypt/renewal/$DOMAIN.conf
"
compose run --rm --entrypoint certbot certbot certonly \
  --webroot \
  --webroot-path /var/www/certbot \
  --email "$ACME_EMAIL" \
  --agree-tos \
  --no-eff-email \
  --force-renewal \
  --cert-name "$DOMAIN" \
  "${staging_args[@]}" \
  "${domain_args[@]}"

compose up -d nginx certbot
compose exec nginx nginx -s reload
compose ps

echo "TLS initialization complete for $DOMAIN."
