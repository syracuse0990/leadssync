CREATE TABLE task_attachments (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL,
    task_id uuid NOT NULL,
    name text NOT NULL CHECK (octet_length(name) BETWEEN 1 AND 255),
    size integer NOT NULL CHECK (size BETWEEN 1 AND 26214400),
    mime_type text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (workspace_id, task_id) REFERENCES tasks (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX task_attachments_task ON task_attachments (workspace_id, task_id, created_at);

-- This outbox must survive deletion of the task, project or whole workspace.
-- A pending upload starts here too, so even a crash after PUT cannot orphan it.
CREATE TABLE attachment_cleanup (
    id uuid PRIMARY KEY,
    workspace_id uuid NOT NULL,
    size integer NOT NULL,
    available_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0
);
CREATE INDEX attachment_cleanup_due ON attachment_cleanup (available_at);
CREATE INDEX attachment_cleanup_workspace ON attachment_cleanup (workspace_id);

CREATE FUNCTION queue_attachment_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO attachment_cleanup (id, workspace_id, size)
    VALUES (OLD.id, OLD.workspace_id, OLD.size);
    RETURN OLD;
END;
$$;
CREATE TRIGGER queue_attachment_cleanup AFTER DELETE ON task_attachments
    FOR EACH ROW EXECUTE FUNCTION queue_attachment_cleanup();
