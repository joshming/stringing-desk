-- The current reel's cost is kept with it in inventory.reels_by_colour as "cost_cents".
-- Restocking copies the reel being replaced here, so what was spent is not lost.
CREATE TABLE past_reels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inventory_id INTEGER NOT NULL,
  colour TEXT NOT NULL,
  size INTEGER NOT NULL,
  cost_cents INTEGER,
  replaced_at TEXT NOT NULL
);
