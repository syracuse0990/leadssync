# LeadsSync HTTP API

See the [account API](saas-api.md) for signup, recovery, the three roles, permissions, verification, workspace branding and suspension. The [Team endpoints](saas-api.md#team) cover member changes, invitations and approvals.

All routes are under `/api`. Use JSON and the camelCase [client types](../apps/web/src/types.ts). Use each project's ordered `statuses` array for task status IDs, which are opaque strings. Other IDs are UUIDs. Date-only fields use YYYY-MM-DD, and timestamps use RFC 3339. Project colors are hex RGB. Project keys are 2–6 uppercase letters and digits, starting with a letter.

Send `X-LeadsSync: 1` on mutations. Production validates the browser origin and uses an HttpOnly, Secure, SameSite=Lax session cookie. An unauthenticated workspace request returns 401. Errors use `{"error":"message"}` with an appropriate status code. Read the [limits](limits.md) before importing large projects.

| Method and path | Request | Success |
| --- | --- | --- |
| GET /health | None | 200 with `{"ok":true}` after a database check |
| POST /register | name, email, password and either workspaceName and kind or inviteToken | 204 and session cookie for immediate registration. Invitations requiring approval return 202 with `{"pending":true}` and no session. |
| POST /login | email, password | 204 and session cookie |
| POST /logout | Empty object | 204, revokes the session |
| GET /workspace | None | 200 Snapshot |
| PATCH /workspace | name | 204, owner only |
| GET /team | None | 200 with users, pending and invites scoped by role |
| POST /invites | Optional email, requireApproval and avatarColor | 200 with token. Verified owner only, single use, expires in seven days. |
| POST /projects | name, key, color, description | 200 Project |
| PUT /projects/{id} | name, key, color, description | 200 Project |
| DELETE /projects/{id} | None | 204, owner only |
| POST /tasks | TaskInput | 200 Task with project number and version |
| PUT /tasks/{id} | Full TaskInput plus version | 200 Task or 409 on a stale version |
| DELETE /tasks/{id} | None | 204 |
| POST /tasks/{id}/comments | text | 200 Comment |

A task may select the built-in cover `landscape`, `palette` or `pricing`. Omitting the cover on a full replacement or passing null clears it. If rank is omitted, creation appends a task and an edit preserves its position. Moving to another project assigns the next task number there. Task changes populate activity history. Deleting a project or task also removes its associated records.

The authenticated session supplies the workspace ID. Members can create projects, edit visible projects and manage their tasks. Owners can rename the workspace, issue invitations, delete projects and [manage access and default statuses](maintenance.md). See the [API service guide](../apps/api/README.md) for environment variables, tests and internals.
