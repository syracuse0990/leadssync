-- Store uncompressed byte lengths once per write so quota checks can sum
-- integers without detoasting every task description and checklist.
ALTER TABLE tasks ADD COLUMN content_bytes integer GENERATED ALWAYS AS (
    octet_length(title) + octet_length(description) + octet_length(tag)
    + octet_length(checklist::text)
) STORED;

ALTER TABLE comments ADD COLUMN content_bytes integer GENERATED ALWAYS AS (
    octet_length(text)
) STORED;
