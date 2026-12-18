# LeadsSync v1 capacity and retention

These defaults bound the size of signed-in workspaces on the initial shared
server. The browser demo uses local storage for task data and IndexedDB
for files. Browser storage limits apply to both.
Each account belongs to a single workspace. The owner counts as a member.

| Scope | Limit | When reached |
| --- | ---: | --- |
| Server | 300 customer logins excluding the single Super Admin | New registrations stop. Existing accounts can still sign in. |
| Server | 100 customer workspaces | New workspace creation stops. Invited accounts can still register if capacity allows. |
| Workspace | 25 members, including suspended members | New invitations, registrations and approvals stop. Pending requests do not reserve seats. |
| Workspace | 32 unused, unexpired invitations and pending requests combined | Review a request or revoke an unused link in [Team](saas-api.md#team). Links expire after seven days. |
| Account | 64 active sessions | Sign out on another device or allow a session to expire after 14 days. |
| Workspace | 50 projects | Project creation stops. Existing projects remain editable. |
| Project | 30 custom columns | Remove an unused column before adding another. |
| Dropdown column | 1–50 unique choices | Update affected tasks before removing an option in use. |
| Workspace | 1,000 tasks | New task creation stops. Existing tasks remain editable. |
| Project | 1–100 modules | Names accept 1–80 characters. Only empty modules can be removed. |
| Module | 1,000 characters of description | Each Dex document supports up to 100 stakeholders, 300 requirements and 100 UI revisions within a 1 MiB document. Binary files are stored separately. |
| Dex | 12 files per requirement or revision | Files use the same size limits and workspace quota as task attachments. Draft files expire after 24 hours. |
| Design library | 50 design projects, 200 files and 64 MiB of documents and previews per workspace | Archives count toward all three limits. See [Design storage](design.md#limits-and-retention). |
| Design file | 4 MiB of Base64 content and a 48 KiB JPEG preview | The create and save endpoints accept JSON bodies of up to 5 MiB. |
| Design image | 10 MiB | PNG, JPEG, WebP or GIF. Uses the shared attachment quota. |
| Task | 12 task attachments | Comment images have their own limit. |
| Comment | 6 images, 25 MiB combined | PNG, JPEG, GIF, WebP or AVIF. Images count against workspace storage and file count. |
| Task | One public link, 1 to 8,760 hours | Creating another link invalidates the previous one. |
| Attachment | 1 byte to 25 MiB | Empty uploads return 422. Oversized uploads return 413. |
| Workspace | 512 MiB or 12,000 attachments | Uploads stop when either limit is reached. Cleanup must finish to release storage. |
| Workspace | 5,000 comments | New comments stop. Existing comments stay available. |
| Workspace | 8 MiB of task and comment content | Shorten the proposed content or reduce existing content before retrying. |
| Workspace | 5,000 recent activity entries | Each new entry replaces the oldest once the history is full. |
| Other HTTP requests | 256 KiB body | The API returns HTTP 413. |

The content limit counts UTF-8 bytes in task titles, descriptions, image notes, tags,
PostgreSQL's text representation of checklist JSON and nonempty custom
values, and comment text. Each subtask counts as one task. Nesting has
no separate depth limit.
Storage checks run inside the same database transaction as each write.
Exceeding a quota returns HTTP 409 with an explanation. The rejected
operation rolls back, including any allocated task number or invite redemption.
Only activity history rolls off automatically. User-initiated deletion of a
project or task also removes its related task records. A linked design
project becomes accessible only to the Account Holder. Expired sign-in sessions
and invitation tokens are cleaned up as new ones are issued.

Attachment storage is separate from the task content budget. The quota
includes in-flight uploads and objects awaiting cleanup. Each filename
must be 1–255 UTF-8 bytes, without path separators or control characters.
The API handles two simultaneous file transfers per process. Waiting more
than five seconds for a slot returns 429.

## Field limits

| Field | Maximum characters |
| --- | ---: |
| Workspace, project or member name | 80 |
| Design project or file name | 100 |
| Custom column name or dropdown option | 80 |
| Custom column value | 2,048, subject to type-specific validation |
| Email | 254 |
| Password | 128, with a minimum of 10 |
| Project key | 2–6 characters, starting with an uppercase letter and followed by uppercase letters or digits |
| Project description | 2,000 |
| Task title | 200 |
| Task description | 10,000 |
| Concern or Expected Output | 2,000 UTF-16 code units per field for each image |
| Tag | 40 |
| Checklist item text | 300, with up to 100 items per task |
| Checklist item ID | 64, unique within the task |
| Comment | 4,000 |

## Operations

Change [account, workspace and retention thresholds](../apps/api/src/limits.rs)
together with [the tests](../apps/api/src/tests.rs). Review database size, free disk,
backups and API response sizes before raising these limits. Each workspace
refresh currently loads the whole workspace. The content budget excludes
database overhead, indexes, write-ahead logs and backups. Monitor actual
disk usage separately.
