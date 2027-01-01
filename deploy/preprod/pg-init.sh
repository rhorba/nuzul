#!/bin/sh
# First start only (empty volume): the app role owns the database but is not a superuser, like ../platform/postgres.yaml.
set -eu
psql -v ON_ERROR_STOP=1 -v pw="$NUZUL_DB_PASSWORD" -U postgres -d nuzul <<'SQL'
CREATE ROLE nuzul LOGIN PASSWORD :'pw';
ALTER DATABASE nuzul OWNER TO nuzul;
CREATE SCHEMA partman;
CREATE EXTENSION pg_partman SCHEMA partman;
GRANT ALL ON SCHEMA partman TO nuzul;
GRANT ALL ON ALL TABLES IN SCHEMA partman TO nuzul;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA partman TO nuzul;
GRANT EXECUTE ON ALL PROCEDURES IN SCHEMA partman TO nuzul;
SQL
