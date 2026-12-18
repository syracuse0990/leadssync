-- Offsets refer to the plain description. Array order disambiguates images
-- inserted consecutively at the same text position.
ALTER TABLE tasks ADD COLUMN description_images jsonb NOT NULL DEFAULT '[]'
    CHECK (jsonb_typeof(description_images) = 'array' AND jsonb_array_length(description_images) <= 12);

-- Keep removal atomic with the attachment cleanup queue. An ordinary file
-- deletion leaves the task version unchanged unless it changes the layout.
CREATE FUNCTION remove_description_image() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE tasks t
    SET description_images = COALESCE((
            SELECT jsonb_agg(item ORDER BY ordinal)
            FROM jsonb_array_elements(t.description_images) WITH ORDINALITY AS layout(item, ordinal)
            WHERE item ->> 'attachmentId' <> OLD.id::text
        ), '[]'::jsonb),
        version = version + 1,
        updated_at = now()
    WHERE t.workspace_id = OLD.workspace_id AND t.id = OLD.task_id
      AND t.description_images @> jsonb_build_array(jsonb_build_object('attachmentId', OLD.id));
    RETURN OLD;
END;
$$;
CREATE TRIGGER remove_description_image AFTER DELETE ON task_attachments
    FOR EACH ROW EXECUTE FUNCTION remove_description_image();
