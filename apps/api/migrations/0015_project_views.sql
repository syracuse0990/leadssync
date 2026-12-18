-- The first entry is the default tab. Count distinct supported names so
-- duplicates, nulls and unknown view names cannot enter through imports.
CREATE FUNCTION valid_project_views(choices text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT array_ndims(choices) = 1
       AND array_lower(choices, 1) = 1
       AND cardinality(choices) BETWEEN 1 AND 4
       AND cardinality(choices) = (
           SELECT count(DISTINCT name) FROM unnest(choices) AS view_names(name)
           WHERE name IN ('Board', 'List', 'Timeline', 'Calendar')
       );
$$;

ALTER TABLE projects ADD COLUMN views text[] NOT NULL
    DEFAULT ARRAY['Board', 'List', 'Timeline', 'Calendar']
    CHECK (valid_project_views(views));
