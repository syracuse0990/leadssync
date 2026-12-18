# LeadsSync

[Open LeadsSync](https://rust.leadstasker.online) · [Workflow benchmark](docs/benchmark.md) · [Architecture](docs/architecture.md) · [HTTP API](docs/api.md) · [Accounts and authentication](docs/saas-api.md) · [Capacity and retention](docs/limits.md) · [Operations](deploy/README.md)

LeadsSync is a project workspace with a Rust API, PostgreSQL storage and a responsive React client. It includes a Kanban board, inline list editing, timeline, calendar, dashboard, activity feed and a [team attendance calendar](docs/attendance.md).

## Try it

The [homepage](https://rust.leadstasker.online) offers an [interactive demo](https://rust.leadstasker.online/demo) and a [two-step signup](https://rust.leadstasker.online/signup). Changes to the demo remain in the current browser. Signup starts an empty workspace for an individual, group or company.

1. Sign up with your name, email and password. Choose the account type and workspace name.
2. Choose **New project** and add tasks. Confirm your email before sending invitations or uploading files and logos.
3. Expand **Workspace** and open [Team](https://rust.leadstasker.online/users) to find people and review workloads. Account Holders can select **Invite members**, optionally restrict a link to an email address and choose **Require approval**. Share the single-use link privately within seven days.
4. Under **Workspace**, choose **Activity** for recent changes or [Attendance](https://rust.leadstasker.online/attendance) to view or plot shifts. The sidebar remembers your preference per user.
5. In **Workspace → [Design](https://rust.leadstasker.online/app/design)**, draw screens, [connect a prototype and mirror it on a phone](docs/design-guide.md#prototype-and-present), or use [Make](docs/design-guide.md#build-an-interactive-app-with-make) to turn a prompt or frame into a working tracker, form or calculator. Press **Shift I** to [create an AI frame](docs/design-guide.md#create-a-frame-with-ai) from a prompt and a reference on your canvas. Press **Shift P** for [17 built-in plugins](docs/design-guide.md#built-in-plugins) including wireframes, OpenAI image generation and motion export. Try the [browser demo](https://rust.leadstasker.online/demo/app/design) or read the [Design guide](docs/design-guide.md).
5. Account Holders can open [Workspace → Maintenance](https://rust.leadstasker.online/maintenance) to [set default statuses, manage project access or update the workspace name and logo](docs/maintenance.md).
6. Returning users can [open their workspace](https://rust.leadstasker.online/app), [log in](https://rust.leadstasker.online/login) or [request a reset](https://rust.leadstasker.online/forgot).

### Roles

| Role | What it controls |
| --- | --- |
| Super Admin | Reads the directory and workload counts across customer workspaces. Manages workspace suspension and attendance, reviews registrations and sees the access audit log. Customer task content and discussions stay private. |
| Account Holder | Manages the workspace's members, branding, default statuses, project access, shifts, holidays and monthly locks. Can create and delete projects. |
| User | Joins by invitation. Browses the team directory with counts limited to visible projects. Works on projects and tasks, sees the team calendar and manages their own schedule. |

Only the Account Holder sees **Pending** and **Invites** in [Team](docs/saas-api.md#team). Approve or reject requests in **Pending**. Applicants can sign in after approval. Revoke unused links in **Invites**. Each registered email belongs to one workspace.

**First Super Admin** uses a private one-time setup link. On the installation computer, open `%LOCALAPPDATA%\LeadsSync\Set up LeadsSync Super Admin.url`. Pick a dedicated email address that has not already been registered. Regular signup always creates a customer account. See [operations](deploy/README.md) for recovery and credential handling.

### Projects and modules

Each module has a **Summary** with its own task progress, deadlines and workload. Open **Module settings** from the module header or use the menu beside its sidebar link. Give the module a description and select a methodology. **Default** keeps the project's task views. **Dex** adds requirements, design review, delivery and user journey documentation. A single project can use both methodologies in different modules.

See [Using Dex](docs/dex.md) for reviewer access, revisions and what each handoff records.

Select a project name to open its overview. Choose a task count to list the matching work, or open a module to see its tasks and subtasks. **People** includes anyone who has an assignment, created a task or commented on one. Filter by module and expand a person to see the tasks behind those numbers. Completed and overdue counts in each person's row refer to assigned work. An open task becomes overdue the day after its due date in the viewer's local calendar.

Use the chevron beside a project to expand or collapse it. Choose **+** on the project row to add a module, or use the menu beside a module to rename it. Account Holders can remove empty modules while keeping at least one per project.

Use **Project settings** to edit the name, key, description and color. Choose which of Board, List, Timeline and Calendar to offer in this project's modules and set the default. At least one view stays enabled. The browser remembers the last selected tab for that project until the view configuration changes. Hiding a view keeps its tasks and data intact.

Drag a project name to reorder projects or a module name to reorder modules within its project. On a touchscreen, drag the colored project initial or the dot beside a module. With the keyboard, focus a name and press **Alt+↑** or **Alt+↓**. The team shares this order. New items appear last. When you create or rename a module, LeadsSync capitalizes the first letter and preserves the rest of the name.

Select the star beside a project to put it first in your list. You can reorder starred projects among themselves. Your stars and their order follow your account across devices. Removing a star returns the project to its position in the shared order.

Each project starts with **General**, including projects created before modules were added. The Board, List, Timeline and Calendar show the selected module. Statuses, columns, project access and task numbering apply across its modules. Changing **Module** in a task moves its subtasks with it. Moving a subtask to a different module detaches it from its former parent.

LeadsSync generates a URL from the names. The **Digisaka Mobile** overview opens at `/digisaka-mobile/` and its **Login Page** module opens at `/digisaka-mobile/login-page/`. A task opens at `/digisaka-mobile/login-page/tasks/{id}`. After renaming a project or module, copy the updated project and module links. Task links continue to resolve by ID, including older `/app/tasks/{id}` links. Demo URLs use the `/demo/` prefix.

### Working with tasks

Use **Ctrl K** or **⌘ K** to find a project, module or task. Press **C** inside a module to add a task. In **Board**, drag a card or use its actions menu. Choose **Manual order** to rank cards.

- **New task** opens a wide dialog. Select an existing task to open its own page. Use **Copy link** to share the URL with people who have project access. The browser Back button returns to your previous view. The demo uses browser-local data, so links to tasks you create in the demo work only in that browser.
- In a signed-in workspace, open a task and choose **Share** to give anyone with the link read-only access. Select a duration from one hour to one year. The default is seven days. Visitors see the saved task and future changes when they refresh. The project name and the names shown on the task are visible.
- **Include attachments** shares all task files, inline screenshots and their notes. **Include comments** shares discussion text and author names. Both start off. Turn on both to share comment images. Copy the URL before leaving the task. **Replace link** disables the previous URL and **Revoke link** ends access. Visitors can keep anything they already downloaded.
- In **Comments**, paste screenshots, drop images or use the image button. Preview or remove them before posting, with or without text. Each comment accepts up to six images totaling 25 MiB. Use Ctrl+Enter or Command+Enter to post.
- **List** groups top-level tasks by status. Expand a row to see its subtasks. Each subtask keeps its own status, assignee, priority and due date. Edit these fields inline and check **Created by** for the author. Select multiple rows to change their status or assignee together.
- Drag a row onto another task to nest it. Drop it on a status header to make it a top-level task in that status. In the task form, use **Parent** to choose a task in the same module or select **Top-level task**. Deleting a parent promotes its direct children.
- Choose **Add column** to track project-specific details such as a budget, review date or approval status. Pick a field type, preview it and decide whether new tasks require a value. Edit values in the list or task form. Select a column heading to edit its definition. Removing a column deletes its saved values.
- In **Description**, paste screenshots at the cursor, drop in images or choose **Insert image**. Each image has its own optional **Concern** and **Expected Output**. Click the image to enlarge it. Type general notes above, between or below images. Search finds text in both the description and the image notes.
- Erasing a newly pasted image before saving cancels its upload. Erasing a previously saved image removes its notes and leaves the file attached. Use **Remove file** to remove it from both places.
- Choose **Attach files**, paste files or drop them into the form to add other attachments. File additions and removals wait until you choose **Create task** or **Save changes**. If a transfer fails, the task stays saved. Keep the form open and save again to retry the remaining changes.

Each task can hold 12 files of up to 25 MiB each, excluding comment images. The demo stores files in IndexedDB in this browser. Signed-in workspaces use private Wasabi storage. File access follows project visibility and any active public link settings. See the [API](docs/api.md#task-attachments) and [storage limits](docs/limits.md).

## Local development

Use Node.js 24, npm, stable Rust 1.94 or later and a dedicated PostgreSQL 16+ database. The examples below use PowerShell. The app runs on Vite and Axum, independent of the local WAMP installation. The repository's root .htaccess denies direct access through Apache when overrides are enabled. Serve only the compiled web assets in production.

1. Create a local database and role using your own PostgreSQL administrator. The following example connects to the default local PostgreSQL port and prompts for passwords.

```powershell
$pg = 'C:\Program Files\PostgreSQL\18\bin'
& "$pg\createuser.exe" -U postgres --pwprompt leadssync_dev
& "$pg\createdb.exe" -U postgres --owner=leadssync_dev leadssync_dev
```

2. In the project root, set the development connection URL with the new role's URL-encoded password. Use HTTP cookies only for local development. The binary runs the embedded migrations on startup.

```powershell
$env:DATABASE_URL = 'postgresql://leadssync_dev:REPLACE_ME@127.0.0.1:5432/leadssync_dev'
$env:COOKIE_SECURE = 'false'
$env:LEADSSYNC_ATTACHMENT_DIR = Join-Path $env:LOCALAPPDATA 'LeadsSync\dev-attachments'
cargo run --locked -p leadssync-api
```

3. In a second terminal, install the Rust WebAssembly target once, then start Vite. The web dev, test and build scripts compile the canvas geometry automatically. Open [the local site](http://127.0.0.1:5173). Vite proxies requests under `/api` to the API on port 4178.

```powershell
rustup target add wasm32-unknown-unknown
Set-Location apps/web
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

## Verification

From the repository root, run the Rust checks. The [API guide](apps/api/README.md) explains how to run the full PostgreSQL integration suite with an isolated test cluster.

```powershell
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

Run the frontend checks from `apps/web`. Playwright uses installed Chrome and creates test accounts. Point the local app at a disposable development database. The browser suite refuses remote targets.

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run e2e -- --workers=1
```

The Super Admin browser test requires a fresh disposable local database. Generate a random 32-byte value encoded as 64 lowercase hex digits. Supply its SHA-256 digest as `ADMIN_SETUP_HASH` in the local API process and the raw hex string as `TEST_SETUP_TOKEN` only to the browser test process. Never reuse the live setup link for testing. Local registration works with SMTP disabled. The Rust tests use a private delivery sink for reset and verification links.

The deployment serves the built files under `apps/web/dist` and the Linux Rust binary. No source trees, local credentials, test databases or JavaScript development servers are required on the host.

## Homepage tour

The homepage plays a silent 38.5-second tour with a chapter for the board and one for each roadmap item. The roadmap scenes are visual concepts. The shipped Attendance calendar supports shift planning, while meeting conflict detection remains a preview. The **Try views** control opens the interactive project preview. The **Explore demo** button opens the full demo.

The two MP4s and poster in `apps/web/public` are checked in. The normal build needs no video tools. To change the scenes, edit `apps/web/src/home/tour` and the shared chapter definitions in `apps/web/src/home/chapters.ts`. From `apps/web`, with Chrome installed and FFmpeg with libx264 on the PATH, run the following commands after installing the web dependencies.

```powershell
npm.cmd run render:tour
npm.cmd run build
```

The renderer uses a local Vite page and three headless Chrome tabs to capture frames from the fictional workspace. It never signs in to a workspace or contacts the production API. It encodes a 1890 × 960 desktop video, a 1008 × 512 phone video and a WebP poster. Both videos include chapter markers and use 30 frames per second. The rendering page and animation code stay out of the production bundle.

## Deferred integrations

Meetings, meeting conflict detection, external activity capture, AI assistance and visual user journey mapping remain on the roadmap. The built-in task covers are bundled SVGs. See [asset credits](docs/assets.md) and [architecture notes](docs/architecture.md).
