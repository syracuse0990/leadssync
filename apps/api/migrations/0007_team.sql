ALTER TABLE users ADD COLUMN avatar_color text CHECK (avatar_color ~ '^#[0-9A-Fa-f]{6}$');

-- Public directory identifiers are separate from the invitation secret and its digest.
ALTER TABLE invites
    ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    ADD COLUMN created_at timestamptz,
    ADD COLUMN email text CHECK (char_length(email) BETWEEN 3 AND 254),
    ADD COLUMN require_approval boolean NOT NULL DEFAULT false,
    ADD COLUMN avatar_color text CHECK (avatar_color ~ '^#[0-9A-Fa-f]{6}$');
UPDATE invites SET created_at = expires_at - interval '7 days';
ALTER TABLE invites ALTER COLUMN created_at SET DEFAULT now(), ALTER COLUMN created_at SET NOT NULL;

-- A request cannot sign in, receive a recovery token, or become an assignee until approved.
CREATE TABLE membership_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
    password_hash text NOT NULL,
    avatar_color text CHECK (avatar_color ~ '^#[0-9A-Fa-f]{6}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, email)
);
