# LeadsSync architecture

## Current system

One repository holds two independently built applications. A single Rust service owns transactions, authentication and authorization. Keeping the project and task modules together makes membership checks, numbering and activity history transactional. PostgreSQL is the source of truth for signed-in workspaces.

```text
Browser
  React + TypeScript
    ProjectPage ─ Board / List / Timeline / Calendar
    Dashboard, Workspace (Attendance / Activity / Team / Maintenance), TaskEditor
    useWorkspace
      ├── browser storage for the demo
      └── same-origin JSON for authenticated work
             │
Apache HTTPS ─┴─ /api/ → Axum on 127.0.0.1:4178
                  │
                  SQLx → private PostgreSQL cluster
```

| Location | Responsibility |
| --- | --- |
| `apps/api/src` | Service startup, auth, quotas, project and task operations, consistent reads and errors |
| `apps/api/migrations` | Forward-only SQLx migrations tracked by checksum |
| `apps/web/src/App.tsx`, `routes.ts` | Browser history, session selection and workspace navigation |
| `apps/web/src/home` | Public homepage, product preview and roadmap |
| `apps/web/src/auth` | Signup, login, admin setup, verification and recovery screens |
| `apps/web/src/admin` | Platform account directory and access controls |
| `apps/web/src/team`, `apps/api/src/team.rs`, `apps/api/src/team/` | Team directory, scoped workload counts, invitations and membership review |
| `apps/web/src/account` | Verification prompts and workspace logo upload |
| `apps/web/src/workspace.ts` | Data refresh, writes, optimistic concurrency and isolated demo persistence |
| `apps/web/src/types.ts`, `api.ts` | Shared client types and same-origin request policy |
| `apps/web/src/ProjectPage.tsx`, `Board.tsx` | Filtering, sorting, view preferences, drag and drop |
| `apps/web/src/maintenance`, `workflow.ts` | Workspace name and logo, default statuses, project access and per-project completion rules |
| `apps/web/src/editor`, `attachments.ts` | Task form, parent picker, checklist, discussion and queued file changes |
| `apps/web/src/columns`, `hierarchy.ts` | Custom fields and grouping of nested task rows |
| `apps/web/src/views` | Dashboard, list, calendar, timeline and calendar-day arithmetic |
| `apps/web/e2e` | Browser regression tests against a local application |
| `deploy` | Dedicated systemd units, Apache host files, one-time bootstrap and operations |

### Browser routes

Apache serves the React entry point for the page paths listed in [the HTTPS virtual host](../deploy/leadssync-ssl.conf). React uses browser history for navigation and converts older links with URL fragments to clean paths. The API stays under `/api/`. See [account links](saas-api.md#account-links) for one-time tokens.

[Team](saas-api.md#team) opens at `/users` or `/demo/users` in the browser demo. The directory supports read-only access for Users, Super Admin and demo visitors. Only the Account Holder can manage members of their workspace.

### Data and consistency

- Sessions identify the user and workspace. The server derives tenant scope. Composite keys enforce same-workspace references for projects, assignees, comments and activities.
- Project creation copies the current default statuses. Each task references a status belonging to its project. A workspace snapshot reads only visible projects and their tasks, comments and activity in one transaction. Project access changes and project writes take the same workspace lock.
- A task number is allocated in a project transaction. Editing an existing task supplies the version that the editor opened. A conflicting change returns HTTP 409, leaving the draft open. Preserve any unsaved text before reopening the latest record.
- Task hierarchy and column writes share the workspace lock. Composite foreign keys keep parent and child in one project. A recursive ancestor check prevents cycles. The API validates task values against the project's column definitions and includes them in the content quota.
- Manual order uses a numeric rank. Cards are inserted between neighbors or at either end. A sorted view keeps the underlying manual order. Very frequent insertions at the same point can exhaust floating-point precision. Add a transactional rebalance if that pattern becomes common.
- After a successful write, the browser refreshes the workspace. Other visible clients poll every 20 seconds and refresh when the tab becomes visible. The initial scale limits are [documented](limits.md). Move to paginated history, incremental sync and an event stream before increasing them.
- The user interface treats due dates as calendar days. Timestamps use UTC. Personal preferences such as the last view and starred projects remain local to a browser. No password or session token is saved by the app in local storage.

## Account boundaries and providers

Customer accounts correspond to workspaces. Identity, status and permissions come from the server on every request. Suspension revokes existing sessions and token links for affected accounts. Session cookies are same-origin. A separate platform workspace and a partial unique index protect the single Super Admin. Registration, email verification and password recovery are described in the [account API](saas-api.md).

Production uses systemd credentials mounted at runtime. The Rust API invokes the host curl executable with fixed provider endpoints and no shell. Email bodies and file bytes travel on standard input. The SMTP connection requires STARTTLS and the object endpoint uses SigV4. Workspace logos are resized and re-encoded as a 160-pixel square, then decoded and encoded again on the server under a strict size limit.

PostgreSQL holds [task attachment](api.md#task-attachments) metadata. The API reads and writes private Wasabi objects using workspace and file IDs. Browsers receive file bytes through authenticated routes. The demo stores file bytes in IndexedDB on the current device.

An upload reserves space before the storage request. The API rechecks access and commits file metadata after upload. A durable PostgreSQL queue tracks interrupted uploads and files removed by deleting an attachment, task, project or workspace. The cleanup worker retries failed object deletions.

## Planned design editor

Keep design collaboration separate from task transactions. Introduce an editor app and a Rust crate for the WASM canvas engine only when editor development starts. Use project IDs to link design documents to work. Evaluate **yrs** and **Loro** on representative scene edits, concurrent moves, offline recovery, document size and export fidelity before selecting one.

Proposed storage responsibilities are PostgreSQL for document metadata, access rules and durable change records, Wasabi for large assets and compacted snapshots, and Redis for ephemeral presence and cross-process delivery. Authorize document operations against workspace membership. Keep object storage credentials on the server. Test replay and snapshot restoration before relying on compaction. The design editor and its sync infrastructure are still planned.
