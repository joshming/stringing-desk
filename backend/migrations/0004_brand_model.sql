-- string_name stays as "brand model", because jobs refer to strings by it.
ALTER TABLE inventory ADD COLUMN brand TEXT NOT NULL DEFAULT '';
ALTER TABLE inventory ADD COLUMN model TEXT NOT NULL DEFAULT '';

-- Split existing names that start with a known brand. Others keep their whole name as the
-- model, with no brand, until someone edits them. scripts/sqlite_to_d1.py reuses everything
-- from the next line down.
UPDATE inventory SET model = string_name;
UPDATE inventory
SET brand = substr(string_name, 1, length(known.value)),
    model = trim(substr(string_name, length(known.value) + 1))
FROM json_each('["Yonex", "Victor", "Li-Ning", "Li Ning", "Lining", "Ashaway", "Gosen", "Kizuna", "Apacs", "Kumpoo", "Kawasaki", "Mizuno", "RSL", "Carlton", "Toalson", "Felet", "Babolat", "Dunlop", "Wilson", "Hundred"]') AS known
WHERE string_name LIKE known.value || ' _%';
