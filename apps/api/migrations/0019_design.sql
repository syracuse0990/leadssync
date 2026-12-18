-- A workspace collection is shared by its members. A project-linked collection
-- must never silently become workspace-wide when the work project is deleted.
CREATE TABLE design_projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    project_id uuid,
    was_linked boolean NOT NULL,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    archived boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (project_id IS NULL OR was_linked),
    FOREIGN KEY (workspace_id, project_id)
        REFERENCES projects (workspace_id, id) ON DELETE SET NULL (project_id),
    UNIQUE (workspace_id, id)
);
CREATE INDEX design_projects_link ON design_projects (workspace_id, project_id);

-- The browser owns the document format. Store its compact binary snapshot
-- separately from the preview, which is safe to list without opening the file.
CREATE TABLE design_files (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    design_project_id uuid NOT NULL,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    archived boolean NOT NULL DEFAULT false,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 3145728),
    thumbnail text NOT NULL CHECK (octet_length(thumbnail) <= 49152),
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid,
    FOREIGN KEY (workspace_id, design_project_id)
        REFERENCES design_projects (workspace_id, id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, updated_by)
        REFERENCES users (workspace_id, id) ON DELETE SET NULL (updated_by)
);
CREATE INDEX design_files_project ON design_files (workspace_id, design_project_id);

CREATE VIEW design_file_info AS
    SELECT f.workspace_id, f.id, f.design_project_id, f.name, f.archived, f.version,
        f.updated_at, coalesce(u.name, 'Former member') AS updated_by, f.thumbnail
    FROM design_files f LEFT JOIN users u ON u.workspace_id = f.workspace_id AND u.id = f.updated_by;

-- Images belong to the design project so files can be duplicated within it.
-- Reuse the private object store and cleanup outbox used by task attachments.
CREATE TABLE design_images (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL,
    design_project_id uuid NOT NULL,
    name text NOT NULL CHECK (octet_length(name) BETWEEN 1 AND 255),
    size integer NOT NULL CHECK (size BETWEEN 1 AND 10485760),
    mime_type text NOT NULL CHECK (mime_type IN ('image/png','image/jpeg','image/gif','image/webp')),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (workspace_id, design_project_id)
        REFERENCES design_projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX design_images_project ON design_images (workspace_id, design_project_id);
CREATE TRIGGER queue_design_cleanup AFTER DELETE ON design_images
    FOR EACH ROW EXECUTE FUNCTION queue_attachment_cleanup();
