-- Evidence and design files share task object storage and its cleanup outbox.
-- A draft stays private to the uploader until recorded by a Dex command.
CREATE TABLE dex_files (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    module_id uuid NOT NULL,
    uploaded_by uuid,
    name text NOT NULL CHECK (octet_length(name) BETWEEN 1 AND 255),
    size integer NOT NULL CHECK (size BETWEEN 1 AND 26214400),
    mime_type text NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('evidence', 'design')),
    linked boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (workspace_id, project_id, module_id)
        REFERENCES project_modules (workspace_id, project_id, id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, uploaded_by)
        REFERENCES users (workspace_id, id) ON DELETE SET NULL (uploaded_by)
);

CREATE INDEX dex_files_module ON dex_files (workspace_id, module_id);
CREATE INDEX dex_draft_expiration ON dex_files (created_at) WHERE NOT linked;
CREATE TRIGGER queue_dex_cleanup AFTER DELETE ON dex_files
    FOR EACH ROW EXECUTE FUNCTION queue_attachment_cleanup();
