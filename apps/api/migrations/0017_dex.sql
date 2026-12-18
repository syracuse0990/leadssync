-- Each module has a versioned, bounded workflow. Reviews and internal edits
-- mutate it under the same workspace lock. No token is stored in the document.
CREATE TABLE dex_documents (
    module_id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    version integer NOT NULL CHECK (version > 0),
    body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object'),
    UNIQUE (workspace_id, project_id, module_id),
    FOREIGN KEY (workspace_id, project_id, module_id)
        REFERENCES project_modules (workspace_id, project_id, id) ON DELETE CASCADE
);

-- A single review URL is bound to exactly one revision and one reviewer.
-- The file whitelist excludes private evidence and earlier revisions.
CREATE TABLE dex_shares (
    module_id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    design_id uuid NOT NULL,
    stakeholder_id uuid NOT NULL,
    created_by uuid NOT NULL,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    file_ids uuid[] NOT NULL,
    expires_at timestamptz NOT NULL,
    FOREIGN KEY (workspace_id, project_id, module_id)
        REFERENCES dex_documents (workspace_id, project_id, module_id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, created_by)
        REFERENCES users (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX dex_shares_creator ON dex_shares (workspace_id, created_by);

-- A round trip to the default methodology must never revive a review URL.
CREATE FUNCTION change_dex_methodology() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM dex_shares WHERE module_id = OLD.id;
    UPDATE dex_documents SET version = version + 1 WHERE module_id = OLD.id;
    RETURN NEW;
END;
$$;
CREATE TRIGGER change_dex_methodology AFTER UPDATE OF methodology ON project_modules
    FOR EACH ROW WHEN (OLD.methodology IS DISTINCT FROM NEW.methodology)
    EXECUTE FUNCTION change_dex_methodology();

-- Check the issuer's current access on every read, feedback and file request.
CREATE VIEW active_dex_shares AS
SELECT s.*, u.verified AS creator_verified, p.name AS project_name, pm.name AS module_name
FROM dex_shares s
JOIN workspaces w ON w.id = s.workspace_id
JOIN users u ON u.workspace_id = s.workspace_id AND u.id = s.created_by
JOIN projects p ON p.workspace_id = s.workspace_id AND p.id = s.project_id
JOIN project_modules pm ON pm.workspace_id = s.workspace_id AND pm.project_id = s.project_id
                      AND pm.id = s.module_id
WHERE s.expires_at > clock_timestamp() AND pm.methodology = 'dex'
  AND NOT w.suspended AND NOT u.suspended
  AND (u.role = 'owner' OR (u.role = 'member' AND (p.visible_to_all OR EXISTS (
      SELECT 1 FROM project_members m WHERE m.workspace_id = p.workspace_id
      AND m.project_id = p.id AND m.user_id = u.id
  ))));
