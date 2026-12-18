# LeadsSync API

The Rust workspace builds one Axum service, `leadssync-api`. See the
[HTTP contract](../../docs/api.md), [SaaS account routes](../../docs/saas-api.md)
and [client types](../web/src/types.ts).
See [capacity and retention](../../docs/limits.md) for public deployment limits.

## Local development

Use Rust 1.94+ and a dedicated local PostgreSQL database with a role that owns
its schema. The binary runs its embedded SQLx migrations before accepting
traffic. Create new numbered migrations for schema changes. Editing a migration
that has already run breaks checksum verification.

Run these commands from the repository root in PowerShell. Replace the
example database URL with the credentials for your development database.

```powershell
$env:DATABASE_URL = 'postgresql://leadssync:password@127.0.0.1:5432/leadssync'
$env:COOKIE_SECURE = 'false'
cargo run --locked -p leadssync-api
```

Use a same-origin proxy for the web client. The backend listens on
`127.0.0.1:4178` by default. Set `BIND_ADDR` to change it.
`GET /api/health` also checks database connectivity.

For local attachment testing, set `LEADSSYNC_ATTACHMENT_DIR` to an
absolute path outside the web root before starting a debug build. Release
builds use private Wasabi storage. See the [file endpoints](../../docs/api.md#task-attachments).

## Deployment

- Keep the database local to the service. This build connects to Postgres
  through a local socket or loopback TCP without database TLS.
- Terminate HTTPS on the local proxy and pass `/api` through unchanged.
  Preserve `Origin`, append the direct client IP to `X-Forwarded-For` and
  leave cross-origin requests disabled. Set `APP_ORIGIN` to the exact
  browser origin, including the scheme and any non-default port, without
  a trailing slash.
- Keep `COOKIE_SECURE` at its default value of `true` for HTTPS.
  Sessions expire after 14 days or on logout. Owner-issued invite links
  expire in seven days. Send them privately and revoke unused links from
  Team. Supplying an email address restricts which address can register
  with a link. Email verification is a separate step after registration.
- An invite with `requireApproval` consumes the link when the applicant
  submits the form. Registration returns HTTP 202 without a session.
  The Account Holder can reject the request or approve it to create a
  member and start email verification. The member then signs in normally.
- Login, signup, administrator setup and email operations share a limit of
  20 attempts per minute per client IP
  within one process. A semaphore caps concurrent password operations at two.
  If you add replicas, enforce a shared limit at the ingress as well.
- The API uses at most six PostgreSQL connections per process. A workspace
  read uses one repeatable-read transaction. Large teams should plan to
  paginate task history and comments before increasing workspace volume.
- An unused initial setup URL includes a one-time 256-bit token. Set
  `ADMIN_SETUP_HASH` to the hex SHA-256 digest of the token's 64-character
  lowercase hex representation. The initial setup route is closed by
  default and becomes unusable once the first Super Admin exists. Use
  a dedicated address for this account. No existing user is promoted.
- Supply SMTP and object credentials through the service manager. Without
  email configured, public signup still works locally and forgot-password
  returns 503. When enabled, verification is required for attachment uploads,
  invitations, request approvals and workspace logo uploads.
- Allow 25 MiB request bodies for `POST /api/tasks/{id}/attachments`.
  The Wasabi credential needs GET, PUT and DELETE on private
  `workspaces/{workspaceId}/attachments/*` objects. Scope logo permissions
  separately. Back up file objects alongside database metadata.
- Monitor the `attachment_cleanup` queue. Pending uploads reserve their
  quota for five minutes before cleanup can claim them. Deleting a file
  immediately revokes API access. If object deletion fails, the worker
  retries after five minutes. Persistent failures retain quota and warrant
  checking the provider credentials, permissions and connectivity.
- Email dispatch is asynchronous. Up to 32 in-process jobs can be pending
  with two simultaneous deliveries. Each recipient can request one link per
  purpose per minute. Only the latest link for each purpose works. Jobs are
  transient across service restarts, so a user may need to request another
  link. See the [OWASP guidance on recovery](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
  for background on generic recovery responses and single-use links.

## Verification

```powershell
cargo fmt --all --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
```

For full integration testing point `DATABASE_URL` at an **isolated test
cluster** with a test administrator that can create and drop databases,
then run `cargo test --locked -- --include-ignored`. SQLx creates a temporary
database, applies the migrations and runs the HTTP router against it. Tests
cover registration, permissions, tenant boundaries, invite redemption,
task ordering, version conflicts, comments, deletion, upgrade compatibility,
administrator setup, suspension, recovery and session revocation. Attendance
tests exercise concurrent bookings, editing and dragging runs, cross-month
locks, holiday management and tenant selection. Maintenance tests cover
workflow copies, status ordering, project access and unauthorized moves
between projects. Team tests cover approval, revocation, project visibility
and removal safeguards. The tests use a private in-memory message sink
for email operations.

## Code map

| Module | Responsibility |
| --- | --- |
| `main.rs` | Process startup, routing, request policy and shutdown |
| `auth.rs` | Accounts, sessions, invite redemption, rate limiting and the authenticated user extractor |
| `accounts.rs` | Platform account directory and suspension history |
| `team.rs`, `team/` | Team directory, workload counts, member administration, invitations and approvals |
| `recovery.rs` | Email verification, recovery links and credential rotation |
| `delivery.rs` | Provider transport and email formatting |
| `branding.rs` | Workspace-specific image validation, re-encoding and storage |
| `attachments.rs`, `attachments/` | Private file transfers, media checks, byte ranges and cleanup |
| `columns.rs` | Project column definitions and typed task value validation |
| `workspace.rs` | Workspace settings and consistent reads across collections |
| `attendance.rs`, `attendance/` | Calendar access, shifts, month locks, schedule colors and Philippine holidays |
| `maintenance.rs` | Account Holder controls for default statuses and project access |
| `projects.rs` | Project visibility, workflow retrieval, metadata and owner-only deletion |
| `tasks.rs` | Task validation, nesting, numbering, ordering, revisions, comments and activity |
| `error.rs` | Shared field checks and HTTP error mapping |
| `limits.rs` | Transactional capacity checks and activity retention |
| `tests.rs`, `tests/` | HTTP policy and PostgreSQL integration tests |

The authenticated session determines the workspace for customer actions.
Super Admin must select an active customer workspace by passing
`?workspaceId=<uuid>` on every attendance request. Composite foreign keys
keep scheduled members within the selected workspace. Attendance writes
take the workspace lock before checking overlapping times and month locks.

Migration 0006 preserves each existing project's four status IDs. PostgreSQL
copies the workspace's ordered defaults whenever a project is created. Clearing
all defaults gives new projects the starter workflow with **For QA** before
**Done**. A composite foreign key requires the task's status to belong to
the destination project. Template changes leave older projects intact.

The Account Holder sees all projects. Each new project is initially visible
to all members. The owner can restrict a project to selected members or hide
it from everyone else. Each workspace read filters projects, tasks, comments
and activity together. Writers check the same permissions after acquiring the
workspace lock, including both ends of a task move.

A project row holds the next task number. Assigning a number,
writing a task and recording its activity share one transaction. Moving
to another project assigns a number in that project. Sorting uses numeric
`rank`, with the task number and ID as tie breakers. An edit must supply the
version originally read. A concurrent change returns HTTP 409 so the client
can reload before retrying.
