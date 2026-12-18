-- Modules keep their existing task views until explicitly switched to Dex.
ALTER TABLE project_modules
    ADD COLUMN methodology text NOT NULL DEFAULT 'default' CHECK (methodology IN ('default','dex')),
    ADD COLUMN description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
    ADD COLUMN analyst_id uuid,
    ADD COLUMN developer_id uuid,
    ADD COLUMN qa_id uuid,
    ADD FOREIGN KEY (workspace_id, analyst_id) REFERENCES users(workspace_id,id) ON DELETE SET NULL (analyst_id),
    ADD FOREIGN KEY (workspace_id, developer_id) REFERENCES users(workspace_id,id) ON DELETE SET NULL (developer_id),
    ADD FOREIGN KEY (workspace_id, qa_id) REFERENCES users(workspace_id,id) ON DELETE SET NULL (qa_id);
