-- The current reel for each colour: {"White": {"size": 22, "start": 20}}.
-- size is how many strings the reel gives; start is how many had been used before it was opened.
-- A colour with no entry is on its first reel, with the default size.
ALTER TABLE inventory ADD COLUMN reels_by_colour TEXT NOT NULL DEFAULT '{}';
