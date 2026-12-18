-- Replace a task's one capability in place. The plaintext token is returned
-- only once, and never stored with the task or in the activity feed.
CREATE TABLE task_shares (
    task_id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    created_by uuid NOT NULL,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    expires_at timestamptz NOT NULL,
    include_attachments boolean NOT NULL,
    include_comments boolean NOT NULL,
    views bigint NOT NULL DEFAULT 0 CHECK (views >= 0),
    FOREIGN KEY (workspace_id, project_id, task_id)
        REFERENCES tasks (workspace_id, project_id, id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, created_by)
        REFERENCES users (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX task_shares_creator ON task_shares (workspace_id, created_by);

-- Moving back to the original project must not resurrect a public link.
CREATE FUNCTION revoke_moved_task_share() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM task_shares WHERE task_id = OLD.id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER revoke_moved_task_share BEFORE UPDATE OF project_id ON tasks
    FOR EACH ROW WHEN (OLD.project_id IS DISTINCT FROM NEW.project_id)
    EXECUTE FUNCTION revoke_moved_task_share();

-- Use the same project access rule as projects::visible_ids on every public
-- read, including file requests. Verification depends on the server's mail mode.
CREATE VIEW active_task_shares AS
SELECT s.*, u.name AS shared_by, u.verified AS creator_verified
FROM task_shares s
JOIN workspaces w ON w.id = s.workspace_id
JOIN users u ON u.workspace_id = s.workspace_id AND u.id = s.created_by
JOIN projects p ON p.workspace_id = s.workspace_id AND p.id = s.project_id
WHERE s.expires_at > now() AND NOT w.suspended AND NOT u.suspended
  AND (u.role = 'owner' OR (u.role = 'member' AND (p.visible_to_all OR EXISTS (
      SELECT 1 FROM project_members m WHERE m.workspace_id = p.workspace_id
      AND m.project_id = p.id AND m.user_id = u.id
  ))));
