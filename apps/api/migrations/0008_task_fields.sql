CREATE TABLE project_columns (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
    type text NOT NULL CHECK (type IN ('text', 'number', 'date', 'dropdown', 'checkbox', 'link', 'email')),
    options text[] NOT NULL DEFAULT '{}',
    required boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (CASE WHEN type = 'dropdown' THEN cardinality(options) BETWEEN 1 AND 50
                ELSE cardinality(options) = 0 END),
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX project_column_names ON project_columns (workspace_id, project_id, lower(name));

ALTER TABLE tasks
    ADD COLUMN custom_values jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(custom_values) = 'object'),
    ADD COLUMN parent_id uuid CHECK (id <> parent_id),
    ADD COLUMN created_by uuid,
    ADD UNIQUE (workspace_id, project_id, id),
    ADD FOREIGN KEY (workspace_id, project_id, parent_id) REFERENCES tasks(workspace_id, project_id, id),
    ADD FOREIGN KEY (workspace_id, created_by) REFERENCES users(workspace_id, id);
CREATE INDEX tasks_children ON tasks (workspace_id, project_id, parent_id) WHERE parent_id IS NOT NULL;

-- The original API wrote both timestamps with now() in the same transaction.
-- Leave creators unknown if their event has rolled off the activity feed.
UPDATE tasks t SET created_by = a.author_id
FROM activities a
WHERE a.workspace_id = t.workspace_id AND a.task_id = t.id
  AND a.text = 'created the task' AND a.created_at = t.created_at;

-- Preserve the existing quota for tasks without custom values.
ALTER TABLE tasks DROP COLUMN content_bytes;
ALTER TABLE tasks ADD COLUMN content_bytes integer GENERATED ALWAYS AS (
    octet_length(title) + octet_length(description) + octet_length(tag)
    + octet_length(checklist::text)
    + CASE WHEN custom_values = '{}'::jsonb THEN 0 ELSE octet_length(custom_values::text) END
) STORED;
