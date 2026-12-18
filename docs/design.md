# Design service

Design uses its own library and document endpoints. The [project management API](api.md) continues to provide the workspaces, accounts and project permissions. Opening the task board never requires downloading design files.

## Access

An active Account Holder or workspace member can use Design. Every request checks the workspace in the signed-in session. A file link does not grant access. The Super Admin role cannot open a customer's designs through these endpoints.

| Design project scope | Who can see and edit the contents |
| --- | --- |
| Entire workspace | All active members of the workspace, including the Account Holder |
| Linked to a work project | The Account Holder and members who currently have access to that work project |
| Linked work project later deleted | Only the Account Holder. The design project, files and images survive with `linkedProjectRemoved: true`. |

Choose the scope at creation. Renaming and archiving cannot change a project's scope. Access checks include catalog entries, previews, individual files, updates, version polling, images and cursor presence. The separate [Dex review link](dex.md) does not authorize opening a Design file.

## HTTP contract

All paths below are relative to `/api`. Use the session cookie, same-origin requests and `X-LeadsSync: 1` on every mutation. Send JSON with camelCase fields except for image uploads. Timestamps are RFC 3339 strings, IDs are UUIDs and version numbers are integers. Successful calls return 200 unless otherwise indicated. Responses carry `Cache-Control: no-store`.

The [TypeScript contract](../apps/web/src/design/types.ts) defines three response shapes.

| Type | Fields |
| --- | --- |
| `StudioProject` | `id`, `name`, `projectId` (work project ID or null), `linkedProjectRemoved`, `archived`, `updatedAt` |
| `FileInfo` | `id`, `designProjectId`, `name`, `archived`, `version`, `updatedAt`, `updatedBy` (display name), `thumbnail` |
| `StudioFile` | All `FileInfo` fields and `content` |

| Request | Body or query | Returns |
| --- | --- | --- |
| GET `/design` | None | `{projects: StudioProject[], files: FileInfo[]}`, including archives, newest updates first |
| POST `/design/projects` | `{name, projectId}`. Pass null for the entire workspace. | `StudioProject` |
| PATCH `/design/projects/{id}` | `{name, archived}` | `StudioProject` |
| POST `/design/files` | `{name, designProjectId, content, thumbnail}` | `StudioFile` at version 1 |
| GET `/design/files/{id}` | Optional `?since=VERSION` | `{"unchanged":true}` if the version matches, otherwise `StudioFile` |
| PATCH `/design/files/{id}` | `{name, archived, version}` | Updated `FileInfo` |
| PUT `/design/files/{id}` | `{version, content, thumbnail}` | Updated `FileInfo` |
| POST `/design/files/{id}/presence` | `{page, x, y}` | Array of other active cursors for this file |
| PUT `/design/files/{id}/mirror/{room}` | `{page, frame}` | Publish a screen for the current presenter |
| GET `/design/files/{id}/mirror/{room}` | None | `{screen: {page, frame} \| null}` |
| DELETE `/design/files/{id}/mirror/{room}` | None | Stop broadcasting |
| POST `/design/files/{id}/frame` | [Prompt, size and optional reference](design-ai.md#create-a-frame) | Editable frame draft with optional table and suggested navigation |
| POST `/design/files/{id}/images/generate` | [Sunburst generation request](design-ai.md#generate-a-png) | One PNG data URL for review |
| POST `/design/files/{id}/make` | [AI draft request](design-ai.md) | Validated interactive app definition |
| POST `/design/projects/{id}/images?name=FILENAME` | URL-encoded filename and raw image bytes with the matching content type | `{id}` |
| GET `/design/projects/{id}/images/{imageId}` | None | Private image bytes. A single valid byte range returns 206. |

Project and file names are trimmed, 1–100 characters each. Names may repeat. Only IDs establish identity. Archiving a project preserves each file's individual archive flag. A read of an active file in an archived project returns 409. Restore the project before editing any file inside it. To restore an archived item, send its existing name and `archived: false`. There is no permanent deletion or project reassignment endpoint.

## Presentation and app previews

Preview links use the existing design file route with `preview=mirror` or `preview=make` and a page ID. Every read, heartbeat and stop checks current file access. The room UUID identifies a broadcast and grants no additional permissions. Only the presenter can change or stop an active broadcast. The single API process keeps page and frame IDs in memory for 25 seconds after the last heartbeat, with limits of 12 active rooms per presenter and 4,096 overall. Use shared storage with atomic owner and expiry checks before running multiple API replicas.

Layer interactions and the page's device, start frame and optional Make app travel with the design. Each app definition is one JSON string in Loro, so edits to different definitions cannot combine into an invalid schema. Concurrent edits to the same definition use the document's conflict resolution. The builder detects incoming changes before saving and offers to load the new version. The player validates each definition again and holds test entries only in browser memory.

## Document updates

The [editor](../apps/web/src/design/document.ts) writes a Loro snapshot to `content` using standard padded Base64. The [API](../apps/api/src/design.rs) checks encoding and length and stores the decoded bytes. It treats the snapshot as opaque. Scene validation and merging run in the editor. The thumbnail must be an empty string or a Base64 JPEG data URL.

1. Fetch the current file and retain its version.
2. Poll with `?since=VERSION` to check for changes without loading the snapshot on every request.
3. Submit the most recent version with either file write. Successful metadata and content writes both increment the version. Use the returned version on the next mutation.
4. On a version conflict, fetch the latest file, merge concurrent document edits and retry with the new version. Keep the local draft until the server confirms the save. Resolve rename or archive conflicts against current metadata.
5. Stop retrying if access is revoked, the item is archived or the quota is full. The API returns an explanation in `{"error":"..."}`.

The workspace lock serializes writes and permission changes. PostgreSQL commits the current document, preview, editor, version and project update time together. An unchanged poll still checks access. The version counter does not provide a server-side revision browser.

## Cursor presence

Send a page UUID and two finite canvas coordinates in the range −1,000,000 to 1,000,000. The server checks permission to edit the file and takes the user ID and display name from the session. Each returned cursor has `{id, name, page, x, y}`. Display cursors only on their matching pages. Multiple tabs for one account share one cursor per file.

The [presence service](../apps/api/src/design/presence.rs) uses one Redis hash per workspace and file, with an eight-second lifetime for each cursor. A peer may remain visible briefly after disconnecting or losing access. Presence updates do not increment the document version. Document synchronization uses the file endpoints independently of Redis.

On Unix, provide a dedicated Redis instance on `/run/leadssync-presence/redis.sock`. Restrict the Unix socket and parent directory to the service accounts. Disable TCP access, snapshots and append-only persistence for this instance. The client sends a single RESP2 `EVAL` command with no authentication exchange. Its script uses `HSET`, `PEXPIRE`, `HGETALL` and `HDEL` on `cursors:{workspaceId}:{fileId}`. Keep this socket separate from other applications and check that the LeadsSync API service can reach it under its systemd sandbox.

Non-Unix systems, an unavailable socket, an invalid Redis response or a timeout after 200 ms yield an empty peer list. An empty array alone cannot distinguish a connection problem from a solo editing session. Verify a deployment with two distinct signed-in users editing the same file. Confirm both receive a peer, then stop one session's updates and confirm its cursor expires.

## Limits and retention

| Resource | Limit |
| --- | --- |
| Workspace | 50 design projects and 200 files in total, including archives |
| Workspace document storage | 64 MiB of decoded snapshots plus encoded thumbnails |
| File content | 4 MiB encoded, up to 3 MiB decoded |
| Thumbnail | 48 KiB for the complete data URL |
| File create and save | 5 MiB JSON request body |
| Project image | 10 MiB per PNG, JPEG, GIF or WebP |
| Combined attachment storage | [Workspace quota](limits.md) of 512 MiB or 12,000 objects, including task files, comment images, Dex files and pending cleanup |
| Other Design requests | 256 KiB request body |

The API returns 401 for a missing or invalid session, 403 for a prohibited action, 404 for an inaccessible or missing record, 409 for conflicts and quota limits, 413 for an oversized request and 422 for field validation errors.

When email verification is enabled, image uploads require a verified account. The service checks the declared media type against the file signature and rechecks authorization after storage accepts the upload. Images belong to their design project. Duplicating a file within that project can reuse the same image IDs. Removing a layer or archiving a file does not release an image, since other files and document history may still reference it. Deleting the workspace queues its objects for cleanup.

The [migration](../apps/api/migrations/0019_design.sql) requires PostgreSQL 15 or newer. Back up PostgreSQL and Wasabi together. PostgreSQL holds the project scope, document bytes, previews and image metadata. Wasabi holds private binary images under server-generated keys. A database dump alone cannot restore those images. The browser demo uses local storage and IndexedDB instead of these APIs.
