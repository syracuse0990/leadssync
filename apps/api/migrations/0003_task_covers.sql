ALTER TABLE tasks ADD COLUMN cover text
    CHECK (cover IN ('landscape', 'palette', 'pricing'));
