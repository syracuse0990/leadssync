# Operating LeadsSync

The active installation uses Ubuntu 24.04, Apache, systemd and the installed PostgreSQL 16 binaries. The project uses a separate database cluster. Check disk usage before deploying, backing up or raising capacity limits. The shared root filesystem was 93% occupied at installation.

## Inventory

| Component | Location |
| --- | --- |
| Public site | [rust.leadstasker.online](https://rust.leadstasker.online) |
| Release directories | `/opt/leadssync/releases/<release>` and the `/opt/leadssync/current` symlink |
| Apache configuration | `/etc/apache2/sites-available/leadssync-{http,ssl}.conf` |
| Browser assets | `/opt/leadssync/current/www` |
| Rust service | `leadssync-api.service`, user `leadssync`, HTTP on loopback port 4178 |
| PostgreSQL service | `leadssync-db.service`, user `leadssync-pg`, data in `/var/lib/leadssync-pg` |
| Database access | `/run/leadssync-pg`, socket 55438, database and role `leadssync` |
| TLS | Certbot webroot `/var/www/leadssync-acme` with renewal through the existing timer |
| Design cursors | `leadssync-presence.service`, Redis on `/run/leadssync-presence/redis.sock` |
| Logs | Journald for LeadsSync services, `/var/log/apache2/leadssync-*.log` for the site |

The private database uses [PostgreSQL peer authentication](https://www.postgresql.org/docs/16/auth-peer.html). The OS account identifies the database role. There is no database password in the repo. The database has no TCP listener. The service files cap CPU and memory. The frontend has no direct connection to PostgreSQL.

## SaaS release and first administrator

Release `20261218.3` introduced account types, the administrator console, email recovery and private workspace logos. Migration 0004 preserves the customer workspaces, assigns legacy ones the group type and defaults existing users to unverified. The pre-upgrade dump is root-only under `/opt/leadssync/backups`. It shares the production disk and is only a rollback aid.

The first administrator uses the private **Set up LeadsSync Super Admin** shortcut in the installing user's local LeadsSync folder. It contains a bearer token. Keep it private until claimed and discard it afterward. The API checks a SHA-256 digest and a platform-wide database uniqueness rule. A successful setup permanently closes this route while the administrator exists. Use a unique email, separate from any customer workspace. For subsequent access use [Log in](https://rust.leadstasker.online/login) or [Forgot password](https://rust.leadstasker.online/forgot).

If the unused link is lost or exposed, generate a fresh 32-byte secret on a trusted machine and encode it as 64 lowercase hex characters. Set `ADMIN_SETUP_HASH` in the server bootstrap file to the lowercase SHA-256 digest of that ASCII string. Set the shortcut target to `https://rust.leadstasker.online/setup?token=TOKEN`, replacing `TOKEN` with the new secret. Restart only the LeadsSync API. Once claimed, clear the hash in the service configuration by leaving an empty bootstrap file. Do not set the variable to an empty string.

### Runtime credentials

The API requires the existing system curl package with SMTP, TLS and AWS SigV4 support. Install the following files outside the repository under `/etc/leadssync`. The directory is mode 0700, owned by root, with mode 0600 files. The service reads the digest via EnvironmentFile and uses LoadCredential for the two netrc files. Allow private GET and PUT under the workspace object prefix. Attachment cleanup also needs DELETE on `workspaces/*/attachments/*`.

| File | Contents |
| --- | --- |
| `bootstrap.env` | The admin digest environment assignment, or an empty file after setup |
| `smtp.netrc` | One netrc machine entry for smtp.hostinger.com with the sender mailbox as login and its password |
| `wasabi.netrc` | One netrc machine entry for s3.ap-southeast-1.wasabisys.com with the access key as login and the secret as password |

The platform sends verification and recovery links using [Hostinger SMTP](https://www.hostinger.com/support/1575756-how-to-get-email-account-configuration-details-for-hostinger-email/) on port 587 with required STARTTLS. The private `leadssync` bucket uses Wasabi's [Singapore region](https://docs.wasabi.com/docs/service-urls-for-wasabis-storage-regions) and path-style requests. The browser cannot access the provider credentials. For rotation, update the protected files using a secure channel, restart only `leadssync-api`, verify access, and revoke old credentials. Avoid putting credentials in command arguments, browser variables or shared logs.

Email queueing is in memory. After a restart, users may need to request another link. Production monitoring should watch for delivery errors and disk usage. Before a wide rollout, configure encrypted off-host database backups, perform a restore drill and select a retention policy for branding objects. Back up Wasabi logos and attachments separately from PostgreSQL. Monitor the count and age of overdue `attachment_cleanup` jobs.

## Health checks on the server

```bash
systemctl is-active leadssync-db leadssync-api apache2
curl -fsS https://rust.leadstasker.online/api/health
journalctl -u leadssync-api -u leadssync-db --since '15 min ago' --no-pager
df -h /
du -sh /var/lib/leadssync-pg /opt/leadssync
runuser -u leadssync -- /usr/lib/postgresql/16/bin/psql \
  -h /run/leadssync-pg -p 55438 -d leadssync \
  -c 'SELECT version, success FROM _sqlx_migrations ORDER BY version'
```

## Updating the app

1. Check the migrations and make a verified database backup before schema changes. Run the checks in the [root README](../README.md). Build on a development machine or CI to avoid compiling on the shared host.
2. Stage a fresh release folder containing the Linux binary `leadssync-api` and `www/` with the contents of `apps/web/dist`. Upload to a unique path in `/opt/leadssync/releases`. Verify hashes. Keep release directories and files owned by root. Use 0755 for directories and the binary, 0644 for web assets. If unpacking a Windows archive, explicitly set modes.
3. Before switching to clean URLs, install the LeadsSync [HTTP](leadssync-http.conf) and [HTTPS](leadssync-ssl.conf) virtual host configurations. The HTTPS host serves `index.html` for the allowed browser paths. Both hosts use `%U` in `CustomLog` to omit query strings. Keep [account link](../docs/saas-api.md#account-links) tokens out of all logs, including upstream proxies. If the configuration changes, run `apache2ctl configtest` and gracefully reload Apache only after it passes.
4. Change the symlink atomically. Restart the API if its binary changed, then check migrations and `/api/health`. Open `/app`, `/maintenance`, `/attendance` and `/users` directly and refresh each page. Check `/demo/users` and `/demo/tasks/web-18` in a signed-out browser. Verify that a private `/app/tasks/{id}` link requires sign-in and returns to the task afterward. Keep Apache's request limit at 256 KiB except for task attachments (25 MiB) and comment images (25 MiB plus 64 KiB multipart overhead).
5. Apply both LeadsSync virtual host files for public links. Exclude `/s/` and `/api/shared/` paths from proxy, analytics and access logs. Test with a synthetic 64-character lowercase hex token. The page must load the unavailable-link screen with no indexing or referrer and the API must return 404. The token should be absent from the access log.
6. Migration 0013 needs PostgreSQL 13+ and UTF-8. Check that each existing task has a module in its project after migration. Install the updated LeadsSync HTTPS rewrite rules and test the overview `/demo/website-redesign/`, module `/demo/website-redesign/general/` and task `/demo/website-redesign/general/tasks/web-18` on refresh. The old demo task URL must resolve to the last path. Signed-in URLs omit the demo prefix. Keep reserved namespaces aligned with the migration and `apps/web/src/modules/slugs.ts`.

7. Migrations 0016–0018 add module settings, Dex documents, public reviews and evidence storage. Use PostgreSQL 15 or newer for column-specific foreign key actions. Existing modules start with Default. Apply the updated HTTPS site rule for `/s/ui/{token}` and the 25 MiB upload exception for `/api/modules/{id}/files`. Check an invalid synthetic review token loads the unavailable screen and that both the page and API URL are excluded from access logs. Keep the remaining request limits unchanged.

8. Migration 0019 adds [Design](../docs/design.md). On the build machine install the Rust target `wasm32-unknown-unknown` before building the frontend. Include the hashed WASM files. Update the LeadsSync HTTPS rules for `/app/design`, its demo and deep links, WebAssembly execution, 5 MiB file saves and 10 MiB design image uploads. Verify that `/demo/app/design` opens on a fresh load and `/api/design` requires authentication. Retain the other upload exceptions above.
9. For cursor presence, check that the Redis binaries are installed. Install [leadssync-presence.service](leadssync-presence.service) under `/etc/systemd/system`, then run `systemctl daemon-reload` and `systemctl enable --now leadssync-presence`. This dedicated ephemeral service has no TCP listener. Check `runuser -u leadssync -- redis-cli -s /run/leadssync-presence/redis.sock ping` returns PONG. Validate cursor visibility with two team members. Design edits sync independently of presence.

10. For [AI design, animation and image generation](../docs/design-ai.md), configure the provider files in the root-only directory `/etc/leadssync` with mode 0600. Use [design-ai.conf](design-ai.conf) as the template for `/etc/systemd/system/leadssync-api.service.d/design-ai.conf`. Keep only the configured providers. Run `systemctl daemon-reload` and restart LeadsSync's API. Confirm unauthenticated requests to `/api/design/ai` return 401. The LeadsSync HTTPS site allows 200 seconds on design file endpoints for Sunburst image generation. Check the vhost with `apache2ctl configtest` and gracefully reload Apache after changing it. Other API routes retain the 30-second timeout. No new migration is required.

The tested Windows cross-build uses the Rust-provided linker and a static musl target.

```powershell
rustup target add x86_64-unknown-linux-musl
$env:CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER = 'rust-lld'
$env:CARGO_TARGET_DIR = 'target/linux'
cargo build -p leadssync-api --release --target x86_64-unknown-linux-musl --locked
```

For an already uploaded release, set the shell variable `release` to the new directory name. Record the previous release for rollback.

```bash
set -eu
cd /opt/leadssync
previous=$(readlink current)
echo "Previous release $previous"
test -x "releases/$release/leadssync-api"
test -r "releases/$release/www/index.html"
ln -s "releases/$release" next
mv -T next current
systemctl restart leadssync-api
curl --retry 6 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:4178/api/health
curl -fsS https://rust.leadstasker.online/api/health
```

To roll back, repeat the symlink switch with a known good, complete release compatible with the migrated schema. Release `20261218.1` was for database bootstrapping only. The first complete release is `20261218.2`. Never roll back the database blindly. Restore a verified dump into a separate recovery cluster and inspect it before switching a live site.

## Backups

Off-host backups are pending storage configuration. To make a custom-format dump from the server, run the following command in a binary-safe shell on the **backup destination**. Use a protected, encrypted storage location. Validate with a test restore in a separate PostgreSQL instance. Treat the file as sensitive.

```bash
umask 077
ssh "${LEADSSYNC_HOST:?Set LEADSSYNC_HOST to the deployment SSH target}" 'runuser -u leadssync -- /usr/lib/postgresql/16/bin/pg_dump -Fc -h /run/leadssync-pg -p 55438 -d leadssync' > leadssync.dump
pg_restore --list leadssync.dump
```

## First installation only

The included scripts document the original setup. Do not rerun them to update an existing installation. They assume the same host layout and domain. Check DNS, ports, system accounts, Apache hosts, installed modules and the existing Certbot account first. Prepare all runtime credentials, then stage the release and symlink before running `bootstrap-db.sh`, then `enable-site.sh`. The latter uses [Certbot webroot](https://eff-certbot.readthedocs.io/en/stable/using.html#webroot) and enables just these two site files. The shared Apache process performs a [graceful reload](https://httpd.apache.org/docs/2.4/stopping.html#graceful).
