ALTER TABLE users ADD COLUMN attendance_color text NOT NULL DEFAULT '#008540'
    CHECK (attendance_color ~ '^#[0-9A-F]{6}$');

CREATE TABLE attendance_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    date date NOT NULL CHECK (date BETWEEN '2000-01-01' AND '2100-12-31'),
    start_time time NOT NULL,
    end_time time NOT NULL,
    type text NOT NULL CHECK (type IN ('office', 'remote', 'leave', 'half_day')),
    note text NOT NULL CHECK (char_length(trim(note)) BETWEEN 1 AND 255),
    -- A platform administrator may act on behalf of a member. Only the
    -- scheduled user must belong to this workspace.
    created_by uuid REFERENCES users ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (start_time < end_time AND end_time < time '24:00'
           AND extract(second FROM start_time) = 0 AND extract(second FROM end_time) = 0),
    FOREIGN KEY (workspace_id, user_id) REFERENCES users(workspace_id, id) ON DELETE CASCADE,
    -- A move may temporarily occupy a day elsewhere in the same run.
    UNIQUE (workspace_id, user_id, date, start_time) DEFERRABLE INITIALLY IMMEDIATE
);
CREATE INDEX attendance_calendar ON attendance_entries (workspace_id, date);

CREATE TABLE attendance_locks (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    month date NOT NULL CHECK (extract(day FROM month) = 1),
    locked_by uuid REFERENCES users ON DELETE SET NULL,
    locked_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, month)
);

CREATE TABLE attendance_holidays (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    date date NOT NULL CHECK (date BETWEEN '2000-01-01' AND '2100-12-31'),
    name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
    type text NOT NULL CHECK (type IN ('local', 'special')),
    created_by uuid REFERENCES users ON DELETE SET NULL,
    UNIQUE (workspace_id, date)
);

-- Consecutive days share the same date minus sequence number. Calculate
-- boundaries before filtering by visible dates so runs can span months.
CREATE VIEW attendance_runs AS
SELECT workspace_id, user_id, id, date, start_time, end_time, type, note,
       min(date) OVER streak AS run_start, max(date) OVER streak AS run_end
FROM (
    SELECT *, date - (row_number() OVER (
        PARTITION BY workspace_id, user_id, type, start_time, end_time ORDER BY date
    ))::integer AS first_day
    FROM attendance_entries
) AS grouped
WINDOW streak AS (PARTITION BY workspace_id, user_id, type, start_time, end_time, first_day);
