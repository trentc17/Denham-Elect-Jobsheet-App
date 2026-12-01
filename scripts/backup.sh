#!/usr/bin/env bash
# Full backup of the production database and job files.
#
#   SUPABASE_DB_URL='postgresql://postgres.<ref>:<password>@<host>:5432/postgres' \
#   SUPABASE_URL='https://<ref>.supabase.co' \
#   SUPABASE_SERVICE_ROLE_KEY='<service role key>' \
#   ./scripts/backup.sh [output-dir]
#
# Produces <output-dir>/<timestamp>/{roles,schema,data}.sql and storage/.
# The output contains customer personal information – store it securely.
set -euo pipefail

: "${SUPABASE_DB_URL:?Set SUPABASE_DB_URL (Project Settings → Database → Connection string, session pooler)}"
OUT_ROOT="${1:-backups}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$OUT_ROOT/$TS"
mkdir -p "$OUT"

echo "Backing up database to $OUT …"
npx --yes supabase@2 db dump --db-url "$SUPABASE_DB_URL" -f "$OUT/roles.sql" --role-only
npx --yes supabase@2 db dump --db-url "$SUPABASE_DB_URL" -f "$OUT/schema.sql"
npx --yes supabase@2 db dump --db-url "$SUPABASE_DB_URL" -f "$OUT/data.sql" --use-copy --data-only

if [[ -n "${SUPABASE_URL:-}" && -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]]; then
  echo "Backing up stored files (photos, signatures, maps, PDFs) …"
  node scripts/backup-storage.mjs "$OUT/storage"
else
  echo "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set – skipping file backup."
fi

echo "Backup complete: $OUT"
