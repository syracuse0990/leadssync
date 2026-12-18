ALTER TABLE workspaces
    ADD COLUMN logo_version integer NOT NULL DEFAULT 0,
    ADD COLUMN kind text NOT NULL DEFAULT 'group' CHECK (kind IN ('company','group','individual')),
    ADD COLUMN suspended boolean NOT NULL DEFAULT false,
    ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

-- Existing customers keep their workspace, membership, login, and original signup date.
UPDATE workspaces w SET created_at = u.created_at
FROM users u WHERE u.workspace_id = w.id AND u.role = 'owner';

ALTER TABLE users
    DROP CONSTRAINT users_role_check,
    ADD CONSTRAINT users_role_check CHECK (role IN ('owner', 'member', 'super_admin')),
    ADD COLUMN suspended boolean NOT NULL DEFAULT false,
    ADD COLUMN verified boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX one_platform_admin ON users (role) WHERE role = 'super_admin';

-- Store only digests. At most one active link per purpose and user.
CREATE TABLE email_tokens (
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
    token_hash bytea NOT NULL UNIQUE,
    requested_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (user_id, purpose)
);

-- An audit record describes the tenant at the time of the action, even after a rename.
CREATE TABLE account_audit (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid NOT NULL,
    actor_name text NOT NULL,
    account_id uuid NOT NULL,
    account_name text NOT NULL,
    action text NOT NULL CHECK (action IN ('suspended','reactivated')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_audit_recent ON account_audit (created_at DESC, id DESC);
