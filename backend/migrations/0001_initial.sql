CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT,
  phone_number TEXT,
  racket_model TEXT NOT NULL DEFAULT 'Racket model not provided',
  string_name TEXT NOT NULL,
  colour TEXT NOT NULL,
  tension TEXT NOT NULL,
  pickup_date TEXT NOT NULL,
  location TEXT NOT NULL,
  total_cents INTEGER NOT NULL,
  uses_inventory INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'Open',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX jobs_string_usage ON jobs (string_name, uses_inventory, colour);

CREATE TABLE inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  string_name TEXT NOT NULL UNIQUE,
  colours TEXT NOT NULL DEFAULT '[]',
  manual_used_by_colour TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

INSERT INTO locations (name) VALUES ('Sheridan Centre'), ('Battaglia''s'), ('Stoney Creek');
