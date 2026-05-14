#!/bin/bash
# ssl-init.sh — Obtain initial Let's Encrypt certificates
# Run ONCE on the VPS before starting the full stack.
# Usage: ./scripts/ssl-init.sh yourdomain.com admin@yourdomain.com
set -e

DOMAIN="${1:?Usage: $0 <domain> <email>}"
EMAIL="${2:?Usage: $0 <domain> <email>}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"

echo "==> Obtaining SSL certificate for $DOMAIN"

# 1. Start only nginx (HTTP only for ACME challenge) + certbot volumes
#    We use a temporary nginx config that only serves port 80
docker compose -f "$COMPOSE_FILE" up -d nginx

echo "==> Requesting certificate from Let's Encrypt..."
docker compose -f "$COMPOSE_FILE" run --rm certbot \
    certonly \
    --webroot \
    --webroot-path=/var/www/certbot \
    --email "$EMAIL" \
    --agree-tos \
    --no-eff-email \
    -d "$DOMAIN" \
    -d "www.$DOMAIN"

echo "==> Certificate obtained! Reloading nginx..."
docker compose -f "$COMPOSE_FILE" exec nginx nginx -s reload

echo ""
echo "✓ SSL certificate installed for $DOMAIN"
echo "  Certificate path: /etc/letsencrypt/live/$DOMAIN/"
echo ""
echo "Next: run 'make deploy' to bring up the full stack."
