#!/usr/bin/env python3
"""Export a Stringing Desk SQLite database to a SQL file for Cloudflare D1.

Usage: python3 scripts/sqlite_to_d1.py path/to/stringing.db [-o d1-import.sql]

Needs only Python 3 (no packages). The source database is opened read-only.
Job, inventory and location IDs are preserved. The generated SQL refuses to run
if the target already has jobs or inventory.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import sqlite3
import sys

# Column -> value used when an older database does not have that column.
# None means the column is required.
TABLES: dict[str, dict[str, object]] = {
    "locations": {"id": None, "name": None},
    "inventory": {"id": None, "string_name": None, "colours": None, "manual_used_by_colour": "{}", "reels_by_colour": "{}"},
    "jobs": {
        "id": None, "customer_name": None, "phone_number": None,
        "racket_model": "Racket model not provided", "string_name": None, "colour": None,
        "tension": None, "pickup_date": None, "location": None, "total_cents": None,
        "uses_inventory": 1, "status": None, "notes": None, "created_at": None,
    },
}
BRAND_MIGRATION = Path(__file__).resolve().parent.parent / "backend/migrations/0004_brand_model.sql"
# D1 rejects SQL statements larger than 100,000 bytes.
MAX_STATEMENT_BYTES = 100_000

GUARD = """\
-- Stop here if the target already contains data.
DROP TABLE IF EXISTS import_guard;
CREATE TABLE import_guard (existing_rows INTEGER CONSTRAINT target_database_is_not_empty CHECK (existing_rows = 0));
INSERT INTO import_guard SELECT (SELECT COUNT(*) FROM jobs) + (SELECT COUNT(*) FROM inventory);
DROP TABLE import_guard;
"""


def read_table(source: sqlite3.Connection, table: str) -> list[dict] | None:
    present = {row["name"] for row in source.execute(f"PRAGMA table_info({table})")}
    if not present:
        return None
    columns = TABLES[table]
    missing = [name for name, default in columns.items() if name not in present and default is None]
    if missing:
        sys.exit(f"Error: table '{table}' has no column(s): {', '.join(missing)}")
    rows = []
    for row in source.execute(f"SELECT * FROM {table} ORDER BY id"):
        rows.append({name: row[name] if name in present else default for name, default in columns.items()})
    return rows


def insert_statement(source: sqlite3.Connection, table: str, row: dict) -> str:
    # Let SQLite do the quoting so apostrophes, emoji and line breaks survive.
    values = [source.execute("SELECT quote(?)", (value,)).fetchone()[0] for value in row.values()]
    statement = f"INSERT INTO {table} ({', '.join(row)}) VALUES ({', '.join(values)});"
    if len(statement.encode()) > MAX_STATEMENT_BYTES:
        sys.exit(f"Error: {table} id {row['id']} is too large for D1 (100,000 bytes per statement).")
    return statement


def main() -> None:
    parser = argparse.ArgumentParser(description="Export a Stringing Desk SQLite database for Cloudflare D1.")
    parser.add_argument("database", type=Path, help="path to stringing.db")
    parser.add_argument("-o", "--output", type=Path, default=Path("d1-import.sql"))
    args = parser.parse_args()

    if not args.database.is_file():
        sys.exit(f"Error: no such file: {args.database}")
    if args.output.exists():
        sys.exit(f"Error: {args.output} already exists. Delete it or choose another name with -o.")

    source = sqlite3.connect(f"{args.database.resolve().as_uri()}?mode=ro", uri=True)
    source.row_factory = sqlite3.Row
    try:
        source.execute("BEGIN")  # one consistent snapshot across all tables
        data = {table: read_table(source, table) for table in TABLES}
        if data["jobs"] is None:
            sys.exit("Error: this is not a Stringing Desk database (no 'jobs' table).")
        for job in data["jobs"]:
            if job["status"] == "Ready":  # the old backend made this change on startup
                job["status"] = "Complete"

        lines = [GUARD]
        if data["locations"] is not None:
            lines.append("-- Replace the default locations with yours.\nDELETE FROM locations;")
        for table, rows in data.items():
            lines += [insert_statement(source, table, row) for row in rows or []]
        # Old databases have no brand or model, so split the names as the migration does.
        migration = BRAND_MIGRATION.read_text(encoding="utf-8")
        lines.append(migration[migration.index("UPDATE inventory SET model"):])
    except sqlite3.DatabaseError as error:
        sys.exit(f"Error: could not read {args.database}: {error}")
    finally:
        source.close()

    # Contains customer details, so make it readable by the current user only.
    descriptor = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as output:
        output.write("\n".join(lines) + "\n")

    print(f"Wrote {args.output}")
    for table, rows in data.items():
        print(f"  {table}: {len(rows) if rows is not None else 'not in this database, keeping defaults'}")
    print(f"  revenue: ${sum(job['total_cents'] for job in data['jobs']) / 100:.2f}")


if __name__ == "__main__":
    main()
