#!/usr/bin/env bash
set -euo pipefail

DB_NAME="${DB_NAME:-arenadinner_dev}"
DB_USER="${DB_USER:-arenadinner_user}"
DB_PASSWORD="${DB_PASSWORD:-arenadinner_dev_password}"

for identifier in "$DB_NAME" "$DB_USER"; do
  if [[ ! "$identifier" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
    echo "Invalid PostgreSQL identifier: $identifier" >&2
    exit 1
  fi
done

escaped_password="${DB_PASSWORD//\'/\'\'}"

sudo -u postgres psql -v ON_ERROR_STOP=1 -d postgres -c "
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE ROLE \"${DB_USER}\" LOGIN PASSWORD '${escaped_password}';
  ELSE
    ALTER ROLE \"${DB_USER}\" WITH LOGIN PASSWORD '${escaped_password}';
  END IF;
END
\$\$;
"

if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'" | grep -q 1; then
  sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
fi

sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -c "
ALTER DATABASE \"${DB_NAME}\" OWNER TO \"${DB_USER}\";
ALTER SCHEMA public OWNER TO \"${DB_USER}\";
GRANT ALL PRIVILEGES ON DATABASE \"${DB_NAME}\" TO \"${DB_USER}\";
GRANT ALL ON SCHEMA public TO \"${DB_USER}\";
"

echo "Local PostgreSQL database is ready: ${DB_NAME} owned by ${DB_USER}"
