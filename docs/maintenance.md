# Maintenance

Sign in as the Account Holder and open **Workspace → [Maintenance](https://rust.leadstasker.online/maintenance)**. The page uses `/maintenance`. The older `/default-statuses` address still works. The module follows Leadstasker revision `34aef75`. LeadsSync uses the customer workspace for the department and a project for each space.

## Default statuses

Use **Add status** to choose a name, color and completion rule. Select **Closes task** for any status that should count toward completion. Use the arrows to set the column order. Edit or remove a status with the buttons on its row.

Each new project copies the defaults at creation. Changes leave existing projects and their tasks intact. The four original stages are **To do**, **In progress**, **In review** and **Done**. Clearing the template restores the Leadstasker fallback for new projects, which adds **For QA** before **Done**.

The task editor starts in the first open status unless you add a task to a specific column. If every status closes tasks, the first status is used. The dashboard and deadlines use each project's completion rules.

## Manage spaces

Expand a project to search by member name or email. Select **All members** to share with current and future members. Clear that checkbox and choose individual members for a restricted project, or leave everyone unchecked for owner-only access. Select **Save access** to apply the change.

The Account Holder always has access. New projects start shared. Restricting a project hides its tasks, comments and activity from excluded members. Assigning a task does not grant access to the project. The server checks each request. Other open browsers update on their next refresh, normally within 20 seconds.

## Workspace

Use the **Workspace** tab to rename the workspace or upload a logo. Confirm your email before uploading. Manage invitations and member access in [Team](saas-api.md#team).

## HTTP interface

These routes require the Account Holder session. Send `X-LeadsSync: 1` on writes. Successful writes return HTTP 204. Reload `GET /api/maintenance` after a write.

| Method and path | Body or response |
| --- | --- |
| GET `/api/maintenance` | Ordered statuses, project access settings and active members for the signed-in workspace |
| POST `/api/default-statuses` | `{name, color, isClosed}` appends a status |
| PUT `/api/default-statuses/{id}` | `{name, color, isClosed}` replaces the current default |
| DELETE `/api/default-statuses/{id}` | Removes the default |
| POST `/api/default-statuses/reorder` | `{ids: string[]}` contains every current status ID once, in display order |
| PUT `/api/projects/{id}/access` | `{visibleToAll: boolean, memberIds: string[]}` replaces project visibility. Send an empty list when sharing with everyone. |
| PATCH `/api/workspace` | `{name}` changes the workspace name |
| PUT `/api/workspace/logo` | [PNG upload](saas-api.md#workspace-identity) replaces the workspace logo |

Status names are unique within a workspace, ignoring case, and contain 1–255 characters after trimming. Colors use `#rrggbb`. When writing a task, send the ID of a status from its destination project's `statuses` array.
