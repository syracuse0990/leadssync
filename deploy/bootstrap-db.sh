#!/bin/bash
# One-time setup for the Ubuntu 24.04 host. Install the release under /opt/leadssync/current first.
set -euo pipefail
cd "$(dirname "$0")"
test -x /opt/leadssync/current/leadssync-api
test -x /usr/lib/postgresql/16/bin/postgres
for name in leadssync leadssync-pg; do
  if getent passwd "$name" || getent group "$name"; then echo "Account collision: $name"; exit 1; fi
done
for path in /var/lib/leadssync-pg /etc/systemd/system/leadssync-{api,db}.service /run/leadssync-pg; do
  if [ -e "$path" ]; then echo "Path in use: $path"; exit 1; fi
done
if ss -lntH | grep -qE ':(4178|55438) '; then echo "Port collision"; exit 1; fi
useradd --system --user-group --no-create-home --home-dir /var/lib/leadssync-pg --shell /usr/sbin/nologin leadssync-pg
useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin --groups leadssync-pg leadssync
install -d -m 0700 -o leadssync-pg -g leadssync-pg /var/lib/leadssync-pg
runuser -u leadssync-pg -- /usr/lib/postgresql/16/bin/initdb -D /var/lib/leadssync-pg --locale=C.UTF-8 --encoding=UTF8 --auth-local=peer --auth-host=reject --data-checksums
cat >> /var/lib/leadssync-pg/postgresql.conf <<'PG'
listen_addresses = ''
port = 55438
unix_socket_directories = '/run/leadssync-pg'
unix_socket_permissions = 0770
shared_buffers = '48MB'
work_mem = '2MB'
maintenance_work_mem = '24MB'
max_connections = 15
max_parallel_workers_per_gather = 0
max_wal_size = '128MB'
min_wal_size = '48MB'
jit = off
PG
install -m 0644 leadssync-{db,api}.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now leadssync-db.service
runuser -u leadssync-pg -- /usr/lib/postgresql/16/bin/psql -v ON_ERROR_STOP=1 -h /run/leadssync-pg -p 55438 -d postgres <<'SQL'
CREATE ROLE leadssync LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE leadssync OWNER leadssync;
SQL
systemctl enable --now leadssync-api.service
curl -fsS --retry 6 --retry-connrefused --retry-delay 1 http://127.0.0.1:4178/api/health
