-- Preserve LeadsSync's original status IDs for current tasks and older clients.
CREATE VIEW starter_statuses (id, name, color, is_closed, position) AS VALUES
    ('todo',     'To do',       '#8991a3', false, 1),
    ('progress', 'In progress', '#4383ed', false, 2),
    ('review',   'In review',   '#ed9823', false, 3),
    ('done',     'Done',        '#22ab7c', true,  5);

CREATE TABLE default_statuses (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id text NOT NULL DEFAULT gen_random_uuid()::text,
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 255),
    color text NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    is_closed boolean NOT NULL,
    position integer NOT NULL CHECK (position > 0),
    PRIMARY KEY (workspace_id, id),
    UNIQUE (workspace_id, position) DEFERRABLE INITIALLY IMMEDIATE
);
CREATE UNIQUE INDEX default_status_names ON default_statuses (workspace_id, lower(name));

INSERT INTO default_statuses (workspace_id, id, name, color, is_closed, position)
SELECT w.id, s.* FROM workspaces w CROSS JOIN starter_statuses s;

-- Once a project is created, its workflow is independent of the template.
CREATE TABLE project_statuses (
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    id text NOT NULL,
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 255),
    color text NOT NULL CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
    is_closed boolean NOT NULL,
    position integer NOT NULL CHECK (position > 0),
    PRIMARY KEY (workspace_id, project_id, id),
    UNIQUE (workspace_id, project_id, position),
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);

INSERT INTO project_statuses (workspace_id, project_id, id, name, color, is_closed, position)
SELECT p.workspace_id, p.id, s.* FROM projects p CROSS JOIN starter_statuses s;

ALTER TABLE tasks
    DROP CONSTRAINT tasks_status_check,
    ADD FOREIGN KEY (workspace_id, project_id, status)
        REFERENCES project_statuses (workspace_id, project_id, id);

-- Seed both tables inside the creating transaction, including direct imports.
CREATE FUNCTION seed_default_statuses() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO default_statuses (workspace_id, id, name, color, is_closed, position)
    SELECT NEW.id, s.* FROM starter_statuses s;
    RETURN NEW;
END;
$$;
CREATE TRIGGER seed_default_statuses AFTER INSERT ON workspaces
    FOR EACH ROW EXECUTE FUNCTION seed_default_statuses();

CREATE FUNCTION copy_project_statuses() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO project_statuses (workspace_id, project_id, id, name, color, is_closed, position)
    SELECT NEW.workspace_id, NEW.id, id, name, color, is_closed, position
    FROM default_statuses WHERE workspace_id = NEW.workspace_id;
    IF NOT FOUND THEN
        -- As in Leadstasker, clearing the template still gives a new board usable lanes.
        INSERT INTO project_statuses (workspace_id, project_id, id, name, color, is_closed, position)
        SELECT NEW.workspace_id, NEW.id, s.* FROM starter_statuses s
        UNION ALL SELECT NEW.workspace_id, NEW.id, 'qa', 'For QA', '#a855f7', false, 4;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER copy_project_statuses AFTER INSERT ON projects
    FOR EACH ROW EXECUTE FUNCTION copy_project_statuses();

ALTER TABLE projects ADD COLUMN visible_to_all boolean NOT NULL DEFAULT true;
CREATE TABLE project_members (
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    user_id uuid NOT NULL,
    PRIMARY KEY (workspace_id, project_id, user_id),
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, user_id) REFERENCES users (workspace_id, id) ON DELETE CASCADE
);
