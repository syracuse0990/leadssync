-- Image-only comments have empty text. The API publishes each comment and
-- its images together, after all object uploads have succeeded.
ALTER TABLE comments
    DROP CONSTRAINT comments_text_check,
    ADD CHECK (char_length(text) <= 4000),
    ADD UNIQUE (workspace_id, task_id, id);

ALTER TABLE task_attachments
    ADD COLUMN comment_id uuid,
    ADD COLUMN position smallint,
    ADD FOREIGN KEY (workspace_id, task_id, comment_id)
        REFERENCES comments(workspace_id, task_id, id) ON DELETE CASCADE,
    ADD CHECK (
        (comment_id IS NULL AND position IS NULL) OR
        (comment_id IS NOT NULL AND position IS NOT NULL AND position BETWEEN 0 AND 5
         AND mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/avif', 'image/gif'))
    );
CREATE UNIQUE INDEX comment_image_order ON task_attachments(comment_id, position)
    WHERE comment_id IS NOT NULL;
