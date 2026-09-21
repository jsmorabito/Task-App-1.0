#!/usr/bin/env bash
# Copies your LOCAL database into the HOSTED one, replacing Task App's tables there.
# Use it once, right after the first deploy, to bring your existing tasks with you.
#
#   CLOUD_DATABASE_URL='postgres://user:pass@host:5432/postgres' ./scripts/push-db-to-cloud.sh
#
# CLOUD_DATABASE_URL is the hosted database's connection string: for Supabase, the Session pooler
# string (Connect -> Session pooler). Any Postgres works.
#
# It copies the schema, the data, and Drizzle's migration history together, so the app boots
# against it without re-running or conflicting with migrations.
#
# Safety: it refuses to touch a database that holds tables which are not Task App's. That is the
# guard against pointing it at another app's database (say, Trainer's) by mistake, where the
# replace below would drop same-named tables.
set -euo pipefail

# (No apostrophes inside ${VAR:?message}: macOS's bash 3.2 mis-parses them as quote starts.)
: "${CLOUD_DATABASE_URL:?Set CLOUD_DATABASE_URL to the connection string of the hosted database}"
LOCAL_CONTAINER="${LOCAL_CONTAINER:-taskapp-db}"
LOCAL_DB="${LOCAL_DB:-taskapp}"

# Show the target without printing the password.
rest="${CLOUD_DATABASE_URL#*://}"   # drop the scheme
rest="${rest#*@}"                   # drop user:password@
host="${rest%%[:/?]*}"              # keep up to the port / path / query
echo "Target database host:  $host"

# psql runs inside the local Postgres container, so nothing else needs installing.
LIST_TABLES="select tablename from pg_tables where schemaname = 'public' order by 1"
local_tables="$(docker exec "$LOCAL_CONTAINER" psql -U postgres -d "$LOCAL_DB" -At -c "$LIST_TABLES")"
cloud_tables="$(docker exec -i "$LOCAL_CONTAINER" psql -v ON_ERROR_STOP=1 -At "$CLOUD_DATABASE_URL" -c "$LIST_TABLES")"

# A database that already has tables must be one Task App created — which always leaves
# Drizzle's migration history behind. Matching table names alone is not proof (another app can
# have a "projects" table too).
has_history="$(docker exec -i "$LOCAL_CONTAINER" psql -v ON_ERROR_STOP=1 -At "$CLOUD_DATABASE_URL" -c "select to_regclass('drizzle.__drizzle_migrations') is not null")"
if [ -n "$cloud_tables" ] && [ "$has_history" != "t" ]; then
  echo
  echo "REFUSING: that database already has tables, but none of Task App's migration history:"
  echo "  $(echo $cloud_tables)"
  echo "It looks like another app's database. Nothing was changed."
  echo "Use an empty database instead (for Supabase, a new project)."
  exit 1
fi

foreign=""
for table in $cloud_tables; do
  known=""
  for mine in $local_tables; do
    [ "$table" = "$mine" ] && known=1
  done
  [ -n "$known" ] || foreign="$foreign $table"
done
if [ -n "$foreign" ]; then
  echo
  echo "REFUSING: that database contains tables that are not part of Task App:"
  echo "  $foreign"
  echo "It looks like another app's database. Nothing was changed."
  echo "Use an empty database instead (for Supabase, a new project)."
  exit 1
fi

echo "This will REPLACE Task App's tables there with a copy of your local $LOCAL_DB database."
if [ "${CONFIRM:-}" != "replace" ]; then
  read -r -p "Type replace to continue: " answer
  [ "$answer" = "replace" ] || { echo "Aborted."; exit 1; }
fi

docker exec "$LOCAL_CONTAINER" pg_dump -U postgres -d "$LOCAL_DB" --clean --if-exists --no-owner --no-acl \
  | docker exec -i "$LOCAL_CONTAINER" psql -v ON_ERROR_STOP=1 -q -o /dev/null "$CLOUD_DATABASE_URL"

echo "Done. Restart the web service so it starts from the restored data."
