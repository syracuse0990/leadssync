# SaaS account HTTP API

Same-origin JSON under `/api`. Send `X-LeadsSync: 1` on mutations. A successful POST or PATCH below returns 204 unless stated otherwise. Errors retain the existing status and `{error:string}` convention. All timestamps are RFC3339, IDs are UUIDs, and tokens are 64 lowercase hex characters. The public role names map to the stored roles as follows.

| Label | Role |
| --- | --- |
| Super Admin | super_admin |
| Account Holder | owner |
| User | member |

## Session and onboarding

- POST /register accepts `{name,email,password,workspaceName,kind,inviteToken?}`. Kind is `company`, `group` or `individual`. A missing kind defaults to group for legacy clients. An invited user supplies only name, email, password and inviteToken. Never accept an elevated role via this route. Sets the session. Passwords must be 10–128 characters and names 1–80.
- POST /login accepts `{email,password}` and sets the session. Suspended users or workspaces cannot sign in. POST /logout revokes the current session.
- GET /workspace retains Snapshot, adds `workspace.kind`, `workspace.logoVersion:number`, `user.verified:boolean` and `user.verificationRequired:boolean`. Role is now one of the three above. Super Admin receives an isolated empty system workspace with kind individual and must be redirected to the administration console.
- POST /forgot-password accepts `{email}` and gives the same successful response regardless of account existence when email is configured. Resets expire in 30 minutes.
- POST /reset-password accepts `{token,password}` and ends all prior sessions. Prompt for login afterward.
- POST /verify-email accepts `{token}` and confirms email without creating a session. Verification links expire in 24 hours.
- POST /resend-verification accepts `{}` and requires an authenticated session. When verificationRequired is true and verified is false, invites and logo changes require verification.
- POST /admin/setup accepts `{token,name,email,password}` and sets the session for the first and only Super Admin. Requires the server's one-time bootstrap secret. Public registration cannot claim this role.

## Account links

Use `/reset?token=TOKEN`, `/verify?token=TOKEN`, `/invite?token=TOKEN` or `/setup?token=TOKEN` on the HTTPS site. The browser removes the query from the address bar on load and keeps the token in memory until the user leaves the page. After a refresh, reopen the original link. Older links with URL fragments still work.

The initial request includes the token. [Configure access logs](../deploy/README.md#updating-the-app) to omit query strings before issuing these links.

## Administrator and account holder

- GET /admin/accounts returns `{accounts:Account[],audit:Audit[]}` for Super Admin. Excludes the platform workspace. The newest 100 audit entries are included.
- GET /admin/accounts/{id}/users returns `{users:AccountUser[]}` for Super Admin.
- PATCH /admin/accounts/{id} accepts `{suspended:boolean}` for Super Admin. Disables or reenables the tenant.
- GET /members returns `{users:AccountUser[]}` for Account Holder, including suspended users.
- PATCH /members/{id} accepts `{suspended:boolean}` for Account Holder. Can only change member-role accounts within their own tenant. Re-enabling a user or workspace requires a new sign-in.

```ts
type Account = {
  id: string
  name: string
  kind: 'company' | 'group' | 'individual'
  ownerName: string
  ownerEmail: string
  userCount: number
  projectCount: number
  suspended: boolean
  createdAt: string
}
type AccountUser = {
  id: string
  name: string
  email: string
  role: 'owner' | 'member'
  verified: boolean
  suspended: boolean
  createdAt: string
}
type Audit = {
  id: string
  actorName: string
  accountName: string
  action: 'suspended' | 'reactivated'
  createdAt: string
}
```

The user count includes the owner. An individual's suspension state is independent of the workspace suspension state. A suspension revokes the affected sessions and recovery links. Suspending a workspace also revokes its invitation links. Reactivation restores access without restoring old sessions or links. Fetch the list again after changing status.

## Attendance

See [Attendance](attendance.md) for the calendar endpoints, access rules and examples of multi-day behavior. Super Admin selects a customer workspace specifically for attendance. Project data remains isolated.

## Workspace identity

- PUT /workspace/logo accepts a raw 160 × 160 RGB or RGBA 8-bit PNG up to 200 KiB. Requires an Account Holder. Include the custom request header and use `image/png` as the media type. The service re-encodes the image, saves it at a workspace-specific key and increments `workspace.logoVersion`.
- GET /workspace/logo returns image bytes to that tenant's authenticated members. Initial logo version zero indicates there is no custom logo. Private images are served through the API without exposing storage credentials or signed URLs.

## Delivery semantics

An accepted recovery request returns 204 even when the email does not identify an active user. Delivery is asynchronous. The service limits each mailbox to one link per purpose per minute. A new link replaces an older link of the same purpose. Password reset also marks the email verified, invalidates any remaining links and revokes all sessions for that user. If mail delivery is disabled, recovery and verification requests return 503.
