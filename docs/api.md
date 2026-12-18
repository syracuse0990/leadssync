# LeadsSync HTTP API

See the [account API](saas-api.md) for signup, recovery, the three roles, permissions, verification, workspace branding and suspension. The [Team endpoints](saas-api.md#team) cover member changes, invitations and approvals.

All routes are under `/api`. Use JSON and the camelCase [client types](../apps/web/src/types.ts) except for binary uploads and downloads. Use each project's ordered `statuses` array for task status IDs, which are opaque strings. Other IDs are UUIDs. Date-only fields use YYYY-MM-DD, and timestamps use RFC 3339. Project colors are hex RGB. Project keys are 2–6 uppercase letters and digits, starting with a letter.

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
| POST /projects | name, key, color, description, optional views | 200 Project |
| PUT /projects/{id} | name, key, color, description, optional views | 200 Project |
| DELETE /projects/{id} | None | 204, owner only |
| POST /projects/{id}/modules | name, optional module settings | 200 ProjectModule |
| PUT /projects/{id}/modules/{moduleId} | name, optional module settings | 200 ProjectModule |
| DELETE /projects/{id}/modules/{moduleId} | None | 204, owner only |
| PUT /projects/{id}/star | starred (boolean) | 204 |
| PUT /projects/order | starred (boolean), ids (ordered project UUIDs) | 204 |
| PUT /projects/{id}/modules/order | ids (ordered module UUIDs) | 204 |
| POST /tasks | TaskInput | 200 Task with project number and version |
| PUT /tasks/{id} | Full TaskInput plus version | 200 Task or 409 on a stale version |
| DELETE /tasks/{id} | None | 204 |
| POST /tasks/{id}/comments | text | 200 Comment |
| POST /tasks/{id}/comment-images | Multipart form with optional `text` and repeated `images` | 200 Comment with ordered `attachments` |

A task may select the built-in cover `landscape`, `palette` or `pricing`. Omitting the cover on a full replacement or passing null clears it. If rank is omitted, creation appends a task and an edit preserves its position. Moving to another project assigns the next task number there. Task changes populate activity history. Deleting a project or task removes its task records. Linked design projects survive as Account Holder–only collections. See the [Design service](design.md) for library, document, image and presence endpoints.

The authenticated session supplies the workspace ID. Members can create projects, edit visible projects and manage their tasks. Owners can rename the workspace, issue invitations, delete projects and [manage access and default statuses](maintenance.md). See the [API service guide](../apps/api/README.md) for environment variables, tests and internals.

## Project modules

Each project returns `views`, a nonempty list of unique strings chosen from `Board`, `List`, `Timeline` and `Calendar`. The first entry is the default tab for that project's modules. Omitting the field on creation enables all four with Board first. Omitting it on update preserves the saved selection. For example, `"views": ["List", "Board"]` opens List by default and also offers Board. View settings control presentation only. They do not change project permissions.

Projects in the workspace snapshot include `slug` and an ordered array of `modules`. Each ProjectModule contains `{id,name,slug,description,methodology,analystId,developerId,qaId}`. The methodology is `default` or `dex`. Role fields reference active users with project access. Send null to clear an assignment. Omitted settings survive a rename. Project members can add and rename modules. The API capitalizes the first letter of a module name when saving it. Deleting a module with tasks or Dex documentation, or the last module, returns 409. New and migrated projects start with a General module. The [Dex API](dex.md#api) serves module documentation separately.

The workspace snapshot returns `projects` in shared order and `starredProjects` as the signed-in user's ordered list of visible starred project IDs. Display those projects first, followed by the remaining projects in shared order. A newly starred project goes to the front. Starring an already starred project keeps its position.

For project reordering, send all visible project IDs in the selected group exactly once. Use `starred: true` for personal star order and `starred: false` for the shared order of unstarred projects. Other positions stay fixed. For module reordering, send all module IDs from one project. Module order is shared. Empty or duplicate lists return 422. A different set of IDs returns 409 and the client should refresh the workspace.

PostgreSQL generates lowercase slugs from names. Collisions within a workspace for projects or a project for modules receive a numeric suffix such as `-2`. The web client uses the returned slugs for `/{projectSlug}/`, `/{projectSlug}/{moduleSlug}/` and `/{projectSlug}/{moduleSlug}/tasks/{taskId}`. These links require project access. A task's UUID stays the same if either name changes or the task moves.

## Task hierarchy

TaskInput includes `projectId`, `title`, `description`, `status`, `priority`, `tag` and a `checklist` of `{id,text,done}` entries. Optional fields include `assigneeId`, `startDate`, `dueDate`, `cover`, `rank`, `parentId` and `customValues`. Priority accepts `low`, `medium`, `high` or `urgent`.

Send `moduleId` from the selected project's modules. Omitting it defaults to the earliest-created remaining module on creation or a project move and preserves the existing module on edits within a project. Moving a task between modules in one project also moves its descendants and increments their versions. Send `parentId: null` to detach a subtask when moving it, or select a new parent in the destination module.

Tasks include a read-only `createdBy` user ID, or null for older tasks without a recorded creator. Set `parentId` to another task ID in the same module or null for a top-level task. Omitting it on PUT preserves the current parent. A task cannot become its own ancestor. Detach a task from its parent and children before moving it to another project. Deleting a parent promotes its direct children to the top level and increments their versions.

## Project columns

Anyone with access to a project can manage its `columns`. Each definition contains `name`, `type`, `options` (an array of dropdown choices, otherwise empty) and `required` (default false).

| Method and path | Request | Success |
| --- | --- | --- |
| POST `/projects/{id}/columns` | Definition | 200 with definition and ID |
| PUT `/projects/{id}/columns/{columnId}` | Replacement definition | 200 with definition and ID |
| DELETE `/projects/{id}/columns/{columnId}` | None | 204, clears saved values and increments affected task versions |

Send `customValues` as a JSON object keyed by column ID. All values are strings. Supported types are `text`, `number` (finite), `date` (YYYY-MM-DD), `dropdown` (exact option), `checkbox` (`"true"` or `"false"`), `link` (HTTP or HTTPS) and `email`. Values are trimmed and blanks discarded. Incompatible changes to a column with saved values return 409.

A supplied object replaces all custom values. Omission on same-project PUT preserves existing values. New tasks and tasks moving between projects must satisfy the destination's required columns. Existing tasks can keep a required field blank until it receives a value. When moving a task with values, supply the destination values explicitly.

## Public task links

Any verified customer with project access can manage the link for a task. Verification is required when email is enabled. Use the normal session and mutation headers for management.

| Method and path | Request | Success |
| --- | --- | --- |
| GET `/tasks/{id}/share` | None | 200 with `null` or `{expiresAt,includeAttachments,includeComments,views}` |
| POST `/tasks/{id}/share` | `{durationHours,includeAttachments,includeComments}` | 200 with settings and a new `token`. Replaces any existing link. |
| DELETE `/tasks/{id}/share` | None | 204, ends public access |
| GET or HEAD `/shared/{token}` | Public, no session | GET returns one read-only task and increments views. HEAD checks availability. |
| GET or HEAD `/shared/{token}/attachments/{id}` | Public, optional `?download=true` or single byte range | 200 or 206 for a permitted file |

Use an integer duration of 1 to 8,760 hours. The browser opens `/s/{token}`. Only the creation response contains the random token. Store or transfer that URL like a secret. Expired, revoked and inaccessible links return 404. Moving a task to a different project removes its link. Each public request checks the sharing member's current access.

The public response includes the task key, project name, saved description, checklist, status, priority, dates, tag, display names and link details. It excludes other tasks, private account identifiers, activity and custom fields. Both visibility flags default to off in the UI and are required in the request. Attachments include image notes. Comments include text and author names. Comment images require both flags. The options apply to future changes too.

## Comment images

Post one to six PNG, JPEG, WebP, GIF or AVIF files totaling up to 25 MiB. The server allows an additional 64 KiB of multipart overhead. A comment can contain images alone. The comment and its files become visible together after all uploads succeed. Reuse the signed-in attachment GET route for previews and downloads. Comment images stay separate from the task file list and cannot be deleted through its attachment route.

## Task attachments

Each task includes `attachments` with `{id,name,size,mimeType}` metadata. Size is in bytes. The following routes require a customer session with access to the task's project. Uploads require email verification when enabled.

| Method and path | Request | Success |
| --- | --- | --- |
| POST `/tasks/{id}/attachments?name=FILE` | URL-encoded filename, raw bytes, file Content-Type | 200 with attachment metadata |
| GET or HEAD `/attachments/{id}` | Optional `?download=true` or a single HTTP byte range | 200 or 206 for a range |
| DELETE `/attachments/{id}` | None | 204, removes metadata and queues object deletion |

The task form saves the task first, then applies queued removals and uploads individually. Retrying a failed transfer uses the saved task ID and skips completed operations. Only recognized image, audio and video signatures with matching media types are eligible for inline display. Other files download as binary. Invalid ranges return 416.

### Images in task descriptions

Keep `description` as plain text. After uploading images, send a versioned task update with `descriptionImages`, an array of up to 12 `{attachmentId, offset, concern, expectedOutput}` entries. Each ID must reference a distinct PNG, JPEG, WebP, GIF or AVIF attachment on this task. New tasks start with an empty array.

Each image has two optional plain-text fields, `concern` and `expectedOutput`. Each accepts up to 2,000 UTF-16 code units. Omitting a field retains the existing note for that attachment ID, even if its offset or order changes. Use an empty string to clear a note. The API returns empty strings for images without notes.

Measure each offset in UTF-16 code units from the start of the text, excluding images. For example, offset 2 in `📷 notes` places an image right after the emoji. Offsets must be in ascending order and cannot split a surrogate pair. Consecutive images can share an offset and appear in array order.

An explicit empty array clears the placements while retaining the attachments. If an update omits `descriptionImages`, the API preserves placements when the text is unchanged and clears them if the text changes. Deleting a referenced attachment also removes its placement and increments the task version.
