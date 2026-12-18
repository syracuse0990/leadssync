-- The database owns slugs so imports, the upgrade and normal writes agree.
-- Keep the demo's slug generation in sync with these rules. NFKD separates
-- most Latin accents without requiring extensions on the shared host.
CREATE FUNCTION slug_base(label text, fallback text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
    WITH plain AS (
        SELECT regexp_replace(normalize(label, NFKD) COLLATE "C", U&'[\0300-\036F]', '', 'g') AS value
    ), words AS (
        SELECT lower(regexp_replace(value, '[^A-Za-z0-9]+', '-', 'g')) AS value FROM plain
    )
    SELECT coalesce(nullif(rtrim(left(ltrim(value, '-'), 80), '-'), ''), fallback) FROM words;
$$;

ALTER TABLE projects ADD COLUMN slug text,
    ADD UNIQUE (workspace_id, slug),
    ADD CHECK (length(slug) <= 80 AND slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

CREATE TABLE project_modules (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
    slug text NOT NULL CHECK (length(slug) <= 80 AND slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (workspace_id, project_id, id),
    UNIQUE (workspace_id, project_id, slug),
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects(workspace_id, id) ON DELETE CASCADE
);

-- Project writes hold the workspace lock. Unique constraints also protect
-- against conflicting writes from outside the API.
CREATE FUNCTION assign_project_path() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    fallback text := CASE WHEN TG_TABLE_NAME = 'projects' THEN 'project' ELSE 'module' END;
    base text := slug_base(NEW.name, fallback);
    taken text[];
    suffix text;
    n integer := 1;
BEGIN
    -- Keep a suffix even if an earlier duplicate has since been deleted.
    IF TG_OP = 'UPDATE' AND OLD.slug IS NOT NULL AND slug_base(OLD.name, fallback) = base THEN
        NEW.slug := OLD.slug;
        RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'projects' THEN
        taken := ARRAY[
            'api','app','demo','s','assets','people','attendance','maintenance','users',
            'team','default-statuses','login','signup','forgot','verify','reset','invite','setup'
        ] || ARRAY(
            SELECT slug FROM projects WHERE workspace_id = NEW.workspace_id
              AND id <> NEW.id AND slug IS NOT NULL
        );
    ELSE
        taken := ARRAY(
            SELECT slug FROM project_modules WHERE workspace_id = NEW.workspace_id
              AND project_id = NEW.project_id AND id <> NEW.id
        );
    END IF;
    NEW.slug := base;
    WHILE NEW.slug = ANY(taken) LOOP
        n := n + 1;
        suffix := '-' || n::text;
        NEW.slug := rtrim(left(base, 80 - length(suffix)), '-') || suffix;
    END LOOP;
    RETURN NEW;
END;
$$;
CREATE TRIGGER assign_project_slug BEFORE INSERT OR UPDATE OF name, slug ON projects
    FOR EACH ROW EXECUTE FUNCTION assign_project_path();
CREATE TRIGGER assign_module_slug BEFORE INSERT OR UPDATE OF name, slug ON project_modules
    FOR EACH ROW EXECUTE FUNCTION assign_project_path();

-- Allocate historical project paths in the same order as the sidebar.
DO $$
DECLARE
    project uuid;
BEGIN
    FOR project IN SELECT id FROM projects ORDER BY workspace_id, created_at, id LOOP
        UPDATE projects SET slug = NULL WHERE id = project;
    END LOOP;
END;
$$;
ALTER TABLE projects ALTER COLUMN slug SET NOT NULL;

INSERT INTO project_modules (workspace_id, project_id, name)
SELECT workspace_id, id, 'General' FROM projects;
CREATE FUNCTION seed_project_module() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO project_modules (workspace_id, project_id, name)
    VALUES (NEW.workspace_id, NEW.id, 'General');
    RETURN NEW;
END;
$$;
CREATE TRIGGER seed_project_module AFTER INSERT ON projects
    FOR EACH ROW EXECUTE FUNCTION seed_project_module();

ALTER TABLE tasks ADD COLUMN module_id uuid;
UPDATE tasks t SET module_id = m.id FROM project_modules m
WHERE m.workspace_id = t.workspace_id AND m.project_id = t.project_id;

-- The module itself cannot be deleted while tasks remain. Whole project
-- deletion still cascades from projects to both tables. The deferred parent
-- check allows an entire subtree to move together in one transaction.
ALTER TABLE tasks
    ALTER COLUMN module_id SET NOT NULL,
    ADD FOREIGN KEY (workspace_id, project_id, module_id)
        REFERENCES project_modules(workspace_id, project_id, id),
    DROP CONSTRAINT tasks_workspace_id_project_id_parent_id_fkey,
    ADD UNIQUE (workspace_id, project_id, module_id, id),
    ADD FOREIGN KEY (workspace_id, project_id, module_id, parent_id)
        REFERENCES tasks(workspace_id, project_id, module_id, id) DEFERRABLE INITIALLY DEFERRED;

-- Older importers supply just the project. Use the first module even if
-- General has been renamed or replaced.
CREATE FUNCTION default_task_module() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT id INTO NEW.module_id FROM project_modules
    WHERE workspace_id = NEW.workspace_id AND project_id = NEW.project_id
    ORDER BY created_at, id LIMIT 1;
    RETURN NEW;
END;
$$;
CREATE TRIGGER default_task_module BEFORE INSERT ON tasks
    FOR EACH ROW WHEN (NEW.module_id IS NULL) EXECUTE FUNCTION default_task_module();
