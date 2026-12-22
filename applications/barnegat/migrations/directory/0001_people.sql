-- The people who can sign in. A person's records live in their own object, named by `id`.
CREATE TABLE people (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL
) STRICT;
