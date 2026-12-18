# Using Dex

Open a module and choose **Module settings → Dex → Save changes**. You can assign a business analyst, developer and QA lead. Each module keeps its own settings. **Tasks** still provides the project’s enabled Board, List, Timeline and Calendar views. Existing tasks and links stay intact when switching methodologies.

## Planning dates

In **Requirements → Expected timeline**, choose **Set timeline**. You can start with just the target production release. Add the start date, UI sign-off and QA pass as you learn more. Dates can be the same day, and any dates you enter must follow that sequence. **Edit timeline** lets you move or clear dates until the production release is recorded. This keeps the current review link and approval intact.

Each request can have a **Priority** and a **Needed by** date. If someone needs a request before the planned release, use **View requests** on the warning to see which ones to discuss. Search by requester, title or evidence and sort by priority or earliest date. Changes to the requests themselves update the scope and close an open review. After sign-off, these fields are read-only.

Summary, UI & flow and Delivery show the next planned milestone when relevant. Select it to return to the timeline. Dates are reminders inside Dex. They never advance the workflow automatically or move task deadlines. The timeline shows when approval, QA and release were recorded alongside their planned dates. Returning a build to development resets the current QA result while keeping its history. Once shipped, request timing is compared with the recorded release day.

The public design review excludes planning dates and priorities. The internal documentation export includes them.

## From requirements to approval

1. In **Requirements**, add the stakeholder, department or person requesting the work. Record who to contact and what they need. Add each requirement against its requester, including the acceptance criteria, source notes and evidence files. You can paste, drop or select files.
2. In **UI & flow**, choose **Create design**. Describe the screens and process flow, then attach designs or include a prototype link. Each revision preserves its own design and feedback. Upload a copy of the screens if you need a fixed record of an externally hosted prototype.
3. Choose **Share for review**, select the intended reviewer and expiration, and copy the link. Only one link can be active for this module. Give it directly to the reviewer. Replacing or revoking it stops future access.
4. The reviewer can leave a comment, request changes or explicitly accept both the UI and its process flow. A change request requires a new revision. Updating the requirements also closes an outstanding review. Publishing a revision requires fresh approval.
5. Sign-off opens development. The approved link becomes read-only until it expires or is revoked. The team can publish a revision during development or QA, which returns the handoff to design review.

**Review link access** is based on possession of the link. The reviewer enters a name, and LeadsSync records the name, time and design revision. The name is self-reported. The intended stakeholder is recorded separately. The review includes the project, module and reviewer names, current design, shared files, prototype link and public feedback. It excludes private team comments, contact details, evidence, requirements, tasks and other revisions. Revocation cannot recall copies already downloaded.

## Delivery and documentation

The assigned developer submits a build to QA. The QA lead can pass it or send it back with a description of the issue. Repeat the cycle as needed. The Account Holder can perform either action. When a role is unassigned, a project member can take that step. These workflow responsibilities are separate from project access.

After QA passes, record the actual staging deployment and verification. If staging reveals an issue, QA can choose **Return to development** even after the staging deployment is recorded. The corrected build goes through QA and staging again. Record production deployment after release. These actions log the build, notes, actor and time supplied through the workflow. Deployment happens in your team's own release system.

In **User journey**, start with the approved flow or write a new guide. Include the user and goal, starting conditions, steps, exceptions, recovery and outcome. Save the guide before completing the module. **Export documentation** downloads a text document with the requirements, final design notes and flow, approval, delivery history and user journey. Keep the exported document inside your team.

**Default** keeps all tasks and hides Dex documentation. Switching to Default revokes outstanding review links. Switching back restores saved work. The local demo uses simulated approval and cannot create a public link.

## API

The base path is `/api`. See the [workspace API](api.md) for session and mutation headers. The [TypeScript contract](../apps/web/src/dex/types.ts) defines the fields for every command.

| Request | Behavior |
| --- | --- |
| GET /modules/{id}/dex | Read the current document, version and active review metadata. |
| POST /modules/{id}/dex | Send a DexAction with the current integer `version`. Returns the new `state`. Only the creation response for `share` includes a new token. |
| POST /modules/{id}/files?name=…&purpose=evidence | Send raw bytes with the file content type. Use `purpose=design` for design files. Returns attachment metadata. |
| GET /module-files/{id} | Read a private file. Add `?download=1` to force download. |
| GET /shared/ui/{token} | Read one public design revision. |
| POST /shared/ui/{token} | Send the design ID, author name, feedback text and kind `comment`, `changes` or `approve`. |
| GET /shared/ui/{token}/files/{id} | Read only a design file in that review. |

The `timeline` command replaces the module plan. Its `timeline` object accepts optional `startDate`, `designDate`, `qaDate` and `targetDate` in YYYY-MM-DD format. An empty object clears the plan. The `requirement` command accepts `neededBy` in the same format and `priority` as `high`, `normal` or `low`. Existing requests default to normal priority.

Use `fileIds` when saving a requirement or design. Files are scoped to a module and purpose. Unlinked uploads expire after 24 hours. A version conflict returns 409. Refresh the document and review intervening edits before retrying. Public tokens are stored as digests. A link lasts 1–8,760 hours and requires continued access for the issuing member.
